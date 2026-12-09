"""Combined yearly timeline and milestones for Lebensplan v2 (port of M6 ``sim``).

Inputs are a plain dict (see :data:`TIMELINE_DEFAULTS`); percent values as %
(4 = 4%). Optionally the dream purchases from the Excel model (houses, cars,
mortgage) are put on the timeline: equity leaves the portfolio, the assets
count towards net worth, running costs and the mortgage payment are added to
spending and rent stops once the Munich house is bought.

Pure functions, no I/O. Amounts in today's money.
"""
from __future__ import annotations

import copy
from typing import Any, Optional

from modules.lifeplan import partner as partner_mod
from modules.lifeplan import tax
from modules.lifeplan.career import LOCATIONS, START_AGE, career_at
from modules.lifeplan.inputs import LifePlanInputs, effective_stages
from modules.lifeplan.model import compute_milestones, compute_one_off, lookup_le

END_AGE = 75
BIRTH_YEAR = 2001
SIDE_TAX = 0.45                  # side-business profit taxed at about 45%
EXIT_TAX = 0.285                 # company / side-business sale
MORTGAGE_FACTOR = 0.8 * 0.0535   # 80% loan, 3.5% interest + 2% repayment
HOUSE_EQUITY_SHARE = 0.3
HOUSE_PAYMENT_MAX = 0.4

TIMELINE_DEFAULTS: dict[str, Any] = {
    "nw0": 8566, "spend0": 41000, "cut": 0, "creep": 15, "ret": 4, "wr": 3.5, "wtax": 20, "end_age": 55,
    "career": {"plan": "ladder", "ceiling": "md", "carry_cut": 50, "carry_delay": 6, "moves": [
        {"on": False, "age": 29, "track": "ib", "loc": "uk", "level": 3},
        {"on": False, "age": 32, "track": "pe", "loc": "de", "level": 0}]},
    "side": {"on": True, "age": 27, "profit": 10000, "ramp": 3, "sale": 0, "sale_age": 37},
    "buy": {"on": False, "age": 39, "equity": 300000, "years": 8, "payout": 3_000_000, "ceo_salary": 150000},
    "car": {"on": False, "age": 26, "price": 25000},
    "house_price": 3_000_000, "dream": 16_400_000,
    "purchases": {"on": False, "items": [], "rent_year": 0.0},
    # partner income (modules/lifeplan/partner.py); off unless switched on
    "partner": {**partner_mod.PARTNER_DEFAULTS, "on": False},
}

MILESTONES: list[tuple[str, str]] = [
    ("k100", "EUR 100k"),
    ("k500", "EUR 500k"),
    ("m1", "EUR 1m"),
    ("free_today", "Free at today's spending"),
    ("free_then", "Free at the spending you have then"),
    ("free_partner", "Free while she keeps working"),
    ("house", "Grünwald house affordable (30% own money, mortgage under 40% of income)"),
    ("dream", "Dream target reached"),
]


