"""Lebensplan v2: tax, golden values from the M-pages, store, API."""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest

from modules.lifeplan import career, dream, founder, levers, nearterm, partner, scenarios, tax, timeline, v2_store
from modules.lifeplan.inputs import LifePlanInputs
from modules.lifeplan.today import full_months_before
from modules.lifeplan.v2 import compute_v2

REL = 0.01


def approx(v: float) -> object:
    return pytest.approx(v, rel=REL)


# --------------------------------------------------------------------------- tax
def test_net_de_analyst():
    assert tax.net_de(85_000) == approx(52_100)


def test_net_de_md():
    assert tax.net_de(300_000) == approx(169_700)


def test_net_uk_and_ch():
    assert tax.net_uk(250_000) == approx(149_200)
    assert tax.net_ch(250_000) == approx(177_000)


def test_net_ae_and_zero():
    assert tax.net_ae(250_000) == 250_000
    assert tax.net(0, "de") == 0
    assert tax.carry_tax("uk") == pytest.approx(0.326)
    assert tax.carry_tax("ae") == 0


# --------------------------------------------------------------------------- M3 / M2
def test_m3_golden():
    r = nearterm.cash_plan({})
    assert r["buffer_full"] == "Apr 2027"
    assert r["rows"][11]["net_worth"] == approx(41_286)
    assert r["rows"][-1]["net_worth"] == approx(121_002)
    assert r["etf_sold"] == 0


def test_m3_car_holds_cash_and_costs_money():
    cmp = nearterm.car_compare({})
    assert cmp["with"]["nw_first"] < cmp["without"]["nw_first"]
    assert cmp["with"]["etf_sold"] == 0


def test_m2_shortlist_and_costs():
    ids = {c["id"] for c in nearterm.CARS}
    assert {"cx30", "a3"} <= ids
    a3 = nearterm.CAR_BY_ID["a3"]
    cash = nearterm.car_costs(a3, "cash", {})
    assert cash["cash_out"] == pytest.approx(446, abs=2)        # M3's EUR 445 running cost
    assert cash["econ"] > cash["cash_out"]
    assert nearterm.car_costs(nearterm.CAR_BY_ID["x5"], "abo", {}) == {"ok": False}
    assert nearterm.earliest_cash(a3, {}) is not None


# --------------------------------------------------------------------------- M1
def test_m1_presets():
    assert dream.calc(dream.PRESETS["base"])["target"] == approx(16_200_000)
    mine = dream.calc(dream.PRESETS["mine"])
    assert mine["target"] == approx(16_400_000)
    assert mine["steinway"] == 175_000


def test_m1_dream_params_from_excel():
    p = dream.dream_params(LifePlanInputs(), {})
    assert p["house"] == 3_000_000 and p["wr"] == pytest.approx(3.5) and p["buf"] == pytest.approx(10)
    split = dream.preset_split("lean")
    assert split["v1"]["one_off.house_munich.price"] == 2_000_000
    assert split["v1"]["running.buffer"] == pytest.approx(0.10)
    assert split["v2"]["loc"] == "rent"


# --------------------------------------------------------------------------- M6
def test_m6_golden():
    res = timeline.simulate({})
    ms = res["milestones"]
    assert ms["free_today"] == 37
    assert ms["dream"] == 62
    assert timeline.net_worth_at(res, 40) == approx(2_850_000)
    assert timeline.net_worth_at(res, 50) == approx(9_090_000)


def test_m6_career_ladder_and_moves():
    plan = timeline.TIMELINE_DEFAULTS["career"]
    assert career.career_at(26, plan).gross == 125_000
    moved = {**plan, "moves": [{"on": True, "age": 29, "track": "ib", "loc": "uk", "level": 3}]}
    c = career.career_at(29, moved)
    assert c.loc == "uk" and c.gross == pytest.approx((120_000 + 70_000) * 1.2)
    stalled = {**plan, "ceiling": "dir"}
    assert "Director" in career.career_at(45, stalled).title


def test_timeline_purchases_move_money_into_assets():
    v1 = LifePlanInputs()
    pur = timeline.purchase_items(v1)
    res = timeline.simulate({"purchases": {**pur, "on": True}})
    house_age = int(v1.milestones.house_munich)
    row = next(r for r in res["rows"] if r["age"] == house_age)
    assert row["real_assets"] > 0
    assert "buy" in row["note"]


