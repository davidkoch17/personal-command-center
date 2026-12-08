"""Next three years: monthly cash plan (M3) and the near-term car (M2).

Port of ``sim()`` from M3 and ``CARS`` / ``costs()`` / ``earliest()`` from M2.
Pure functions, no I/O. Amounts in EUR, percent inputs as % (5 = 5%).
"""
from __future__ import annotations

from typing import Any, Optional

START_YEAR = 2027
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
DEPOSIT_BACK = 1_400.0
CAR_VALUE_LOSS_YEAR = 0.89      # M3 car compare: car keeps 89% of its value a year

# --------------------------------------------------------------------------- M3
M3_DEFAULTS: dict[str, Any] = {
    "cash0": 885, "etf0": 7680, "save": 1100, "raise": 0, "raise_from": 7, "buffer": 4500,
    "ret": 5, "bonus": 20000, "bonus_growth": 10, "years": 3, "target": 2000,
    "car": False, "car_price": 25000, "car_month": 8, "car_run": 445,
    "trip": 2000, "trip_month": 3, "bcn": 800, "deposit": True, "deposit_month": 2,
}


def month_label(year: int, month: int) -> str:
    return f"{MONTHS[month - 1]} {year}"


def cash_plan(p: dict[str, Any]) -> dict[str, Any]:
    """M3 ``sim``: buffer first, then the ETF; bonus in July; car cash held back."""
    p = {**M3_DEFAULTS, **p}
    cash, etf = float(p["cash0"]), float(p["etf0"])
    rows: list[dict[str, Any]] = []
    buf_hit: Optional[int] = None
    sold = 0.0
    monthly_ret = (1 + p["ret"] / 100) ** (1 / 12)
    for i in range(int(p["years"]) * 12):
        y, m = START_YEAR + i // 12, i % 12 + 1
        inflow = p["save"] + (p["raise"] if p["raise"] and (y > START_YEAR or m >= p["raise_from"]) else 0)
        out, notes = 0.0, []
        if m == 7:
            b = p["bonus"] * (1 + p["bonus_growth"] / 100) ** (y - START_YEAR)
            inflow += b
            notes.append(f"Bonus {b:,.0f}")
        if p["deposit"] and y == START_YEAR and m == p["deposit_month"]:
            inflow += DEPOSIT_BACK
            notes.append("Deposit back")
        if y == START_YEAR and m == p["trip_month"] and p["trip"]:
            out += p["trip"]
            notes.append("Trip")
        if y == START_YEAR and m == 10 and p["bcn"]:
            out += p["bcn"]
            notes.append("Barcelona")
        if p["car"] and (y > START_YEAR or m >= p["car_month"]):
            out += p["car_run"]
        if p["car"] and y == START_YEAR and m == p["car_month"]:
            out += p["car_price"]
            notes.append(f"Car {p['car_price']:,.0f}")
        etf *= monthly_ret
        cash += inflow - out
        if cash < 0:
            etf += cash
            sold -= cash
            notes.append(f"ETF sold {-cash:,.0f}")
            cash = 0.0
        hold = p["buffer"] + (p["car_price"] if p["car"] and y == START_YEAR and m < p["car_month"] else 0)
        to_etf = 0.0
        if cash > hold:
            to_etf = cash - hold
            cash = hold
            etf += to_etf
        if buf_hit is None and cash >= p["buffer"]:
            buf_hit = i
        rows.append({"year": y, "month": m, "label": month_label(y, m), "inflow": inflow, "out": out,
                     "to_etf": to_etf, "cash": cash, "etf": etf, "net_worth": cash + etf,
                     "saved": inflow - out, "note": ", ".join(notes)})
    years = []
    for y in sorted({r["year"] for r in rows}):
        ry = [r for r in rows if r["year"] == y]
        saved = sum(r["saved"] for r in ry)
        years.append({"year": y, "saved": saved, "per_month": saved / 12,
                      "vs_target": saved - 12 * p["target"], "to_etf": sum(r["to_etf"] for r in ry),
                      "net_worth_end": ry[-1]["net_worth"]})
    return {"rows": rows, "years": years,
            "buffer_full": rows[buf_hit]["label"] if buf_hit is not None else None,
            "etf_sold": sold}