def with_defaults(p: dict[str, Any]) -> dict[str, Any]:
    """Deep-merge ``p`` over the defaults (lists replace)."""
    out = copy.deepcopy(TIMELINE_DEFAULTS)
    for k, v in (p or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = {**out[k], **copy.deepcopy(v)}
        else:
            out[k] = copy.deepcopy(v)
    return out


def purchase_items(v1: LifePlanInputs) -> dict[str, Any]:
    """Dream purchases from the Excel model, as timeline items.

    Each item: key, label, age, equity (cash out), loan, asset value at
    purchase, value loss per year (fraction), running cost per year.
    """
    a, r, ms = v1.assumptions, v1.running, v1.milestones
    one_off = {o.key: o for o in compute_one_off(v1)}
    rows, _ = compute_milestones(v1, list(one_off.values()))
    mrow = {m.key: m for m in rows if m.key}
    specs = {
        "main_car": (v1.one_off.main_car.price, a.depr_main_car, a.upkeep_main_car * 12),
        "fun_car": (v1.one_off.fun_car.price, a.depr_fun_car, a.upkeep_fun_car * 12),
        "sports_car": (v1.one_off.sports_car.price, a.depr_sports_car, a.upkeep_sports_car * 12),
        "house_munich": (v1.one_off.house_munich.price, 0.0, r.house_munich * 12),
        "house_cape": (one_off["house_cape"].price, 0.0, r.house_cape * 12),
    }
    items = []
    for key, (value, depr, running) in specs.items():
        m = mrow[key]
        items.append({"key": key, "label": m.label, "age": getattr(ms, key), "equity": m.equity,
                      "loan": m.loan, "value": value, "depr": depr, "running": running})
    return {"items": items, "rent_year": a.rent_today * 12,
            "mortgage_rate": a.mortgage_rate, "amortization": a.amortization}


def excel_career(v1: LifePlanInputs) -> list[tuple[float, float]]:
    """Excel career table as (age, gross) pairs."""
    return [(s.age, s.fix + s.bonus) for s in effective_stages(v1)]


def _career_year(age: int, p: dict[str, Any], excel: Optional[list[tuple[float, float]]]) -> dict[str, Any]:
    c = p["career"]
    if c.get("plan") == "excel" and excel:
        g = lookup_le([a for a, _ in excel], [g for _, g in excel], age) or 0.0
        return {"title": "Excel career table", "gross": g, "carry": 0.0, "hours": 0, "loc": "de"}
    cy = career_at(age, c)
    return {"title": cy.title, "gross": cy.gross, "carry": cy.carry, "hours": cy.hours, "loc": cy.loc}


def simulate(p: dict[str, Any], excel: Optional[list[tuple[float, float]]] = None) -> dict[str, Any]:
    """M6 ``sim`` + optional purchases. Returns yearly rows and milestone ages."""
    p = with_defaults(p)
    c, side, buy, car, pur = p["career"], p["side"], p["buy"], p["car"], p["purchases"]
    pp = p["partner"] if (p.get("partner") or {}).get("on") else None
    liquid = float(p["nw0"])
    spend0 = p["spend0"] - p["cut"] * 12
    spend = spend0
    base: Optional[float] = None
    carry_q: list[tuple[int, float]] = []
    ms: dict[str, int] = {}
    rows: list[dict[str, Any]] = []
    wr = p["wr"] / 100 * (1 - p["wtax"] / 100)
    mort = p["house_price"] * MORTGAGE_FACTOR
    items = pur.get("items", []) if pur.get("on") else []
    house_item = next((i for i in items if i["key"] == "house_munich"), None)
    debt = 0.0
    loan_pay_full = (house_item["loan"] * (pur.get("mortgage_rate", 0.042) + pur.get("amortization", 0.02))
                     if house_item else 0.0)
    for age in range(START_AGE, END_AGE + 1):
        g, title, hours, loc, notes = 0.0, "", 0, "de", []
        working = age <= p["end_age"]
        own = buy["on"] and buy["age"] <= age < buy["age"] + buy["years"]
        if working:
            if own:
                g, title, hours = buy["ceo_salary"], "Owner-CEO of bought company", 55
            else:
                cy = _career_year(age, p, excel)
                g, title, hours, loc = cy["gross"], cy["title"], cy["hours"], cy["loc"]
                if cy["carry"]:
                    carry_q.append((age + int(c["carry_delay"]), cy["carry"] * c["carry_cut"] / 100))
        salary_net = tax.net(g, loc)
        carry = sum(x for a, x in carry_q if a == age) * (1 - tax.carry_tax(loc))
        side_net = 0.0
        if side["on"] and age >= side["age"] and working and not own:
            yr = age - side["age"]
            profit = side["profit"] * yr / side["ramp"] if side["ramp"] and yr < side["ramp"] else side["profit"]
            side_net = profit * (1 - SIDE_TAX)
        other = 0.0
        if side["on"] and side["sale"] and age == side["sale_age"]:
            other += side["sale"] * (1 - EXIT_TAX)
            notes.append("side business sold")
        if buy["on"] and age == buy["age"]:
            liquid -= buy["equity"]
            notes.append("buy company")
        if buy["on"] and age == buy["age"] + buy["years"]:
            other += buy["payout"] * (1 - EXIT_TAX)
            notes.append("company sold")
        if car["on"] and age == car["age"]:
            liquid -= car["price"]
            notes.append("car")
        py = partner_mod.partner_year(age, pp, g, loc, working, p["end_age"])
        if py["note"]:
            notes.append(py["note"])
        inc = salary_net + carry + side_net + other + py["income"]
        if base is None:
            base = salary_net
        if g:
            spend = max(spend, spend0 + max(0.0, salary_net - base) * p["creep"] / 100)
        loc_extra = LOCATIONS[loc]["extra"] if working and not own else 0.0
        sp = spend + loc_extra

        # purchases from the Excel model
        bought_extra, real = 0.0, 0.0
        for it in items:
            if age == it["age"]:
                liquid -= it["equity"]
                notes.append(f"buy {it['label']}")
                if it["key"] == "house_munich":
                    debt += it["loan"]
            if age >= it["age"]:
                bought_extra += it["running"]
                real += it["value"] * max(0.0, 1 - it["depr"] * (age - it["age"]))
        loan_payment = 0.0
        if debt > 0:
            rate = pur.get("mortgage_rate", 0.042)
            loan_payment = min(loan_pay_full, debt * (1 + rate))
            debt = max(0.0, debt * (1 + rate) - loan_payment)
        if house_item and age >= house_item["age"]:
            bought_extra -= pur.get("rent_year", 0.0)
            real -= debt
        sp_total = sp + bought_extra + loan_payment + py["spending"]
        household0 = spend0 + py["cost"]   # today's spending incl. her living cost

        liquid = liquid * (1 + p["ret"] / 100) + inc - sp_total
        nw = liquid + real

        def chk(key: str, cond: bool) -> None:
            if key not in ms and cond:
                ms[key] = age
        chk("k100", nw >= 1e5)
        chk("k500", nw >= 5e5)
        chk("m1", nw >= 1e6)
        chk("free_today", liquid * wr >= household0)
        chk("free_then", liquid * wr >= spend + py["cost"])
        if pp:
            chk("free_partner", liquid * wr >= household0 - py["income"])
        chk("house", liquid >= p["house_price"] * HOUSE_EQUITY_SHARE and inc * HOUSE_PAYMENT_MAX >= mort)
        chk("dream", nw >= p["dream"])
        rows.append({"age": age, "year": BIRTH_YEAR + age, "title": title, "gross": g, "salary_net": salary_net,
                     "carry": carry, "side": side_net, "other": other, "income": inc,
                     "partner_gross": py["gross"], "partner_net": py["income"], "spending": sp_total,
                     "loc_extra": loc_extra, "liquid": liquid, "real_assets": real, "net_worth": nw,
                     "hours": hours, "warning": "Liquid money negative" if liquid < 0 else "",
                     "note": ", ".join(notes)})
    return {"rows": rows, "milestones": ms}


def net_worth_at(res: dict[str, Any], age: int) -> Optional[float]:
    return next((r["net_worth"] for r in res["rows"] if r["age"] == age), None)


def summary(res: dict[str, Any]) -> dict[str, Any]:
    """Milestone table + key net worth values."""
    ms = res["milestones"]
    return {
        "milestones": [{"key": k, "label": label, "age": ms.get(k),
                        "year": BIRTH_YEAR + ms[k] if k in ms else None} for k, label in MILESTONES],
        "net_worth_at": {str(a): net_worth_at(res, a) for a in (30, 35, 40, 45, 50, 55, 60)},
        "warnings": sum(1 for r in res["rows"] if r["warning"]),
    }