# --------------------------------------------------------------------------- partner
PARTNER_ON = {**partner.PARTNER_DEFAULTS, "on": True}

# (label, partner dials, m1, free, house, dream, NW40, NW50) - brief of 09.12.2026
PARTNER_GOLDEN = [
    ("without partner", None, 35, 37, 38, 62, 2_840_000, 9_080_000),
    ("defaults 28/30", {}, 35, 39, 35, 59, 3_080_000, 9_950_000),
    ("together 27, married 29", {"together": 27, "married": 29}, 35, 39, 35, 59, 3_120_000, 10_020_000),
    ("together 29, married 31", {"together": 29, "married": 31}, 35, 39, 35, 59, 3_050_000, 9_880_000),
    ("no children", {"kids": []}, 34, 38, 35, 58, 3_250_000, 10_200_000),
    ("children EUR 800 each", {"kid_cost": 800}, 35, 39, 35, 61, 2_880_000, 9_420_000),
    ("full time after the kids", {"pt_until": 0}, 35, 38, 35, 58, 3_210_000, 10_200_000),
    ("salary flat", {"growth": 0}, 35, 39, 35, 60, 3_040_000, 9_690_000),
]


def _near_age(got: int | None, want: int) -> bool:
    return got is not None and abs(got - want) <= 1


@pytest.mark.parametrize("label,dials,m1,free,house,dream_age,nw40,nw50", PARTNER_GOLDEN, ids=[g[0] for g in PARTNER_GOLDEN])
def test_partner_golden(label, dials, m1, free, house, dream_age, nw40, nw50):
    p = {} if dials is None else {"partner": {**PARTNER_ON, **dials}}
    res = timeline.simulate(p)
    ms = res["milestones"]
    for key, want in (("m1", m1), ("free_today", free), ("house", house), ("dream", dream_age)):
        assert _near_age(ms.get(key), want), (key, ms.get(key), want)
    assert timeline.net_worth_at(res, 40) == approx(nw40)
    assert timeline.net_worth_at(res, 50) == approx(nw50)


def test_partner_rows():
    rows = {r["age"]: r for r in timeline.simulate({"partner": PARTNER_ON})["rows"]}
    for age, gross, net in ((28, 60_000, 38_112), (32, 40_518, 33_373), (40, 51_327, 48_599),
                            (45, 99_171, 70_045), (50, 114_966, 75_109)):
        assert rows[age]["partner_gross"] == approx(gross), age
        assert rows[age]["partner_net"] == approx(net), age
    assert rows[31]["partner_gross"] == 0
    assert rows[31]["partner_net"] == approx(3_108)          # child benefit only
    assert "parental leave" in rows[31]["note"] and "Elterngeld" in rows[31]["note"]
    assert rows[27]["partner_gross"] == 0 and rows[56]["partner_gross"] == 0


def test_partner_off_by_default_and_free_while_working():
    off = timeline.simulate({})
    assert "free_partner" not in off["milestones"]
    assert all(r["partner_net"] == 0 for r in off["rows"])
    on = timeline.simulate({"partner": PARTNER_ON})["milestones"]
    assert on["free_partner"] <= on["free_today"]


def test_partner_net_and_splitting():
    assert partner.net_alone(60_000, partner.CARE_RATE_NO_KIDS) == approx(37_873)
    assert partner.splitting_bonus(300_000, 0) == 0
    assert partner.splitting_bonus(300_000, 60_000) > 0
    # abroad: her net from the local tax, no splitting
    assert partner.partner_year(30, PARTNER_ON, 300_000, "ae", True, 55)["net"] == approx(60_000 * 1.03 ** 2)


def test_partner_store_defaults_and_levers():
    pd = v2_store.DEFAULT_INPUTS["plan"]["partner"]
    assert pd["on"] is True and pd["together"] == 28 and pd["married"] == 30 and pd["kids"] == [31, 33]
    out = levers.run_levers({})
    rows = {r["key"]: r for r in out["rows"]}
    assert rows["partner_on"]["free_age"] == 39 and rows["partner_on"]["d_nw50"] > 0
    full = levers.run_levers({"partner": PARTNER_ON})
    assert {r["key"]: r for r in full["rows"]}["partner_full_time"]["d_nw50"] > 0


