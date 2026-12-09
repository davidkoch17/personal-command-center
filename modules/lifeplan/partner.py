"""Partner income for the Lebensplan v2 timeline.

All ages are David's age. Amounts in today's money, EUR per year. The partner
is assumed to be employed in Germany with statutory health insurance; from the
wedding the household gets the splitting advantage while David lives and works
in Germany. Pure functions, no I/O. Approximations for planning, not tax advice.
"""
from __future__ import annotations

from typing import Any, Optional

from modules.lifeplan import tax

# Germany 2026, employee with statutory health insurance (GKV)
RV_BBG = tax.DE_BBG              # pension 9.3% + unemployment 1.3% up to this
KV_BBG = 69_750.0                # health + care up to this
HEALTH_RATE = 0.0875             # health incl. average extra contribution, employee share
CARE_RATE_KIDS = 0.018
CARE_RATE_NO_KIDS = 0.024
JOINT_SOLI_THRESHOLD = 40_700.0  # soli exemption zone, joint assessment
CHILD_BENEFIT_YEAR = 259.0 * 12  # Kindergeld per child per year, ages 0-17
CHILD_BENEFIT_UNTIL = 18
KID_COST_UNTIL = 22

PARTNER_DEFAULTS: dict[str, Any] = {
    "on": True, "together": 28, "married": 30, "gross": 60_000, "growth": 3,
    "stop_age": None,            # None = same as David's end_age
    "kids": [31, 33], "pt_share": 60, "pt_until": 10, "cost": 1_800, "kid_cost": 0,
}

PARENTAL_LEAVE_NOTE = "parental leave (no Elterngeld: household income above EUR 175k)"


def kid_ages(p: dict[str, Any]) -> list[int]:
    """Birth ages (David's age) of the children; empty fields are skipped."""
    return [int(k) for k in (p.get("kids") or []) if k is not None and k != ""]


def social_gkv(gross: float, care: float) -> float:
    """Employee social contributions with statutory health insurance."""
    return (tax.DE_SOCIAL_RATE * min(gross, RV_BBG)
            + (HEALTH_RATE + care) * min(gross, KV_BBG))


def taxable_partner(gross: float, care: float) -> float:
    """Taxable income of the partner (gross - social - Werbungskosten)."""
    return max(0.0, gross - social_gkv(gross, care) - tax.DE_WERBUNGSKOSTEN)


def taxable_david(gross: float) -> float:
    """David's taxable income, as in ``tax.net_de`` (PKV)."""
    if not gross:
        return 0.0
    social = tax.DE_SOCIAL_RATE * min(gross, tax.DE_BBG)
    return max(0.0, gross - social - tax.DE_PKV_DEDUCTIBLE - tax.DE_WERBUNGSKOSTEN)


def _tax_soli(zve: float) -> float:
    t = tax.income_tax_de(zve)
    return t + tax.soli_de(t)


def net_alone(gross: float, care: float = CARE_RATE_KIDS) -> float:
    """Partner's net pay with individual assessment (Germany, GKV)."""
    if not gross:
        return 0.0
    return gross - social_gkv(gross, care) - _tax_soli(taxable_partner(gross, care))


def splitting_bonus(gross_david: float, gross_partner: float, care: float = CARE_RATE_KIDS) -> float:
    """Tax saved by joint assessment vs. two separate assessments (Germany)."""
    if not gross_partner:
        return 0.0
    zd, zp = taxable_david(gross_david), taxable_partner(gross_partner, care)
    separate = _tax_soli(zd) + _tax_soli(zp)
    joint_tax = 2 * tax.income_tax_de((zd + zp) / 2)
    joint_soli = max(0.0, min(0.055 * joint_tax, 0.119 * (joint_tax - JOINT_SOLI_THRESHOLD)))
    return separate - (joint_tax + joint_soli)


def stop_age(p: dict[str, Any], end_age: int) -> int:
    """Age (David's) after which the partner no longer works."""
    s = p.get("stop_age")
    return int(end_age if s is None or s == "" else s)


def work_share(age: int, p: dict[str, Any]) -> float:
    """1 = full time, 0 = parental leave, pt_share in the part-time years."""
    kids = kid_ages(p)
    if age in kids:
        return 0.0
    born = [k for k in kids if k < age]
    if born and age - max(born) <= p["pt_until"]:
        return p["pt_share"] / 100
    return 1.0


def partner_year(age: int, p: Optional[dict[str, Any]], gross_david: float, loc: str,
                 working: bool, end_age: int) -> dict[str, Any]:
    """Partner effect in one year.

    Returns ``income`` (her net pay incl. splitting bonus and child benefit),
    ``spending`` (her living cost + child cost), ``gross``, ``net`` (her net
    pay incl. splitting bonus), ``child_benefit``, ``cost`` (her extra living
    cost only) and ``note``.
    """
    out = {"income": 0.0, "spending": 0.0, "gross": 0.0, "net": 0.0, "child_benefit": 0.0,
           "cost": 0.0, "note": ""}
    if not p or not p.get("on") or age < p["together"]:
        return out
    g = p["gross"] * (1 + p["growth"] / 100) ** (age - p["together"])
    if age > stop_age(p, end_age):
        g = 0.0
    kids = kid_ages(p)
    g *= work_share(age, p)
    care = CARE_RATE_KIDS if kids else CARE_RATE_NO_KIDS
    if loc == "de":
        n = net_alone(g, care)
        if age >= p["married"] and working:
            n += splitting_bonus(gross_david, g, care)
    else:
        n = tax.net(g, loc)
    kg = sum(CHILD_BENEFIT_YEAR for k in kids if 0 <= age - k < CHILD_BENEFIT_UNTIL)
    kid_cost = sum(p["kid_cost"] * 12 for k in kids if 0 <= age - k < KID_COST_UNTIL)
    cost = p["cost"] * 12
    return {"income": n + kg, "spending": cost + kid_cost, "gross": g, "net": n, "child_benefit": kg,
            "cost": cost, "note": PARENTAL_LEAVE_NOTE if age in kids else ""}
