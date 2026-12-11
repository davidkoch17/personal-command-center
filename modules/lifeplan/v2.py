"""Lebensplan v2: one call from (Excel inputs, v2 inputs, live today) to every section.

Pure function, no I/O: the API reads the Excel, ``lifeplan_v2.json`` and the
ledger, then calls :func:`compute_v2`.
"""
from __future__ import annotations

from typing import Any, Optional

from datetime import date

from modules.lifeplan import career, diagnostics, dream, founder, levers, nearterm, next3, overview, plan_v3, solve
from modules.lifeplan import targets as targets_mod
from modules.lifeplan import timeline
from modules.lifeplan.inputs import LifePlanInputs
from modules.lifeplan.v2_store import DEFAULT_INPUTS, deep_merge

PLAN_START_AGE = 26          # 2027


def start_values(v2: dict[str, Any], live: Optional[dict[str, Any]]) -> dict[str, Any]:
    """Start of every simulation: live ledger values when ``live`` is on, else manual."""
    manual = v2["today"]
    out = {"source": "manual", "net_worth": manual["net_worth"], "spending_year": manual["spending_year"],
           "cash": manual["cash"], "etf": manual["etf"]}
    if v2.get("live") and live:
        used = False
        for key, live_key in (("net_worth", "net_worth"), ("spending_year", "spending_year"),
                              ("cash", "cash"), ("etf", "portfolio")):
            if live.get(live_key) is not None:
                out[key] = live[live_key]
                used = True
        if used:
            out["source"] = "live"
    return out


SAFETY_EXTRA = 100_000.0     # safety level: cash buffer + EUR 100k


def _wr_eff(dream_p: dict[str, Any]) -> float:
    return dream_p["wr"] / 100 * (1 - dream_p["tax"] / 100)


def apply_purchase_edits(pur: dict[str, Any], plan: dict[str, Any]) -> dict[str, Any]:
    """Purchase items with the v3 edits applied (price, financing, running cost, value
    loss, on/off) plus custom items. Ages stay in ``plan["purchase_ages"]``.

    Returns ``{"items", "delta_one_off", "delta_running"}``: the change of one-off
    cost and running cost per year against the Excel/Dream life items, used to keep
    the full dream total in step.
    """
    edits = plan.get("purchase_edits") or {}
    ages = plan.get("purchase_ages") or {}
    d_one, d_run = 0.0, 0.0
    out = []
    for it in pur["items"]:
        it = dict(it)
        e = edits.get(it["key"]) or {}
        old_total, old_run = it["equity"] + it["loan"], it["running"]
        price0 = it["price"] or 1.0
        fees = max(0.0, (it["equity"] + it["loan"]) / price0 - 1.0)   # purchase costs as share of price
        if e.get("price") is not None:
            it["price"] = it["value"] = float(e["price"])
        total = it["price"] * (1 + fees)
        fin = e.get("financing") or ("mortgage" if it["loan"] > 0 else "cash")
        if fin == "mortgage":
            own = e.get("own_pct")
            own = (1 - it["loan"] / price0) * 100 if own is None else float(own)
            it["loan"] = it["price"] * (1 - own / 100)
            it["own_pct"] = own
            if e.get("rate") is not None:
                it["rate"] = float(e["rate"]) / 100
            if e.get("repay") is not None:
                it["repay"] = float(e["repay"]) / 100
        else:
            it["loan"] = 0.0
        it["financing"] = fin
        it["equity"] = total - it["loan"]
        if e.get("running") is not None:
            it["running"] = float(e["running"])
        if e.get("depr") is not None:
            it["depr"] = float(e["depr"]) / 100
        it["on"] = bool(e.get("on", True))
        it["mode"] = ages.get(it["key"], it.get("mode", "auto"))
        d_one += (total if it["on"] else 0.0) - old_total
        d_run += (it["running"] if it["on"] else 0.0) - old_run
        out.append(it)
    for i, c in enumerate(plan.get("custom_purchases") or []):
        key = str(c.get("key") or f"custom_{i + 1}")
        price = float(c.get("price") or 0)
        fin = c.get("financing") or "cash"
        own = float(c.get("own_pct") if c.get("own_pct") is not None else 30)
        loan = price * (1 - own / 100) if fin == "mortgage" else 0.0
        it = {"key": key, "label": str(c.get("label") or "Custom item"), "age": None, "price": price,
              "value": price, "equity": price - loan, "loan": loan, "financing": fin, "own_pct": own,
              "rate": float(c.get("rate") if c.get("rate") is not None else 3.5) / 100,
              "repay": float(c.get("repay") if c.get("repay") is not None else 2) / 100,
              "running": float(c.get("running") or 0), "depr": float(c.get("depr") or 0) / 100,
              "on": bool(c.get("on", True)), "custom": True, "mode": ages.get(key, c.get("mode", "auto"))}
        if it["on"]:
            d_one += price
            d_run += it["running"]
        out.append(it)
    return {"items": out, "delta_one_off": d_one, "delta_running": d_run}