def car_compare(p: dict[str, Any]) -> dict[str, Any]:
    """M3 section 4: the same plan with and without the car."""
    p = {**M3_DEFAULTS, **p}
    a, b = cash_plan({**p, "car": False}), cash_plan({**p, "car": True})
    months_owned = (int(p["years"]) * 12 - p["car_month"] + 1) / 12
    return {
        "without": {"nw_first": a["rows"][11]["net_worth"], "nw_end": a["rows"][-1]["net_worth"], "etf_sold": a["etf_sold"]},
        "with": {"nw_first": b["rows"][11]["net_worth"], "nw_end": b["rows"][-1]["net_worth"], "etf_sold": b["etf_sold"]},
        "car_value_end": p["car_price"] * CAR_VALUE_LOSS_YEAR ** months_owned,
    }


# --------------------------------------------------------------------------- M2
CARS: list[dict[str, Any]] = [
    {"id": "compact", "name": "Compact: VW Golf / Skoda Octavia (2022-23)", "price": 21000, "dep": 9, "tax": 140, "fuel": "petrol", "cons": 6.0, "serv": 700, "ins": 1100, "lease": 300, "abo": 450},
    {"id": "cx30", "name": "Mazda CX-30 (2022-23)", "price": 24000, "dep": 10, "tax": 120, "fuel": "petrol", "cons": 6.2, "serv": 700, "ins": 1200, "lease": 350, "abo": 500, "shortlist": True},
    {"id": "a3", "name": "Premium compact: BMW 1 Series / Audi A3 (2022-23)", "price": 27000, "dep": 11, "tax": 150, "fuel": "petrol", "cons": 6.3, "serv": 900, "ins": 1400, "lease": 400, "abo": 550, "shortlist": True},
    {"id": "mid", "name": "Premium mid-size: BMW 320i / Audi A4 (2022-23)", "price": 32000, "dep": 11, "tax": 200, "fuel": "petrol", "cons": 6.8, "serv": 1000, "ins": 1600, "lease": 450, "abo": 600},
    {"id": "x1", "name": "Premium compact SUV: BMW X1 / Audi Q3 (2023)", "price": 33000, "dep": 12, "tax": 180, "fuel": "petrol", "cons": 7.0, "serv": 1000, "ins": 1600, "lease": 450, "abo": 520},
    {"id": "ev", "name": "Electric SUV: Tesla Model Y (2023)", "price": 35000, "dep": 9, "tax": 0, "fuel": "ev", "cons": 17, "serv": 500, "ins": 1700, "lease": 450, "abo": 600},
    {"id": "x3", "name": "Premium mid SUV: BMW X3 (2022)", "price": 38500, "dep": 15, "tax": 300, "fuel": "diesel", "cons": 7.0, "serv": 1300, "ins": 1900, "lease": 650, "abo": 750},
    {"id": "x5", "name": "Dream SUV: BMW X5 30d (2022-23)", "price": 58000, "dep": 14, "tax": 500, "fuel": "diesel", "cons": 8.0, "serv": 1800, "ins": 2600, "lease": 1000, "abo": None},
    {"id": "macan", "name": "Porsche Macan (2024)", "price": 78000, "dep": 12, "tax": 350, "fuel": "petrol", "cons": 9.5, "serv": 2000, "ins": 2600, "lease": 1100, "abo": None},
]
CAR_BY_ID = {c["id"]: c for c in CARS}
PAY_MODES = (("cash", "Buy used, cash"), ("loan", "Buy used, loan"), ("lease", "Lease new"), ("abo", "Subscription"))

M2_DEFAULTS: dict[str, Any] = {
    "km": 10000, "fuel_price": 1.75, "kwh": 0.45, "park": 150, "ret": 5, "loan_rate": 6.5,
    "loan_months": 48, "net": 4400, "surplus": 1100, "bonus": 20000, "bonus_in_saving": False,
    "cash": 885, "buffer": 4000, "use_depot": False, "depot": 7680, "car_id": "a3", "mode": "cash",
    "price": None,
}


def _running(c: dict[str, Any], g: dict[str, Any]) -> dict[str, float]:
    per_l = g["kwh"] if c["fuel"] == "ev" else g["fuel_price"]
    energy = g["km"] / 100 * c["cons"] * per_l
    return {"energy": energy / 12, "ins": c["ins"] / 12, "tax": c["tax"] / 12,
            "serv": c["serv"] / 12, "park": float(g["park"])}


