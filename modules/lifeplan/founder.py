"""Founder routes for Lebensplan v2 (port of M5).

Each route has scenarios with chances; :func:`compare_routes` returns the
chance-weighted expected net worth, the worst case and the chance of beating
the banking reference. Pure functions, no I/O.
"""
from __future__ import annotations

import copy
from typing import Any, Optional

from modules.lifeplan.tax import net_de

START_AGE, END_AGE = 26, 75
SIDE_PROFIT_TAX = 0.45

# Banking reference pay by age (M5 ``IB``), gross per year
IB_REFERENCE = ((26, 125_000), (27, 140_000), (28, 155_000), (29, 190_000), (30, 220_000),
                (31, 250_000), (32, 300_000), (33, 340_000), (34, 380_000), (35, 500_000), (38, 750_000))
DIRECTOR_CAP = 500_000

# Scenario: [label, chance, profit per year, payout at exit]
ROUTES: dict[str, dict[str, Any]] = {
    "side": {"name": "Side business while employed", "start": 27, "years": 10, "salary": None,
             "capital": 20000, "hours": "job + 8-10", "scenarios": [
                 ["Does not work, closed after 2 years", 0.55, 0, 0],
                 ["Small steady profit", 0.35, 20000, 0],
                 ["Grows and is sold", 0.10, 40000, 1_000_000]]},
    "search": {"name": "Buy a Mittelstand company (search fund) from 31", "start": 31, "years": 8,
               "salary": 150000, "capital": 30000, "hours": "55-65", "scenarios": [
                   ["No company found, back to a job after 2 years", 0.35, 0, 0],
                   ["Company bought, sold at a loss", 0.10, 0, 0],
                   ["Company bought, solid exit (2-5x)", 0.40, 0, 3_000_000],
                   ["Company bought, strong exit", 0.15, 0, 10_000_000]]},
    "vc": {"name": "Venture-backed startup from 30", "start": 30, "years": 6, "salary": 80000,
           "capital": 50000, "hours": "60-70", "scenarios": [
               ["Fails", 0.60, 0, 0], ["Small exit", 0.25, 0, 1_500_000],
               ["Good exit", 0.12, 0, 10_000_000], ["Big exit", 0.03, 0, 60_000_000]]},
    "late": {"name": "Startup after you are free (from 39)", "start": 39, "years": 6, "salary": 80000,
             "capital": 100000, "hours": "55-65", "scenarios": [
                 ["Fails", 0.60, 0, 0], ["Small exit", 0.25, 0, 1_500_000],
                 ["Good exit", 0.12, 0, 10_000_000], ["Big exit", 0.03, 0, 60_000_000]]},
}

M5_DEFAULTS: dict[str, Any] = {
    "nw0": 8566, "ret": 4, "spend0": 41000, "creep": 30, "exit_tax": 28.5, "after_salary": 150000,
    "stop_when_free": False, "free_nw": 1_460_000, "dream": 16_400_000, "end_age": 55, "ib_top": "dir",
}


def default_routes() -> dict[str, dict[str, Any]]:
    """A fresh, editable copy of the route definitions."""
    return copy.deepcopy(ROUTES)


def ib_pay(age: int, top: str) -> float:
    pay = 0.0
    for a, g in IB_REFERENCE:
        if age >= a:
            pay = g
    return min(pay, DIRECTOR_CAP) if top == "dir" else pay


def run_route(s: dict[str, Any], key: Optional[str], r: Optional[dict[str, Any]], sc: int) -> dict[str, Any]:
    """M5 ``run``: banking reference when ``r`` is None, else route ``r`` in scenario ``sc``."""
    nw, spend = float(s["nw0"]), float(s["spend0"])
    base: Optional[float] = None
    free = dream = None
    stopped = False
    rows = []
    for age in range(START_AGE, END_AGE + 1):
        gross, extra, note = 0.0, 0.0, ""
        working = age <= s["end_age"] and not stopped
        if r is None:
            gross = ib_pay(age, s["ib_top"]) if working else 0.0
        else:
            scn = r["scenarios"][sc]
            start, years = r["start"], r["years"]
            in_phase = start <= age < start + years
            failed_early = ((key == "search" and sc == 0 and age >= start + 2)
                            or (key in ("vc", "late") and sc == 0 and age >= start + 4)
                            or (key == "side" and sc == 0))
            if age < start or r["salary"] is None:
                gross = ib_pay(age, s["ib_top"]) if working else 0.0
            elif in_phase and not failed_early:
                gross = r["salary"] if working else 0.0
                note = "founder"
            else:
                gross = s["after_salary"] if working else 0.0
            if age == start:
                nw -= r["capital"]
                note = "invest"
            if start < age < start + years and scn[2]:
                extra += scn[2] * (1 - SIDE_PROFIT_TAX)
            if age == start + years and scn[3]:
                extra += scn[3] * (1 - s["exit_tax"] / 100)
                note = "exit"
        income = net_de(gross) + extra
        if base is None:
            base = income
        if gross:
            spend = max(spend, s["spend0"] + max(0.0, net_de(gross) - base) * s["creep"] / 100)
        nw = nw * (1 + s["ret"] / 100) + income - spend
        if free is None and nw >= s["free_nw"]:
            free = age
        if dream is None and nw >= s["dream"]:
            dream = age
        if s["stop_when_free"] and free is not None:
            stopped = True
        rows.append({"age": age, "gross": gross, "net": income, "net_worth": nw, "note": note})
    return {"rows": rows, "free_age": free, "dream_age": dream}


def _at(res: dict[str, Any], age: int) -> float:
    return next(x["net_worth"] for x in res["rows"] if x["age"] == age)


def compare_routes(settings: dict[str, Any], routes: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    """All routes vs. the banking reference (expected, worst, chance of beating)."""
    s = {**M5_DEFAULTS, **settings}
    routes = routes or ROUTES
    ref = run_route(s, None, None, 0)
    ref40, ref50 = _at(ref, 40), _at(ref, 50)
    out = []
    for key, r in routes.items():
        e40 = e50 = beat = 0.0
        worst = float("inf")
        scen = []
        for i, sc in enumerate(r["scenarios"]):
            x = run_route(s, key, r, i)
            n40, n50 = _at(x, 40), _at(x, 50)
            e40 += sc[1] * n40
            e50 += sc[1] * n50
            if n50 > ref50:
                beat += sc[1]
            worst = min(worst, n50)
            scen.append({"label": sc[0], "chance": sc[1], "profit": sc[2], "payout": sc[3],
                         "nw40": n40, "nw50": n50, "free_age": x["free_age"], "dream_age": x["dream_age"]})
        out.append({"key": key, "name": r["name"], "start": r["start"], "years": r["years"],
                    "salary": r["salary"], "capital": r["capital"], "hours": r["hours"],
                    "expected40": e40, "expected50": e50, "beat_chance": beat, "worst50": worst,
                    "chance_total": sum(sc[1] for sc in r["scenarios"]), "scenarios": scen})
    return {"reference": {"nw40": ref40, "nw50": ref50, "free_age": ref["free_age"], "dream_age": ref["dream_age"]},
            "routes": out}