def dream_totals(dres: dict[str, Any], edits: dict[str, Any], dream_p: dict[str, Any]) -> dict[str, Any]:
    """Full dream total and its breakdown, with the purchase edits applied."""
    wr = _wr_eff(dream_p)
    d_pf = edits["delta_running"] / wr if wr else 0.0
    one_off = dres["one_off"] + edits["delta_one_off"]
    portfolio = dres["portfolio_needed"] + d_pf
    return {"total": one_off + portfolio + dres["reserve"], "one_off": one_off, "portfolio": portfolio,
            "reserve": dres["reserve"], "liquid_needed": portfolio + dres["reserve"]}


def timeline_params(v1: LifePlanInputs, v2: dict[str, Any], start: dict[str, Any],
                    dream_p: dict[str, Any], dream_target: float,
                    dream_portfolio: Optional[float] = None) -> dict[str, Any]:
    plan, car = v2["plan"], v2["car"]
    pur = timeline.purchase_items(v1, dream_p, plan.get("purchase_ages") or {})
    edited = apply_purchase_edits(pur, plan)
    pur = {**pur, "items": edited["items"], "auto_rule": plan.get("auto_rule", "free")}
    stop = plan.get("stop") or {"rule": "fixed"}
    return {
        "nw0": start["net_worth"], "spend0": start["spending_year"], "cut": plan["cut"],
        "creep": plan["creep"], "ret": plan["ret"], "wr": dream_p["wr"], "wtax": dream_p["tax"],
        "end_age": plan["end_age"], "career": plan["career"], "side": plan["side"], "buy": plan["buy"],
        "partner": plan["partner"], "stop": stop,
        "car": {"on": car["on"], "age": PLAN_START_AGE, "price": car["price"]},
        "house_price": dream_p["house"], "dream": dream_target, "dream_portfolio": dream_portfolio,
        "safety": float(v2["money"]["buffer"]) + SAFETY_EXTRA,
        "purchases": {**pur, "on": bool(plan.get("purchases"))},
        "_edits": {"delta_one_off": edited["delta_one_off"], "delta_running": edited["delta_running"]},
    }


def nearterm_params(v2: dict[str, Any], start: dict[str, Any]) -> dict[str, Any]:
    m, car = v2["money"], v2["car"]
    return {**m, "cash0": start["cash"], "etf0": start["etf"], "car": car["on"],
            "car_price": car["price"], "car_month": car["month"], "car_run": car["run"]}


def car_params(v2: dict[str, Any], start: dict[str, Any]) -> dict[str, Any]:
    m, car = v2["money"], v2["car"]
    return {"km": car["km"], "fuel_price": car["fuel_price"], "kwh": car["kwh"], "park": car["park"],
            "ret": m["ret"], "loan_rate": car["loan_rate"], "loan_months": car["loan_months"],
            "net": car["net"], "surplus": m["save"], "bonus": m["bonus"],
            "bonus_in_saving": car["bonus_in_saving"], "cash": start["cash"], "buffer": m["buffer"],
            "use_depot": car["use_depot"], "depot": start["etf"], "car_id": car["car_id"],
            "mode": car["mode"], "price": car["price"]}


