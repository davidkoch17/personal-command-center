"""Lebensplan v3, part B: how the published plan feeds the rest of the dashboard.

Everything here works on the *published* targets of the saved base (``Save as
base``), never on the sandbox. Pure functions, except the small history helpers
at the end (monthly check, one JSON object per line).

- Cashflow: plan budget bar for a month (spent vs the plan's spending budget,
  bonus month marked).
- Net worth: plan path next to the actual month-end values, ahead / behind.
- Portfolio: planned ETF contribution per month vs actual; progress to "Free".
- Today: next goal on the ladder.
- Monthly check: one record per month; over-budget streak for the auto to-do.
"""
from __future__ import annotations

import calendar
import json
from datetime import date
from pathlib import Path
from typing import Any, Optional

from core.config import get_logger
from modules.lifeplan.ontrack import plan_net_worth
from modules.lifeplan.targets import plan_value_for_month

logger = get_logger(__name__)

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
LADDER_ORDER = ["safety", "free", "home", "dream"]
LADDER_LABEL = {"safety": "Safety", "free": "Free", "home": "Home", "dream": "Full dream"}
OVER_BUDGET_MONTHS = 3
TODO_TITLE = "Spending over plan budget 3 months in a row: review categories"


def _k(v: float) -> str:
    """Short euro text: €300, €2.1k, €1.2m."""
    a = abs(v)
    if a >= 1e6:
        return f"€{v / 1e6:,.1f}m"
    if a >= 1e4:
        return f"€{v / 1e3:,.0f}k"
    if a >= 1e3:
        return f"€{v / 1e3:,.1f}k"
    return f"€{v:,.0f}"


def month_label(month: str) -> str:
    y, m = month.split("-")
    return f"{MONTHS[int(m) - 1]} {y}"


# ------------------------------------------------------------------ cashflow
def budget_bar(published: Optional[dict[str, Any]], month: str, spent: float,
               today: Optional[date] = None) -> Optional[dict[str, Any]]:
    """Spending this month vs the plan's spending budget for that month."""
    if not published:
        return None
    row = plan_value_for_month(published, month)
    ty = published.get("this_year") or {}
    budget = (row or {}).get("spending_budget") or ty.get("spend_month")
    if not budget:
        return None
    today = today or date.today()
    y, m = int(month[:4]), int(month[5:7])
    last = calendar.monthrange(y, m)[1]
    if (today.year, today.month) == (y, m):
        days_left = last - today.day
    elif (today.year, today.month) < (y, m):
        days_left = last
    else:
        days_left = 0
    in_plan = bool(row and row.get("month") == month)
    bonus_month = bool(in_plan and row.get("bonus_month"))
    return {
        "month": month, "label": month_label(month), "budget": budget, "spent": spent,
        "left": budget - spent, "pct": spent / budget, "over": spent > budget, "days_left": days_left,
        "bonus_month": bonus_month, "bonus": (row or {}).get("bonus") if bonus_month else None,
        "saving_target": published.get("saving_goal") or ty.get("save_month"),
        "in_plan": in_plan,
    }


def bonus_months(published: Optional[dict[str, Any]], year: int) -> list[str]:
    """Months of ``year`` the plan marks as bonus months."""
    return [r["month"] for r in (published or {}).get("monthly") or []
            if r.get("bonus_month") and r["month"].startswith(str(year))]


# ------------------------------------------------------------------ net worth
def networth_vs_plan(published: Optional[dict[str, Any]], actual: list[dict[str, Any]]) -> Optional[dict[str, Any]]:
    """Plan path next to the actual month-end values, plus ahead / behind for the latest month.

    ``actual`` = ``[{month, net_worth}]`` oldest first. The plan path covers the actual
    months (start value before the plan's first month) and the published 36 months.
    """
    if not published:
        return None
    rows = published.get("monthly") or []
    months = sorted({a["month"] for a in actual} | {r["month"] for r in rows})
    act = {a["month"]: a["net_worth"] for a in actual}
    series = [{"month": m, "label": month_label(m), "actual": act.get(m), "plan": plan_net_worth(published, m)}
              for m in months]
    out: dict[str, Any] = {"series": series, "published": published.get("published"), "status": None}
    if not actual:
        return out
    last = actual[-1]
    plan = plan_net_worth(published, last["month"])
    if plan is None:
        return out
    diff = last["net_worth"] - plan
    row = plan_value_for_month(published, last["month"]) or {}
    per_month = max(1.0, float(row.get("saving") or (published.get("this_year") or {}).get("save_month") or 1.0))
    n = round(abs(diff) / per_month, 1)
    tol = max(1000.0, 0.05 * abs(plan))
    if abs(diff) < tol:
        word, tone = f"{_k(abs(diff))} {'ahead' if diff >= 0 else 'behind'} · on plan", "green"
    elif diff > 0:
        word, tone = f"{_k(diff)} ahead · {n:g} months of saving", "green"
    else:
        word, tone = f"{_k(-diff)} behind · {n:g} months of saving", "amber" if diff >= -3 * tol else "red"
    out["status"] = {"month": last["month"], "actual": last["net_worth"], "plan": plan, "diff": diff,
                     "months": n if diff >= 0 else -n, "text": word, "tone": tone}
    return out


