"""Lebensplan v3 "On track this year": ledger vs the published plan (saved base).

Three chips, green / amber / red:
- net worth now vs the plan for this month (published monthly path; before the
  plan starts, the start value of the saved base),
- saving per month (average of the last 3 full months) vs the saving target,
- spending per month (last 3 full months) vs the plan's spending budget.
Pure functions, no I/O (the API reads the ledger and the published targets).
"""
from __future__ import annotations

from typing import Any, Optional

from modules.lifeplan.targets import plan_value_for_month

GREEN, AMBER, RED = "green", "amber", "red"


def _k(v: float) -> str:
    return f"€{v / 1e3:,.1f}k" if abs(v) >= 1e4 else f"€{v:,.0f}"


def plan_net_worth(published: dict[str, Any], month: str) -> Optional[float]:
    """Planned net worth for ``YYYY-MM``: the start value before the plan's first month."""
    rows = published.get("monthly") or []
    if rows and month < rows[0]["month"]:
        return (published.get("start") or {}).get("net_worth", rows[0]["net_worth"])
    row = plan_value_for_month(published, month)
    return row["net_worth"] if row else None


def this_year_targets(published: Optional[dict[str, Any]], month: str) -> dict[str, Optional[float]]:
    """Saving target and spending budget per month for ``month`` (plan's first year before it starts)."""
    if not published:
        return {"saving": None, "spending": None}
    row = plan_value_for_month(published, month)
    ty = published.get("this_year") or {}
    spend = row["spending_budget"] if row else ty.get("spend_month")
    return {"saving": ty.get("save_month"), "spending": spend}


def chips(live: Optional[dict[str, Any]], months: list[dict[str, Any]], published: Optional[dict[str, Any]],
          month: str, saving_goal: Optional[float] = None) -> dict[str, Any]:
    """The three on-track chips plus the numbers behind them."""
    out: list[dict[str, Any]] = []
    tgt = this_year_targets(published, month)
    save_t = saving_goal if saving_goal else tgt["saving"]
    spend_b = tgt["spending"]
    nw_plan = plan_net_worth(published, month) if published else None
    nw = (live or {}).get("net_worth")
    if nw is not None and nw_plan is not None:
        diff = nw - nw_plan
        tol = max(1000.0, 0.05 * abs(nw_plan))
        tone = GREEN if diff >= -tol else AMBER if diff >= -3 * tol else RED
        word = "on plan" if abs(diff) < tol else (f"{_k(diff)} ahead" if diff > 0 else f"{_k(-diff)} behind")
        out.append({"key": "net_worth", "tone": tone, "text": f"Net worth {_k(nw)} · {word}",
                    "actual": nw, "plan": nw_plan, "diff": diff})
    last = months[-3:]
    if last and save_t:
        avg = sum(m["saving"] for m in last) / len(last)
        tone = GREEN if avg >= save_t else AMBER if avg >= 0.75 * save_t else RED
        out.append({"key": "saving", "tone": tone, "text": f"Saving €{avg:,.0f}/mo · target €{save_t:,.0f}",
                    "actual": avg, "plan": save_t})
    if last and spend_b:
        avg = sum(m["spending"] for m in last) / len(last)
        tone = GREEN if avg <= spend_b else AMBER if avg <= 1.1 * spend_b else RED
        out.append({"key": "spending", "tone": tone, "text": f"Spending €{avg:,.0f}/mo · budget €{spend_b:,.0f}",
                    "actual": avg, "plan": spend_b})
    return {"chips": out, "months": months, "saving_target": save_t, "spending_budget": spend_b,
            "net_worth_plan": nw_plan, "published": (published or {}).get("published")}