def test_compute_v2_passes_partner():
    out = compute_v2(LifePlanInputs(), {"live": False, "plan": {"partner": {"stop_age": 50}}}, None, with_levers=False)
    assert out["timeline"]["params"]["partner"]["on"] is True
    rows = {r["age"]: r for r in out["timeline"]["rows"]}
    assert rows[50]["partner_gross"] > 0 and rows[51]["partner_gross"] == 0


# --------------------------------------------------------------------------- purchases (Overview brief)
# v2 golden values were taken with "stop working at a fixed 55" and the v2 auto rule
# (free at the lifestyle spending then); v3 changed both defaults, so the v2 golden
# tests pin the old rules explicitly.
V2_RULE = {"live": False, "plan": {"stop": {"rule": "fixed"}, "auto_rule": "free_spending"}}


def _v2(extra: dict | None = None, levers_on: bool = False) -> dict:
    return compute_v2(LifePlanInputs(), v2_store.deep_merge(V2_RULE, extra or {}), None,
                      with_levers=levers_on)


def _bought(out: dict) -> dict:
    return {x["key"]: x["age"] for x in out["timeline"]["purchases"]}


# purchases-on default (v2 defaults, Excel defaults, partner on) - brief of 09.12.2026
PURCHASES_ON_GOLDEN = {
    "milestones": {"m1": 37, "free_today": 45, "free_partner": 34, "house": 35, "dream": None},
    "nw40": 1_834_000, "nw50": 6_479_000,
    "ages": {"house_munich": 35, "main_car": 51, "steinway": 51, "house_cape": 53, "sports_car": 54, "fun_car": 54},
}


def test_purchases_on_is_default_and_items():
    assert v2_store.DEFAULT_INPUTS["plan"]["purchases"] is True
    assert set(v2_store.DEFAULT_INPUTS["plan"]["purchase_ages"].values()) == {"auto"}
    out = _v2()
    items = {x["key"]: x for x in out["timeline"]["purchases"]}
    assert list(items) == ["house_munich", "main_car", "steinway", "house_cape", "sports_car", "fun_car"]
    assert items["steinway"]["price"] == 175_000 and items["steinway"]["running"] == 0
    assert all(x["mode"] == "auto" for x in items.values())
    # Dream life switches decide which items exist
    assert "sports_car" not in _bought(_v2({"dream": {"car2": False}}))
    assert "house_cape" not in _bought(_v2({"dream": {"loc": "rent"}}))


def test_purchases_on_golden():
    out = _v2()
    ms = {m["key"]: m["age"] for m in out["timeline"]["milestones"]}
    for k, want in PURCHASES_ON_GOLDEN["milestones"].items():
        assert ms[k] == want, (k, ms[k], want)
    assert out["timeline"]["net_worth_at"]["40"] == approx(PURCHASES_ON_GOLDEN["nw40"])
    assert out["timeline"]["net_worth_at"]["50"] == approx(PURCHASES_ON_GOLDEN["nw50"])
    assert _bought(out) == PURCHASES_ON_GOLDEN["ages"]


def test_purchases_off_keeps_partner_golden():
    ms = {m["key"]: m["age"] for m in _v2({"plan": {"purchases": False}})["timeline"]["milestones"]}
    assert ms["free_today"] == 39 and ms["house"] == 35 and ms["dream"] == 59


@pytest.mark.parametrize("partner_on", [True, False])
def test_auto_house_is_first_age_the_house_test_passes(partner_on):
    on = _v2({"plan": {"partner": {"on": partner_on}}})
    off = _v2({"plan": {"partner": {"on": partner_on}, "purchases": False}})
    house_off = next(m["age"] for m in off["timeline"]["milestones"] if m["key"] == "house")
    assert _bought(on)["house_munich"] == house_off


