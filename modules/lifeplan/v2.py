"""Lebensplan v2: one call from (Excel inputs, v2 inputs, live today) to every section.

Pure function, no I/O: the API reads the Excel, ``lifeplan_v2.json`` and the
ledger, then calls :func:`compute_v2`.
"""
from __future__ import annotations

from typing import Any, Optional

from modules.lifeplan import career, dream, founder, levers, nearterm, overview, timeline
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


def timeline_params(v1: LifePlanInputs, v2: dict[str, Any], start: dict[str, Any],
                    dream_p: dict[str, Any], dream_target: float,
                    dream_portfolio: Optional[float] = None) -> dict[str, Any]:
    plan, car = v2["plan"], v2["car"]
    pur = timeline.purchase_items(v1, dream_p, plan.get("purchase_ages") or {})
    return {
        "nw0": start["net_worth"], "spend0": start["spending_year"], "cut": plan["cut"],
        "creep": plan["creep"], "ret": plan["ret"], "wr": dream_p["wr"], "wtax": dream_p["tax"],
        "end_age": plan["end_age"], "career": plan["career"], "side": plan["side"], "buy": plan["buy"],
        "partner": plan["partner"],
        "car": {"on": car["on"], "age": PLAN_START_AGE, "price": car["price"]},
        "house_price": dream_p["house"], "dream": dream_target, "dream_portfolio": dream_portfolio,
        "purchases": {**pur, "on": bool(plan.get("purchases"))},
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


def compute_v2(v1: LifePlanInputs, v2_inputs: dict[str, Any], live: Optional[dict[str, Any]],
               with_levers: bool = True) -> dict[str, Any]:
    """Every v2 section for one set of inputs."""
    v2 = deep_merge(DEFAULT_INPUTS, v2_inputs)
    start = start_values(v2, live)

    dream_p = dream.dream_params(v1, v2["dream"])
    dream_out = dream.dream_panel(dream_p)
    target = dream_out["result"]["target"]

    nt_p = nearterm_params(v2, start)
    near = {"plan": nearterm.cash_plan(nt_p), "car_compare": nearterm.car_compare(nt_p),
            "car": nearterm.car_panel(car_params(v2, start))}

    dres = dream_out["result"]
    tp = timeline_params(v1, v2, start, dream_p, target, dres["portfolio_needed"] + dres["reserve"])
    excel = timeline.excel_career(v1) if v2["plan"]["career"].get("plan") == "excel" else None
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
        "overview": overview.build(tl, tp, dream_p, dres, lever_out, excel),
    }
