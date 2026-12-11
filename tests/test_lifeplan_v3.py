"""Lebensplan v3 (Plan + Inputs screens): goal ladder, solve, tornado, purchase costs,
stop-when-free rule, purchase edits, key issues, targets API and on-track chips."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from modules.lifeplan import ontrack, plan_v3, solve, targets, timeline, v2_store
from modules.lifeplan.inputs import LifePlanInputs
from modules.lifeplan.v2 import compute_v2, prepare

# v3 defaults (v2 defaults + stop "when Free, not before 45" + auto rule "only once free"),
# Excel defaults, live off - 09.12.2026
V3_GOLDEN = {
    "ladder": {"safety": 28, "free": 53, "home": 35, "dream": None},
    "end_age": 53, "m1": 37,
    "ages": {"house_munich": 35, "main_car": 55, "steinway": 58, "house_cape": None, "sports_car": None,
             "fun_car": None},
}


def _v3(extra: dict | None = None, full: bool = False) -> dict:
    return compute_v2(LifePlanInputs(), v2_store.deep_merge({"live": False}, extra or {}), None, with_levers=full)


def _pre(extra: dict | None = None) -> dict:
    return prepare(LifePlanInputs(), v2_store.deep_merge(v2_store.DEFAULT_INPUTS,
                                                         v2_store.deep_merge({"live": False}, extra or {})), None)


@pytest.fixture(scope="module")
def full() -> dict:
    return _v3(full=True)


# --------------------------------------------------------------------------- defaults + ladder
def test_v3_defaults():
    d = v2_store.DEFAULT_INPUTS
    assert d["plan"]["stop"] == {"rule": "goal", "goal": "free", "min_age": 45}
    assert d["plan"]["auto_rule"] == "free"
    assert d["targets"] == {"goal": "free", "age": 40}


def test_goal_ladder_ages_default(full):
    p = full["plan"]
    lad = {lv["key"]: lv["age"] for lv in p["ladder"]}
    assert lad == V3_GOLDEN["ladder"]
    assert [lv["key"] for lv in p["ladder"]] == ["safety", "free", "home", "dream"]
    assert p["ladder"][0]["need"] == 4500 + 100_000
    assert p["kpis"]["end_age"] == V3_GOLDEN["end_age"] and p["kpis"]["m1_age"] == V3_GOLDEN["m1"]
    assert {x["key"]: x["age"] for x in full["timeline"]["purchases"]} == V3_GOLDEN["ages"]
    # full dream total = one-off + portfolio for running costs + reserve (~EUR 16.39m)
    t = p["totals"]
    assert t["total"] == pytest.approx(t["one_off"] + t["portfolio"] + t["reserve"])
    assert t["total"] == pytest.approx(16_392_775, rel=1e-4)
    assert p["ladder"][3]["gap"] > 0


def test_free_is_at_the_life_then(full):
    rows = {r["age"]: r for r in full["timeline"]["rows"]}
    f = full["plan"]["kpis"]["free_age"]
    wr = 3.5 / 100 * 0.8
    life = lambda r: r["spending"] - r["loan_payment"]  # noqa: E731
    assert (rows[f]["liquid"] - rows[f]["debt"]) * wr >= life(rows[f])
    assert (rows[f - 1]["liquid"] - rows[f - 1]["debt"]) * wr < life(rows[f - 1])


# --------------------------------------------------------------------------- stop rule
def test_stop_when_free_rule():
    out = _v3()
    rows = {r["age"]: r for r in out["timeline"]["rows"]}
    free = out["plan"]["kpis"]["free_age"]
    assert out["plan"]["end_age"] == max(free, 45)
    assert rows[free]["working"] and not rows[free + 1]["working"] and rows[free + 1]["gross"] == 0
    # not before 45: a later "free" cannot make him stop before min_age
    early = _v3({"plan": {"stop": {"min_age": 60}}})
    assert early["plan"]["end_age"] == 60
    # fixed age as an option
    fixed = _v3({"plan": {"stop": {"rule": "fixed"}, "end_age": 50}})
    assert fixed["plan"]["end_age"] == 50
    assert not next(r for r in fixed["timeline"]["rows"] if r["age"] == 51)["working"]


def test_stop_rule_needs_the_goal_in_that_year():
    """A spending cap that ends makes "free" hold only for a while: the rule checks the year itself."""
    pre = _pre()
    tp = pre["tp"]
    res = solve.run(tp, None, solve.cap_change(1500, 40))
    rows = {r["age"]: r for r in res["rows"]}
    end = res["end_age"]
    wr = 3.5 / 100 * 0.8
    assert (rows[end]["liquid"] - rows[end]["debt"]) * wr >= rows[end]["spending"] - rows[end]["loan_payment"]


# --------------------------------------------------------------------------- solve
@pytest.mark.parametrize("goal", ["free", "dream"])
def test_solve_spend_cap_threshold_and_monotonic(goal):
    tp = solve.freeze_purchases(_pre()["tp"], solve.run(_pre()["tp"], None))
    age = 55 if goal == "free" else 75
    cap = solve.solve_spend_cap(tp, None, goal, age)
    if cap is None:
        pytest.skip("not reachable by spending alone")
    assert solve.reached(tp, None, goal, age, solve.cap_change(cap, None))
    if cap < 100_000:
        assert not solve.reached(tp, None, goal, age, solve.cap_change(cap + 100, None))   # within EUR 100
    # a later target age allows at least as much spending
    later = solve.solve_spend_cap(tp, None, goal, min(75, age + 5))
    assert later is None or later >= cap - 100


def test_solve_extra_save_and_income_monotonic():
    tp = solve.freeze_purchases(_pre()["tp"], solve.run(_pre()["tp"], None))
    e48 = solve.solve_extra_save(tp, None, "free", 48)
    e52 = solve.solve_extra_save(tp, None, "free", 52)
    assert e48 is not None and e52 is not None and e48 >= e52
    assert solve.reached(tp, None, "free", 48, solve.save_change(e48))
    assert e48 < 100 or not solve.reached(tp, None, "free", 48, solve.save_change(e48 - 100))
    i48 = solve.solve_income(tp, None, "free", 48)
    i52 = solve.solve_income(tp, None, "free", 52)
    assert i48["gross"] >= i52["gross"] - 100
    s = i48["scale"] - 100 / i48["plan_gross"]
    assert not solve.reached(tp, None, "free", 48, solve.scale_change(s))


def test_solve_stop_age():
    tp = _pre()["tp"]
    a = solve.solve_stop_age(tp, None, "free", 60)
    assert a is not None and solve.reached(tp, None, "free", 60, solve.stop_change(a))
    assert not solve.reached(tp, None, "free", 60, solve.stop_change(a - 1))


def test_solve_all_answers():
    out = solve.solve_all(_pre()["tp"], None, "free", 50)
    assert [a["key"] for a in out["answers"]] == ["spend_cap", "extra_save", "income", "stop_age"]
    assert all(a["text"] for a in out["answers"])
    assert out["plan_age"] == V3_GOLDEN["ladder"]["free"]


# --------------------------------------------------------------------------- tornado + purchases
def test_tornado_both_directions(full):
    t = full["plan"]["tornado"]
    assert {r["key"] for r in t} == {"spending", "creep", "return", "career", "partner", "house"}
    assert [r["size"] for r in t] == sorted((r["size"] for r in t), reverse=True)
    by = {r["key"]: r for r in t}
    for k in ("spending", "creep", "return"):
        assert by[k]["a"]["bar"] <= 0 <= by[k]["b"]["bar"], k     # earlier one way, later the other
    assert by["creep"]["a"]["bar"] < 0 < by["creep"]["b"]["bar"]
    assert full["plan"]["level"] == "free"


def test_purchase_cost_rows(full):
    rows = {r["key"]: r for r in full["plan"]["purchase_costs"]}
    assert set(rows) == set(V3_GOLDEN["ages"])
    h = rows["house_munich"]
    assert h["cost_free"]["years"] > 2 and h["move"]["age"] == 40
    # dropping the house: free without it, checked directly
    pre = _pre()
    off = solve.run(pre["tp"], None, plan_v3._item_off("house_munich", 0.028))
    assert V3_GOLDEN["ladder"]["free"] - off["milestones"]["free"] == h["cost_free"]["years"]
    assert rows["house_cape"]["move"] is None     # never bought -> nothing to move


def test_purchase_edits_and_custom_items():
    base = _v3()
    edit = _v3({"plan": {"purchase_edits": {"house_munich": {"financing": "cash"},
                                            "steinway": {"on": False}},
                         "custom_purchases": [{"key": "custom_boat", "label": "Boat", "price": 200000,
                                               "running": 12000}],
                         "purchase_ages": {"custom_boat": 45}}})
    items = {i["key"]: i for i in edit["plan"]["purchase_items"]}
    assert items["house_munich"]["loan"] == 0 and items["house_munich"]["equity"] > 3_000_000
    assert items["steinway"]["on"] is False
    bought = {x["key"]: x["age"] for x in edit["timeline"]["purchases"]}
    assert "steinway" not in bought and bought["custom_boat"] == 45
    # the dream total follows: + boat + its running costs, - Steinway
    d = edit["plan"]["totals"]["total"] - base["plan"]["totals"]["total"]
    assert d == pytest.approx(200000 + 12000 / 0.028 - 175000, rel=1e-6)
    # a mortgage for a custom item adds a loan payment
    m = _v3({"plan": {"custom_purchases": [{"key": "c1", "label": "Flat", "price": 500000,
                                            "financing": "mortgage", "own_pct": 20}],
                      "purchase_ages": {"c1": 30}}})
    r30 = next(r for r in m["timeline"]["rows"] if r["age"] == 30)
    assert r30["loan_payment"] == pytest.approx(400000 * 0.055)


def test_auto_rule_affordable_buys_earlier():
    a = {x["key"]: x["age"] for x in _v3({"plan": {"auto_rule": "affordable"}})["timeline"]["purchases"]}
    f = V3_GOLDEN["ages"]
    assert a["main_car"] is not None and a["main_car"] < f["main_car"]
    assert a["house_munich"] == f["house_munich"]     # house always uses the house test


# --------------------------------------------------------------------------- key issues + inputs
def test_key_issues(full):
    k = full["plan"]["issues"]
    assert 1 <= len(k["issues"]) <= 5
    sev = [i["severity"] for i in k["issues"]]
    assert sev == sorted(sev, key=lambda s: s != "red")
    keys = {i["key"] for i in k["issues"]}
    assert "purchase_house_munich" in keys and "goal_dream" in keys
    assert all(i["fix"] for i in k["issues"])


def test_inputs_sensitivity_and_worth_finding_out(full):
    p = full["plan"]
    assert set(p["card_lines"]) == {"income", "spending", "partner", "dream", "business", "market"}
    w = p["worth_finding_out"]
    assert w and all(s["confidence"] == "guess" for s in w)
    assert [s["size"] for s in w] == sorted((s["size"] for s in w), reverse=True)
    tagged = _v3({"confidence": {"career_ceiling": "known"}}, full=True)["plan"]["worth_finding_out"]
    assert "career_ceiling" not in {s["key"] for s in tagged}


# --------------------------------------------------------------------------- targets
def test_targets_plan_path_when_reached():
    out = _v3({"targets": {"goal": "free", "age": 60}}, full=True)["plan"]["targets"]
    assert out["reached"] and out["fix"] is None
    assert [p["label"] for p in out["periods"]][:3] == ["2027", "2028", "2029"]
    assert len(out["monthly"]) == 36 and out["monthly"][6]["bonus_month"]
    ty = out["this_year"]
    assert ty["year"] == 2027 and ty["spend_month"] > 0
    dec = out["monthly"][11]["net_worth"]
    assert dec == pytest.approx(ty["net_worth_dec"])


def test_targets_apply_the_smallest_fix():
    out = _v3({"targets": {"goal": "free", "age": 50}}, full=True)["plan"]["targets"]
    assert not out["reached"] and out["fix"]["kind"] == "spend_cap"
    assert out["fixed_age"] <= 50


def test_publish_and_history(tmp_path: Path):
    f, h = tmp_path / "t.json", tmp_path / "h.jsonl"
    t = _v3(full=True)["plan"]["targets"]
    targets.publish(f, h, t)
    targets.publish(f, h, t, "again")
    assert json.loads(f.read_text(encoding="utf-8"))["source"] == "again"
    lines = h.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 2 and json.loads(lines[0])["date"]
    assert (tmp_path / "t.json.bak").exists()


def test_on_track_chips():
    pub = {"start": {"net_worth": 8566}, "this_year": {"save_month": 2600, "spend_month": 3400},
           "monthly": [{"month": "2027-01", "net_worth": 11000, "spending_budget": 3400}]}
    months = [{"month": m, "income": 5000, "spending": 3500, "saving": 1500} for m in ("2026-09", "2026-10", "2026-11")]
    out = ontrack.chips({"net_worth": 8700}, months, pub, "2026-12", 2000)
    c = {x["key"]: x for x in out["chips"]}
    assert c["net_worth"]["tone"] == "green" and c["net_worth"]["plan"] == 8566
    assert c["saving"]["tone"] == "amber" and c["saving"]["plan"] == 2000
    assert c["spending"]["tone"] == "amber"
    assert ontrack.chips({"net_worth": 5000}, months, pub, "2027-01", None)["chips"][0]["tone"] == "red"


# --------------------------------------------------------------------------- API
@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from backend.api import lifeplan as api
    monkeypatch.setattr(api, "LIFEPLAN_V2_FILE", tmp_path / "lifeplan_v2.json")
    monkeypatch.setattr(api, "LIFEPLAN_TARGETS_FILE", tmp_path / "lifeplan_targets.json")
    monkeypatch.setattr(api, "LIFEPLAN_TARGETS_HISTORY", tmp_path / "lifeplan_targets_history.jsonl")
    monkeypatch.setattr(api, "_base", lambda: LifePlanInputs())
    monkeypatch.setattr(api, "_live", lambda buffer_target: None)
    monkeypatch.setattr(api, "ledger_months", lambda n=6: [])
    monkeypatch.setattr(api, "_LEDGER_CACHE", {})
    monkeypatch.setattr(api, "LIFEPLAN_CHECK_HISTORY", tmp_path / "lifeplan_check_history.jsonl")
    from modules.finance import cashflow as cf
    monkeypatch.setattr(cf, "CASHFLOW_GOAL_FILE", tmp_path / "cashflow_goal.json")
    monkeypatch.setattr(cf, "CASHFLOW_RESERVE_TARGET_FILE", tmp_path / "cashflow_reserve_target.json")
    monkeypatch.setattr(cf, "LIFEPLAN_TARGETS_FILE", tmp_path / "lifeplan_targets.json")
    app = FastAPI()
    app.include_router(api.router, prefix="/api/lifeplan")
    c = TestClient(app)
    c.tmp = tmp_path
    return c


def test_api_solve(client):
    r = client.post("/api/lifeplan/v2/solve", json={"goal": "free", "age": 50})
    assert r.status_code == 200
    body = r.json()
    assert body["goal"] == "free" and len(body["answers"]) == 4
    assert client.post("/api/lifeplan/v2/solve", json={"goal": "x", "age": 50}).status_code == 400
    assert client.post("/api/lifeplan/v2/solve", json={"goal": "free", "age": 99}).status_code == 400


def test_api_targets_publish_from_saved_base(client):
    t = client.get("/api/lifeplan/targets").json()      # first use: computed + published
    assert t["source"] == "initial" and len(t["monthly"]) == 36
    assert t["plan"]["free_age"] == V3_GOLDEN["ladder"]["free"] and t["reserve_target"] == 4500
    # the sandbox never publishes; saving the base + publish does
    client.post("/api/lifeplan/v2/compute", json={"v2": {"plan": {"creep": 40}}, "levers": False})
    assert client.get("/api/lifeplan/targets").json()["published"] == t["published"]
    client.put("/api/lifeplan/v2/inputs", json={"v2": {"targets": {"goal": "free", "age": 60}}})
    p = client.post("/api/lifeplan/targets/publish").json()
    assert p["age"] == 60 and p["reached"]
    assert len((client.tmp / "lifeplan_targets_history.jsonl").read_text(encoding="utf-8").splitlines()) == 2


def test_api_next3(client):
    r = client.get("/api/lifeplan/v2").json()["result"]["plan"]["next3"]
    assert [y["year"] for y in r["years"]] == [2027, 2028, 2029]
    gid = r["years"][0]["goals"][0]["id"]
    client.put("/api/lifeplan/v2/next3", json={"state": {gid: {"done": True},
                                                         "custom": [{"id": "c1", "year": 2028, "text": "Mine"}]}})
    r2 = client.get("/api/lifeplan/v2").json()["result"]["plan"]["next3"]
    assert r2["years"][0]["goals"][0]["done"] is True
    assert any(g["text"] == "Mine" for g in r2["years"][1]["goals"])
    assert r2["later"]


# --------------------------------------------------------------------------- part B
from datetime import date  # noqa: E402

from modules.lifeplan import integration  # noqa: E402

PUB = {
    "published": "2026-12-09T10:00:00", "saving_goal": 2600.0, "reserve_target": 4500.0,
    "start": {"net_worth": 10000.0}, "free_age": 53,
    "this_year": {"save_month": 2600.0, "spend_month": 3400.0},
    "plan": {"free_age": 53, "ladder": {"safety": 28, "free": 53, "home": 35, "dream": None},
             "ladder_need": {"safety": 104500.0, "free": 6_000_000.0, "home": 870_000.0, "dream": 16_000_000.0}},
    "monthly": [{"month": f"2027-{m:02d}", "net_worth": 10000.0 + 1000 * m, "saving": 1000.0,
                 "spending_budget": 3400.0, "etf": 0.0 if m < 4 else 860.0, "bonus": 20000.0 if m == 7 else 0.0,
                 "bonus_month": m == 7} for m in range(1, 13)],
}


def test_budget_bar_and_bonus_month():
    b = integration.budget_bar(PUB, "2027-07", 2610.0, today=date(2027, 7, 22))
    assert b["budget"] == 3400 and b["days_left"] == 9 and b["bonus_month"] and b["bonus"] == 20000
    assert not b["over"] and round(b["pct"], 3) == round(2610 / 3400, 3)
    before = integration.budget_bar(PUB, "2026-12", 4000.0, today=date(2026, 12, 9))
    assert before["over"] and not before["in_plan"]          # before the plan: first month's budget
    assert integration.budget_bar(None, "2027-01", 1.0) is None
    assert integration.bonus_months(PUB, 2027) == ["2027-07"]


def test_networth_vs_plan_ahead_behind():
    actual = [{"month": "2026-11", "net_worth": 9000.0}, {"month": "2027-02", "net_worth": 9000.0}]
    out = integration.networth_vs_plan(PUB, actual)
    st = out["status"]
    assert st["plan"] == 12000 and st["diff"] == -3000 and "behind" in st["text"] and st["months"] == -3
    assert out["series"][0] == {"month": "2026-11", "label": "Nov 2026", "actual": 9000.0, "plan": 10000.0}
    on = integration.networth_vs_plan(PUB, [{"month": "2027-01", "net_worth": 11300.0}])["status"]
    assert "on plan" in on["text"] and on["tone"] == "green"


def test_etf_vs_plan_and_free_progress():
    rows = integration.etf_vs_plan(PUB, 2027, {"2027-04": 900.0, "2027-05": 500.0})
    assert [r["label"] for r in rows][:4] == ["Jan", "Feb", "Mar", "Apr"]
    assert rows[0]["note"] == "buffer first" and rows[3]["status"] == "green" and rows[4]["status"] == "red"
    assert rows[6]["note"].startswith("bonus") and rows[5]["actual"] is None
    fp = integration.free_progress(PUB, 12000.0)
    assert fp["pct"] == 12000 / 6_000_000 and fp["free_age"] == 53


def test_next_goal_and_free_age_change():
    g = integration.next_goal(PUB, 8567.0)
    assert g["key"] == "safety" and g["text"] == "Safety €104k · 8 %"
    assert integration.next_goal(PUB, 200_000.0)["key"] == "free"      # ladder order: safety, free, home, dream
    assert integration.free_age_change([{"free_age": 46}, {"free_age": 45}]) == -1
    assert integration.free_age_change([{"free_age": 45}]) is None


def test_over_budget_streak_and_history(tmp_path: Path):
    months = [{"month": "2027-01", "spending": 3000.0}, {"month": "2027-02", "spending": 3500.0},
              {"month": "2027-03", "spending": 3600.0}, {"month": "2027-04", "spending": 3900.0}]
    assert integration.over_budget_streak(months, PUB) == 3
    assert integration.over_budget_streak(months[:2], PUB) == 1
    rec = integration.check_record("2027-05", {"free_age": 53, "dream_age": None}, PUB, 13000.0, months)
    assert rec["over_budget_months"] == 3 and rec["net_worth_plan"] == 15000 and rec["net_worth_diff"] == -2000
    path = tmp_path / "h.jsonl"
    integration.append_history(path, {**rec, "free_age": 54})
    integration.append_history(path, rec)                      # re-run replaces the month
    integration.append_history(path, {**rec, "month": "2027-06", "free_age": 52})
    hist = integration.read_history(path)
    assert [h["month"] for h in hist] == ["2027-05", "2027-06"] and hist[0]["free_age"] == 53
    assert integration.free_age_change(hist) == -1
    f = integration.todo_fields(rec)
    assert f["project"] == "5 - Personal Admin" and f["title"] == integration.TODO_TITLE


def test_cashflow_goal_and_reserve_follow_the_plan(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    import json
    from modules.finance import cashflow as cf
    monkeypatch.setattr(cf, "CASHFLOW_GOAL_FILE", tmp_path / "g.json")
    monkeypatch.setattr(cf, "CASHFLOW_RESERVE_TARGET_FILE", tmp_path / "r.json")
    monkeypatch.setattr(cf, "LIFEPLAN_TARGETS_FILE", tmp_path / "t.json")
    (tmp_path / "g.json").write_text(json.dumps({"monthly_savings_goal": 2000}), encoding="utf-8")
    assert cf.get_savings_goal() == 2000                      # no plan published: the old value
    (tmp_path / "t.json").write_text(json.dumps(PUB), encoding="utf-8")
    assert cf.get_savings_goal() == 2600 and cf.savings_goal_info()["source"] == "plan"
    assert cf.get_reserve_target() == 4500
    cf.set_savings_override(True, 1800)                       # override stores value + flag
    assert cf.get_savings_goal() == 1800 and json.loads((tmp_path / "g.json").read_text())["override"] is True
    cf.set_savings_override(False)                            # off: back to the plan
    assert cf.get_savings_goal() == 2600 and cf.savings_goal_info()["manual"] == 1800
    cf.set_reserve_target(6000)                               # the old editor = manual override
    assert cf.reserve_target_info() == {"value": 6000, "source": "manual", "override": True,
                                        "manual": 6000, "plan": 4500}


def test_api_links_and_impact(client, monkeypatch: pytest.MonkeyPatch):
    from backend.api import lifeplan as api
    monkeypatch.setattr(api, "_contributions", lambda months: {m: None for m in months})
    monkeypatch.setattr(api.cashflow, "available_months", lambda: [])
    t = client.get("/api/lifeplan/link/today").json()
    assert t["free_age"] == V3_GOLDEN["ladder"]["free"] and t["free_change"] is None
    c = client.get("/api/lifeplan/link/cashflow?month=2027-07").json()
    assert c["budget"]["bonus_month"] and c["saving_goal"]["source"] == "plan" and c["reserve_target"]["value"] == 4500
    o = client.post("/api/lifeplan/link/cashflow/override", json={"kind": "saving", "override": True, "value": 1500})
    assert o.json()["info"]["value"] == 1500
    assert client.post("/api/lifeplan/link/cashflow/override", json={"kind": "x", "override": True}).status_code == 400
    assert "series" in client.get("/api/lifeplan/link/networth").json()
    p = client.get("/api/lifeplan/link/portfolio?year=2027").json()
    assert p["year"] == 2027 and p["free"] is None           # no live data in the test
    r = client.post("/api/lifeplan/impact", json={"kind": "purchase", "amount": 400000, "month": "2030-01"}).json()
    assert r["age"] == 29 and r["free"]["years"] >= 1 and r["liquid_year"]["diff"] < -390000
    s = client.post("/api/lifeplan/impact", json={"kind": "spending", "amount": 1000}).json()
    assert s["free"]["years"] >= 1
    assert client.post("/api/lifeplan/impact", json={"kind": "purchase", "amount": -1}).status_code == 400


def test_monthly_check_creates_todo_once(client, monkeypatch: pytest.MonkeyPatch):
    from backend.api import lifeplan as api
    created: list[dict] = []
    tasks: list[dict] = []

    class FakeStore:
        @staticmethod
        def load():
            return {"tasks": tasks}

        @staticmethod
        def create_task(fields):
            t = {**fields, "id": "plan-check", "status": "open"}
            created.append(t)
            tasks.append(t)
            return t

    import modules.todos as todos_pkg
    monkeypatch.setattr(todos_pkg, "store", FakeStore, raising=False)
    monkeypatch.setitem(__import__("sys").modules, "modules.todos.store", FakeStore)
    monkeypatch.setattr(api, "_backup_todos", lambda: None)
    over = [{"month": f"2026-{m:02d}", "spending": 9000.0, "income": 4000.0, "saving": -5000.0} for m in (9, 10, 11)]
    monkeypatch.setattr(api, "ledger_months", lambda n=6: over)
    rec = client.post("/api/lifeplan/check/run").json()["record"]
    assert rec["over_budget_months"] == 3 and rec["todo"] == "plan-check" and rec["free_age"] is not None
    assert api.run_monthly_check() is None                    # already ran this month
    rec2 = client.post("/api/lifeplan/check/run").json()["record"]
    assert rec2["todo"] is None and len(created) == 1          # open to-do: not created twice
    assert len(client.get("/api/lifeplan/check/history").json()["history"]) == 1