def test_auto_items_wait_until_free_after_paying():
    out = _v2()
    ages = _bought(out)
    rows = {r["age"]: r for r in out["timeline"]["rows"]}
    a = ages["main_car"]
    assert rows[a]["liquid"] >= rows[a]["free_need"]          # free after paying
    # one year earlier the same purchase would have left him below the free portfolio
    early = _v2({"plan": {"purchase_ages": {"main_car": a - 1}}})
    r_early = next(r for r in early["timeline"]["rows"] if r["age"] == a - 1)
    assert r_early["liquid"] < r_early["free_need"]
    # order: main car, Steinway (not before the house), Cape Town, sports car, fun car
    assert ages["main_car"] <= ages["steinway"] <= ages["house_cape"] <= ages["sports_car"] <= ages["fun_car"]
    assert ages["steinway"] >= ages["house_munich"]


def test_fixed_purchase_age_and_never():
    out = _v2({"plan": {"purchase_ages": {"sports_car": 40, "fun_car": 999}}})
    items = {x["key"]: x for x in out["timeline"]["purchases"]}
    assert items["sports_car"]["mode"] == 40 and items["sports_car"]["age"] == 40
    assert items["fun_car"]["age"] is None
    row = next(r for r in out["timeline"]["rows"] if r["age"] == 40)
    assert "Sports car" in row["note"] and row["flows"]["out"]["purchases"] >= 180_000
    # an item that is never bought means the dream (with purchases) is never reached
    assert next(m["age"] for m in out["timeline"]["milestones"] if m["key"] == "dream") is None


def test_dream_with_purchases_needs_all_items_and_portfolio():
    out = _v2({"plan": {"end_age": 65}})
    ms = {m["key"]: m["age"] for m in out["timeline"]["milestones"]}
    d = ms["dream"]
    assert d is not None and d >= max(_bought(out).values())
    need = out["dream"]["result"]["portfolio_needed"] + out["dream"]["result"]["reserve"]
    rows = {r["age"]: r for r in out["timeline"]["rows"]}
    assert rows[d]["liquid"] >= need and rows[d - 1]["liquid"] < need


def test_overview_matches_header_and_has_all_parts():
    out = _v2(levers_on=True)
    o = out["overview"]
    ms = {m["key"]: m["age"] for m in out["timeline"]["milestones"]}
    k = {x["key"]: x for x in o["kpis"]}
    for key in ("free_today", "free_partner", "m1", "house", "dream"):
        assert k[key]["age"] == ms[key]
    assert k["nw50"]["amount"] == out["timeline"]["net_worth_at"]["50"]
    assert "free at 45" in o["verdict"] and "house at 35" in o["verdict"]
    kinds = {e["kind"] for e in o["events"]}
    assert {"career", "business", "partner", "child", "purchase", "stop"} <= kinds
    assert [l["key"] for l in o["lanes"]] == ["career", "partner", "children", "business", "homes", "work"]
    weights = [d["weight"] for d in o["drivers"]]
    assert weights == sorted(weights, reverse=True) and len(o["drivers"]) == 9
    for r in out["timeline"]["rows"]:
        f = r["flows"]
        assert sum(f["in"].values()) == pytest.approx(r["income"])
        assert sum(f["out"].values()) - f["out"]["purchases"] == pytest.approx(r["spending"])
    flows = out["timeline"]["rows"][10]["flows"]
    assert set(flows["in"]) == {"salary", "carry", "side", "partner", "child_benefit", "sales"}
    assert flows["out"]["housing"] > 0


# --------------------------------------------------------------------------- M4 / M5
M4_SETTINGS = dict(nw0=8566, ret=4, spend0=41000, creep=30, london_extra=18000, carry_haircut=50,
                   carry_delay=6, carry_tax=28.5, dream=16_400_000, wr=3.5, wtax=20, end_age=55)


def test_m4_golden():
    res = {x["key"]: x for x in career.compare_paths(M4_SETTINGS)}

    def at40(k: str) -> float:
        return next(r["net_worth"] for r in res[k]["rows"] if r["age"] == 40)
    assert at40("ib") == approx(2_390_000)
    assert at40("pe") == approx(1_790_000)
    assert res["ib"]["odds"] == pytest.approx(0.9 * 0.85 ** 3 * 0.35 * 0.6)