def plan_section(tl: dict[str, Any], tp: dict[str, Any], excel: Optional[list[tuple[float, float]]],
                 v2: dict[str, Any], start: dict[str, Any], totals: dict[str, Any], near: dict[str, Any],
                 full: bool, extras: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """v3 "Plan" + "Inputs" screens. ``full`` adds the one-change runs (tornado, purchase
    costs, sensitivities, key issues, targets, next 3 years)."""
    extras = extras or {}
    nw_now = float(start["net_worth"])
    lad = plan_v3.ladder(tl, tp, totals, nw_now)
    out: dict[str, Any] = {"ladder": lad, "totals": totals, "kpis": plan_v3.kpis(tl, tp, totals, lad),
                           "end_age": tl.get("end_age"), "stop": tp.get("stop"),
                           "auto_rule": tp["purchases"].get("auto_rule"),
                           "purchase_items": tp["purchases"].get("items") or []}
    if not full:
        out["verdict"] = plan_v3.verdict(tl, None)
        return out
    level = plan_v3.measure_level(lad, nw_now)
    runner = plan_v3.Runner(tp, excel, tl)
    torn = plan_v3.tornado(runner, tl, level)
    pcosts = plan_v3.purchase_costs(runner, tl)
    sens = plan_v3.input_sensitivity(runner, tl, level, v2.get("confidence") or {})
    worth = plan_v3.worth_finding_out(sens)
    tgt_in = {**targets_mod.DEFAULT_TARGET, **(v2.get("targets") or {})}
    tgt = targets_mod.compute_targets(tp, excel, tgt_in["goal"], int(tgt_in["age"]), start, v2["money"], tl)
    tgt["start"] = {"net_worth": start["net_worth"], "cash": start["cash"], "etf": start["etf"]}
    ctx = {"tl": tl, "tp": tp, "excel": excel, "ladder": lad, "runner": runner, "level": level,
           "level_label": solve.GOAL_LABELS[level], "purchase_costs": pcosts, "worth": worth,
           "tornado": torn, "on_track": extras.get("on_track")}
    top = torn[0] if torn else None
    out.update({
        "verdict": plan_v3.verdict(tl, top if top and top["size"] else None),
        "level": level, "level_label": solve.GOAL_LABELS[level],
        "tornado": torn, "purchase_costs": pcosts, "sensitivity": sens, "worth_finding_out": worth,
        "card_lines": plan_v3.card_lines(sens, level), "md_chance": plan_v3.md_chance(),
        "issues": diagnostics.key_issues(ctx), "targets": tgt,
        "next3": next3.build(tgt, tl, tp, near["plan"].get("buffer_full"), v2["money"], extras.get("next3"),
                             extras.get("decisions") or [], extras.get("live"),
                             extras.get("today_month") or date.today().strftime("%Y-%m")),
    })
    return out


def prepare(v1: LifePlanInputs, v2_inputs: dict[str, Any], live: Optional[dict[str, Any]]) -> dict[str, Any]:
    """Inputs -> start values, dream, timeline parameters (incl. purchases) and dream totals."""
    v2 = deep_merge(DEFAULT_INPUTS, v2_inputs)
    start = start_values(v2, live)
    dream_p = dream.dream_params(v1, v2["dream"])
    dream_out = dream.dream_panel(dream_p)
    dres = dream_out["result"]
    tp = timeline_params(v1, v2, start, dream_p, dres["target"], dres["portfolio_needed"] + dres["reserve"])
    totals = dream_totals(dres, tp.pop("_edits"), dream_p)
    tp["dream"] = totals["total"]
    if tp["dream_portfolio"] is not None:
        tp["dream_portfolio"] = totals["liquid_needed"]
    excel = timeline.excel_career(v1) if v2["plan"]["career"].get("plan") == "excel" else None
    return {"v2": v2, "start": start, "dream_p": dream_p, "dream_out": dream_out, "tp": tp,
            "totals": totals, "excel": excel}


def compute_v2(v1: LifePlanInputs, v2_inputs: dict[str, Any], live: Optional[dict[str, Any]],
               with_levers: bool = True, extras: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """Every v2 section for one set of inputs (plus the v3 ``plan`` section)."""
    pre = prepare(v1, v2_inputs, live)
    v2, start, dream_p, dream_out = pre["v2"], pre["start"], pre["dream_p"], pre["dream_out"]
    tp, totals, excel = pre["tp"], pre["totals"], pre["excel"]
    target = dream_out["result"]["target"]
    dres = dream_out["result"]

    nt_p = nearterm_params(v2, start)
    near = {"plan": nearterm.cash_plan(nt_p), "car_compare": nearterm.car_compare(nt_p),
            "car": nearterm.car_panel(car_params(v2, start))}
    tl = timeline.simulate(tp, excel)

    wr = dream_p["wr"] / 100 * (1 - dream_p["tax"] / 100)
    paths_p = {"nw0": start["net_worth"], "ret": v2["plan"]["ret"], "spend0": start["spending_year"],
               "creep": v2["paths"]["creep"], "london_extra": v2["paths"]["london_extra"],
               "carry_haircut": v2["plan"]["career"]["carry_cut"],
               "carry_delay": v2["plan"]["career"]["carry_delay"], "carry_tax": v2["paths"]["carry_tax"],
               "dream": target, "wr": dream_p["wr"], "wtax": dream_p["tax"], "end_age": v2["plan"]["end_age"]}
    paths = career.compare_paths(paths_p, v2["paths"].get("stops") or {})

    f = v2["founder"]
    founder_s = {"nw0": start["net_worth"], "ret": v2["plan"]["ret"], "spend0": start["spending_year"],
                 "creep": f["creep"], "exit_tax": f["exit_tax"], "after_salary": f["after_salary"],
                 "stop_when_free": f["stop_when_free"], "ib_top": f["ib_top"], "dream": target,
                 "free_nw": start["spending_year"] / wr if wr else 0, "end_age": v2["plan"]["end_age"]}
    routes = f.get("routes") or founder.default_routes()

    lever_out = levers.run_levers(tp, excel, v2["levers"], base=tl) if with_levers else None
    return {
        "inputs": v2,
        "start": start,
        "today": live,
        "nearterm": near,
        "dream": dream_out,
        "career": {
            "series": [{k: r[k] for k in ("age", "year", "title", "gross", "salary_net", "carry", "hours")}
                       for r in tl["rows"]],
            "paths": [{**{k: v for k, v in x.items() if k != "rows"},
                       "nw": {str(a): next(r["net_worth"] for r in x["rows"] if r["age"] == a) for a in (30, 35, 40, 45, 50)},
                       "curve": [{"age": r["age"], "net_worth": r["net_worth"]} for r in x["rows"] if r["age"] <= 60],
                       "stages": career.path_stages(x["key"])} for x in paths],
            "free_lean_target": start["spending_year"] / wr if wr else None,
        },
        "founder": {**founder.compare_routes(founder_s, routes), "settings": founder_s},
        "timeline": {"rows": tl["rows"], **timeline.summary(tl), "params": {k: v for k, v in tp.items() if k != "purchases"},
                     "purchases_on": tp["purchases"]["on"], "purchases": tl["purchases"]},
        "levers": lever_out,
        "overview": overview.build(tl, {**tp, "end_age": tl.get("end_age", tp["end_age"])}, dream_p, dres,
                                   lever_out, excel),
        "plan": plan_section(tl, tp, excel, v2, start, totals, near, with_levers, {**(extras or {}), "live": live}),
    }