# ------------------------------------------------------------------ portfolio
def etf_vs_plan(published: Optional[dict[str, Any]], year: int,
                actual: dict[str, Optional[float]]) -> list[dict[str, Any]]:
    """Planned ETF contribution per month of ``year`` vs actual (``None`` = unknown)."""
    out = []
    for r in (published or {}).get("monthly") or []:
        if not r["month"].startswith(str(year)):
            continue
        plan = float(r.get("etf") or 0)
        act = actual.get(r["month"])
        if r.get("bonus_month"):
            note = f"bonus {_k(float(r.get('bonus') or 0))}"
        elif plan <= 0:
            note = "buffer first"
        else:
            note = ""
        status = None
        if act is not None and plan > 0:
            status = "green" if act >= plan else "amber" if act >= 0.7 * plan else "red"
        out.append({"month": r["month"], "label": MONTHS[int(r["month"][5:7]) - 1], "plan": plan,
                    "actual": act, "note": note, "status": status, "bonus_month": bool(r.get("bonus_month"))})
    return out


def free_progress(published: Optional[dict[str, Any]], liquid: Optional[float]) -> Optional[dict[str, Any]]:
    """Liquid money (portfolio + cash) as a share of the "Free" portfolio of the plan."""
    if not published or liquid is None:
        return None
    need = ((published.get("plan") or {}).get("ladder_need") or {}).get("free")
    if not need:
        return None
    return {"liquid": liquid, "need": need, "pct": max(0.0, liquid / need),
            "free_age": (published.get("plan") or {}).get("free_age") or published.get("free_age")}


# ------------------------------------------------------------------ today
def next_goal(published: Optional[dict[str, Any]], net_worth: Optional[float]) -> Optional[dict[str, Any]]:
    """First ladder level not reached yet (by today's net worth) and how far along it is."""
    if not published or net_worth is None:
        return None
    plan = published.get("plan") or {}
    need = plan.get("ladder_need") or {}
    ages = plan.get("ladder") or {}
    for key in LADDER_ORDER:
        n = need.get(key)
        if not n or net_worth >= n:
            continue
        return {"key": key, "label": LADDER_LABEL[key], "need": n, "pct": max(0.0, net_worth / n),
                "age": ages.get(key), "text": f"{LADDER_LABEL[key]} {_k(n)} · {max(0.0, net_worth / n) * 100:.0f} %"}
    return None


# ------------------------------------------------------------------ monthly check
def over_budget_streak(months: list[dict[str, Any]], published: Optional[dict[str, Any]]) -> int:
    """How many of the latest full ledger months in a row spent more than the plan budget."""
    if not published:
        return 0
    streak = 0
    for m in reversed(months):
        row = plan_value_for_month(published, m["month"])
        budget = (row or {}).get("spending_budget") or (published.get("this_year") or {}).get("spend_month")
        if not budget or m["spending"] <= budget:
            break
        streak += 1
    return streak


def check_record(month: str, kpis: dict[str, Any], published: Optional[dict[str, Any]],
                 net_worth: Optional[float], months: list[dict[str, Any]]) -> dict[str, Any]:
    """One monthly-check record: free age, dream age, net worth vs plan, budget streak."""
    plan = plan_net_worth(published, month) if published else None
    return {
        "month": month, "date": date.today().isoformat(),
        "free_age": kpis.get("free_age"), "dream_age": kpis.get("dream_age"), "home_age": kpis.get("home_age"),
        "net_worth": net_worth, "net_worth_plan": plan,
        "net_worth_diff": (net_worth - plan) if net_worth is not None and plan is not None else None,
        "over_budget_months": over_budget_streak(months, published),
        "last_month": months[-1] if months else None,
        "published": (published or {}).get("published"),
    }


def read_history(path: Path) -> list[dict[str, Any]]:
    """All monthly-check records, oldest first (one per month; a re-run replaces the month)."""
    if not path.exists():
        return []
    by_month: dict[str, dict[str, Any]] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            logger.warning("lifeplan check history: skipped a bad line")
            continue
        if rec.get("month"):
            by_month[rec["month"]] = rec
    return [by_month[m] for m in sorted(by_month)]


def append_history(path: Path, record: dict[str, Any]) -> None:
    """Append one record (the file is append-only; readers keep the last per month)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(record, ensure_ascii=False) + "\n")


def free_age_change(history: list[dict[str, Any]]) -> Optional[int]:
    """Free age now minus last month's (negative = earlier), from the last two records."""
    ages = [h.get("free_age") for h in history[-2:]]
    if len(ages) < 2 or ages[0] is None or ages[1] is None:
        return None
    return int(ages[1]) - int(ages[0])


def todo_fields(record: dict[str, Any]) -> dict[str, Any]:
    """The auto to-do for Personal Admin when spending ran over budget 3 months in a row."""
    lm = record.get("last_month") or {}
    note = (f"Monthly plan check {record['month']}: spending was over the Lebensplan budget "
            f"{record['over_budget_months']} months in a row"
            + (f" (last month {lm.get('month')}: €{lm.get('spending', 0):,.0f})." if lm else ".")
            + " Look at the categories in Cash flow → spending, or raise the budget in the plan and save it as base.")
    return {"title": TODO_TITLE, "project": "5 - Personal Admin", "area": "Banking", "priority": 2,
            "notes": note}