def test_m5_reference_and_routes():
    out = founder.compare_routes({})
    assert out["reference"]["nw50"] == approx(5_200_000)
    routes = {r["key"]: r for r in out["routes"]}
    assert routes["side"]["expected50"] == approx(5_370_000)
    assert routes["search"]["expected50"] == approx(4_360_000)
    for r in routes.values():
        assert r["chance_total"] == pytest.approx(1.0)
        assert r["worst50"] <= r["expected50"]


# --------------------------------------------------------------------------- levers
def test_levers_list_and_deltas():
    out = levers.run_levers({}, cfg={"spend_less": 1000})
    keys = [r["key"] for r in out["rows"]]
    assert {"spend_less", "creep_down", "creep_up", "zurich", "pe_uk", "buy_strong"} <= set(keys)
    zurich = next(r for r in out["rows"] if r["key"] == "zurich")
    assert zurich["nw50"] == approx(11_500_000) and zurich["dream_age"] == 55
    spend = next(r for r in out["rows"] if r["key"] == "spend_less")
    assert "1.000" in spend["label"] and spend["d_nw50"] > 0


# --------------------------------------------------------------------------- orchestrator
def test_compute_v2_all_sections():
    out = compute_v2(LifePlanInputs(), {"live": False}, None)
    assert out["start"]["source"] == "manual"
    for key in ("nearterm", "dream", "career", "founder", "timeline", "levers"):
        assert out[key] is not None
    assert len(out["career"]["series"]) == 50
    assert out["timeline"]["params"]["dream"] == approx(16_400_000)


def test_compute_v2_live_start_and_excel_career():
    live = {"net_worth": 20_000, "spending_year": 30_000, "cash": 5000, "portfolio": 15_000}
    v1 = LifePlanInputs.model_validate({"career": {"paths": {"banking": [
        {"name": "Analyst", "age": 25, "fix": 85000, "bonus": 45000},
        {"name": "MD", "age": 40, "fix": 300000, "bonus": 400000}]}}})
    out = compute_v2(v1, {"plan": {"career": {"plan": "excel"}}}, live, with_levers=False)
    assert out["start"] == {"source": "live", "net_worth": 20_000, "spending_year": 30_000, "cash": 5000, "etf": 15_000}
    assert out["nearterm"]["plan"]["rows"][0]["etf"] > 15_000
    assert out["career"]["series"][0]["title"] == "Excel career table"
    assert out["career"]["series"][0]["gross"] == 130_000
    assert out["levers"] is None


def test_full_months_before():
    assert full_months_before(date(2026, 12, 8), 4) == ["2026-08", "2026-09", "2026-10", "2026-11"]
    assert full_months_before(date(2027, 1, 3), 2) == ["2026-11", "2026-12"]


# --------------------------------------------------------------------------- store
def test_store_roundtrip_backup_and_unknown_keys(tmp_path: Path):
    f = tmp_path / "lifeplan_v2.json"
    doc = v2_store.load(f)
    assert doc["inputs"]["plan"]["creep"] == 15 and len(doc["decisions"]) == 7
    v2_store.save_inputs(f, {"plan": {"creep": 20}})
    raw = json.loads(f.read_text(encoding="utf-8"))
    raw["mystery"] = 1
    raw["inputs"]["extra"] = {"x": 1}
    f.write_text(json.dumps(raw), encoding="utf-8")
    v2_store.save_inputs(f, {"plan": {"cut": 100}})
    raw = json.loads(f.read_text(encoding="utf-8"))
    assert raw["mystery"] == 1 and raw["inputs"]["extra"] == {"x": 1}
    assert raw["inputs"]["plan"] == {"creep": 20, "cut": 100}
    assert (tmp_path / "lifeplan_v2.json.bak").exists()
    assert v2_store.load(f)["inputs"]["plan"]["end_age"] == 55


def test_store_decisions(tmp_path: Path):
    f = tmp_path / "lifeplan_v2.json"
    ds = v2_store.load(f)["decisions"]
    ds[0] = {**ds[0], "status": "yes", "check": "  edited  "}
    saved = v2_store.save_decisions(f, ds)
    assert saved[0]["status"] == "yes" and saved[0]["check"] == "edited"
    with pytest.raises(ValueError):
        v2_store.save_decisions(f, [{**ds[0], "status": "maybe"}])