def car_costs(c: dict[str, Any], mode: str, g: dict[str, Any]) -> dict[str, Any]:
    """M2 ``costs``: real monthly cost (``econ``) and cash out per month."""
    g = {**M2_DEFAULTS, **g}
    r = _running(c, g)
    run_sum = sum(r.values())
    dep = c["price"] * c["dep"] / 100 / 12
    avg_cap = c["price"] * (1 - 2 * c["dep"] / 100)
    opp = avg_cap * g["ret"] / 100 / 12
    if mode == "cash":
        return {"ok": True, "cash_out": run_sum, "econ": run_sum + dep + opp, "upfront": c["price"],
                "parts": {**r, "value": dep, "capital": opp}}
    if mode == "loan":
        i, n = g["loan_rate"] / 100 / 12, g["loan_months"]
        pay = c["price"] * i / (1 - (1 + i) ** -n) if i else c["price"] / n
        extra = max(0.0, g["loan_rate"] - g["ret"]) / 100 * c["price"] * 0.53 / 12
        return {"ok": True, "cash_out": run_sum + pay, "econ": run_sum + dep + opp + extra, "upfront": 0.0,
                "payment": pay, "parts": {**r, "value": dep, "capital": opp, "interest": extra}}
    if mode == "lease":
        if not c.get("lease"):
            return {"ok": False}
        serv = r["serv"] * 0.5
        fee = 1000 / 36
        e = c["lease"] + r["energy"] + r["ins"] + r["tax"] + serv + r["park"] + fee
        return {"ok": True, "cash_out": e, "econ": e, "upfront": 1000.0,
                "parts": {"lease": c["lease"], "energy": r["energy"], "ins": r["ins"], "tax": r["tax"],
                          "serv": serv, "park": r["park"], "fees": fee}}
    if mode == "abo":
        if not c.get("abo"):
            return {"ok": False}
        fee = 1500 / 12
        e = c["abo"] + r["energy"] + r["park"] + fee
        return {"ok": True, "cash_out": e, "econ": e, "upfront": 1500.0,
                "parts": {"subscription": c["abo"], "energy": r["energy"], "park": r["park"], "fees": fee}}
    raise ValueError(f"unknown pay mode {mode}")


def earliest_cash(c: dict[str, Any], g: dict[str, Any]) -> Optional[int]:
    """M2 ``earliest``: months from Jan 2027 until cash >= price + buffer."""
    g = {**M2_DEFAULTS, **g}
    cash = g["cash"] + (g["depot"] if g["use_depot"] else 0)
    need = c["price"] + g["buffer"]
    for m in range(61):
        if cash >= need:
            return m
        cash += g["surplus"]
        if (m + 1) % 12 == 7:
            cash += g["bonus"]
    return None


def months_to_label(m: Optional[int]) -> Optional[str]:
    if m is None:
        return None
    return month_label(START_YEAR + m // 12, m % 12 + 1)


def car_panel(g: dict[str, Any]) -> dict[str, Any]:
    """Matrix of every class x way to pay, plus detail for the selected car."""
    g = {**M2_DEFAULTS, **g}
    saving = g["surplus"] + (g["bonus"] / 12 if g["bonus_in_saving"] else 0)
    matrix = []
    for c0 in CARS:
        c = {**c0, "price": g["price"]} if (c0["id"] == g["car_id"] and g.get("price")) else c0
        cells = {}
        for mode, _ in PAY_MODES:
            x = car_costs(c, mode, g)
            cells[mode] = ({"econ": x["econ"], "cash_out": x["cash_out"], "pct_net": x["econ"] / g["net"] if g["net"] else None}
                           if x["ok"] else None)
        e = earliest_cash(c, g)
        matrix.append({"id": c["id"], "name": c["name"], "price": c["price"], "shortlist": bool(c.get("shortlist")),
                       "cells": cells, "earliest_cash": months_to_label(e), "earliest_months": e})
    sel0 = CAR_BY_ID.get(g["car_id"], CARS[2])
    sel = {**sel0, "price": g["price"]} if g.get("price") else sel0
    d = car_costs(sel, g["mode"], g)
    detail = None
    if d["ok"]:
        detail = {**d, "saving_left": saving - d["cash_out"], "vs_target": saving - d["cash_out"] - 2000,
                  "pct_net": d["econ"] / g["net"] if g["net"] else None,
                  "earliest_cash": months_to_label(earliest_cash(sel, g))}
    return {"matrix": matrix, "selected": {"id": sel["id"], "name": sel["name"], "price": sel["price"], "mode": g["mode"]},
            "detail": detail, "saving_before_car": saving}