def test_store_diff():
    base = v2_store.DEFAULT_INPUTS
    full = v2_store.deep_merge(base, {"plan": {"creep": 25}, "car": {"on": True}})
    d = v2_store.diff(base, full)
    assert d == {"plan": {"creep": 25}, "car": {"on": True}}


def test_scenario_keeps_v2_overrides(tmp_path: Path):
    f = tmp_path / "scenarios.json"
    s = scenarios.save_scenario(f, "London", {}, v2_overrides={"plan": {"creep": 5}})
    assert s["v2_overrides"] == {"plan": {"creep": 5}}
    s2 = scenarios.save_scenario(f, "London", {"start": {"start_wealth": 1}})
    assert s2["v2_overrides"] == {"plan": {"creep": 5}}


# --------------------------------------------------------------------------- API
@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    from fastapi.testclient import TestClient

    from backend.api import lifeplan as api
    pages = tmp_path / "pages"
    pages.mkdir()
    (pages / "M3_Money_Plan.html").write_text("<html>M3</html>", encoding="utf-8")
    (tmp_path / "secret.html").write_text("no", encoding="utf-8")
    monkeypatch.setattr(api, "LIFEPLAN_PAGES_DIR", pages)
    monkeypatch.setattr(api, "LIFEPLAN_V2_FILE", tmp_path / "lifeplan_v2.json")
    monkeypatch.setattr(api, "_base", lambda: LifePlanInputs())
    monkeypatch.setattr(api, "_live", lambda buffer_target: None)
    # v3: published targets + ledger never touch the real files in tests
    monkeypatch.setattr(api, "LIFEPLAN_TARGETS_FILE", tmp_path / "lifeplan_targets.json")
    monkeypatch.setattr(api, "LIFEPLAN_TARGETS_HISTORY", tmp_path / "lifeplan_targets_history.jsonl")
    monkeypatch.setattr(api, "ledger_months", lambda n=6: [])
    monkeypatch.setattr(api, "_LEDGER_CACHE", {})
    from fastapi import FastAPI
    app = FastAPI()
    app.include_router(api.router, prefix="/api/lifeplan")
    return TestClient(app)


def test_api_pages(client):
    r = client.get("/api/lifeplan/v2/pages/M3_Money_Plan.html")
    assert r.status_code == 200 and "M3" in r.text and r.headers["content-type"].startswith("text/html")
    assert client.get("/api/lifeplan/v2/pages/missing.html").status_code == 404
    assert client.get("/api/lifeplan/v2/pages/..%2Fsecret.html").status_code in (400, 404)
    assert client.get("/api/lifeplan/v2/pages/x.exe").status_code == 400


def test_api_v2_roundtrip(client):
    r = client.get("/api/lifeplan/v2")
    assert r.status_code == 200
    body = r.json()
    assert body["pages"] == {"M3": "M3_Money_Plan.html"}
    # v2 defaults: partner on and dream purchases on (auto) -> free at 45
    # (39 with purchases off, 37 also without partner; see test_purchases_on_golden)
    assert body["result"]["timeline"]["milestones"][3]["age"] == 45
    assert body["result"]["overview"]["verdict"].startswith("On this plan")
    off = client.post("/api/lifeplan/v2/compute", json={"v2": {"plan": {"purchases": False}}, "levers": False}).json()
    assert off["v2"]["timeline"]["milestones"][3]["age"] == 39
    r = client.post("/api/lifeplan/v2/compute", json={"v2": {"plan": {"creep": 30}}, "levers": False})
    assert r.status_code == 200 and r.json()["v2"]["levers"] is None
    assert client.put("/api/lifeplan/v2/inputs", json={"v2": {"plan": {"creep": 30}}}).json()["v2"]["plan"]["creep"] == 30
    ds = client.get("/api/lifeplan/v2").json()["decisions"]
    ds[1]["status"] = "done"
    assert client.put("/api/lifeplan/v2/decisions", json={"decisions": ds}).json()["decisions"][1]["status"] == "done"
    assert client.put("/api/lifeplan/v2/decisions", json={"decisions": [{**ds[0], "status": "x"}]}).status_code == 422
