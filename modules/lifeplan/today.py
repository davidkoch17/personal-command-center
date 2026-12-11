"""Live "Today" values for Lebensplan v2 (M0), read from the dashboard ledger.

- net worth, cash and portfolio: latest row of ``networth_daily.csv``
- base net salary: average of income category "Salary" over the last 3 full months
- personal spending: average over the last 4 full months, without
  ``CASHFLOW_EXCLUDE_FROM_PERSONAL`` (handled by ``monthly_expenses_by_category``)
- saving target: ``cashflow_goal.json``
"""
from __future__ import annotations

import csv
from datetime import date
from pathlib import Path
from typing import Any, Optional

from core.config import NETWORTH_DAILY_CSV, get_logger
from modules.finance import cashflow

logger = get_logger(__name__)

SALARY_CATEGORY = "Salary"
SALARY_MONTHS = 3
SPENDING_MONTHS = 4


def full_months_before(today: date, n: int) -> list[str]:
    """The ``n`` full calendar months before ``today``'s month, oldest first."""
    y, m = today.year, today.month
    out = []
    for _ in range(n):
        m -= 1
        if m == 0:
            y, m = y - 1, 12
        out.append(f"{y:04d}-{m:02d}")
    return out[::-1]


def latest_networth(path: Path = NETWORTH_DAILY_CSV) -> Optional[dict[str, Any]]:
    """Last row of the daily net-worth CSV as floats (None if missing/empty)."""
    if not path.exists():
        return None
    with path.open(encoding="utf-8", newline="") as fh:
        rows = [r for r in csv.DictReader(fh) if r.get("net_worth_eur")]
    if not rows:
        return None
    last = max(rows, key=lambda r: r["date"])

    def num(key: str) -> float:
        try:
            return float(last.get(key) or 0)
        except ValueError:
            return 0.0
    return {"date": last["date"], "net_worth": num("net_worth_eur"), "cash": num("bank_total"),
            "portfolio": num("portfolio_total_eur") + num("crypto_total_eur"), "debts": num("debts_total")}


def live_today(today: Optional[date] = None, buffer_target: float = 4500) -> dict[str, Any]:
    """M0 baseline from the ledger. Missing parts come back as ``None``."""
    today = today or date.today()
    nw = latest_networth()
    sal_months = full_months_before(today, SALARY_MONTHS)
    sp_months = full_months_before(today, SPENDING_MONTHS)
    have = set(cashflow.available_months())
    salaries = [cashflow.monthly_income_by_category(m).get(SALARY_CATEGORY, 0.0) for m in sal_months if m in have]
    spends = [sum(c["amount"] for c in cashflow.monthly_expenses_by_category(m)) for m in sp_months if m in have]
    salary = sum(salaries) / len(salaries) if salaries else None
    spending = sum(spends) / len(spends) if spends else None
    goal = cashflow.get_savings_goal()
    surplus = salary - spending if salary is not None and spending is not None else None
    cash = nw["cash"] if nw else None
    return {
        "as_of": nw["date"] if nw else None,
        "net_worth": nw["net_worth"] if nw else None,
        "cash": cash,
        "portfolio": nw["portfolio"] if nw else None,
        "net_salary_month": salary,
        "salary_months": [m for m in sal_months if m in have],
        "spending_month": spending,
        "spending_year": spending * 12 if spending is not None else None,
        "spending_months": [m for m in sp_months if m in have],
        "surplus_month": surplus,
        "saving_target_month": goal,
        "saving_vs_target": surplus / goal if surplus is not None and goal else None,
        "buffer_target": buffer_target,
        "buffer_pct": cash / buffer_target if cash is not None and buffer_target else None,
    }


def ledger_months(n: int = 6, today: Optional[date] = None) -> list[dict[str, Any]]:
    """Last ``n`` full months from the ledger: income, spending, saving (oldest first)."""
    today = today or date.today()
    have = set(cashflow.available_months())
    out = []
    for m in full_months_before(today, n):
        if m not in have:
            continue
        s = cashflow.monthly_summary(m)
        out.append({"month": m, "income": s["income_total"], "spending": s["expenses_total"], "saving": s["net"]})
    return out


def networth_series(path: Path = NETWORTH_DAILY_CSV) -> list[dict[str, Any]]:
    """Month-end net worth from the daily CSV (last value per month), oldest first."""
    if not path.exists():
        return []
    by_month: dict[str, dict[str, Any]] = {}
    with path.open(encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            if not r.get("net_worth_eur") or not r.get("date"):
                continue
            m = r["date"][:7]
            if m not in by_month or r["date"] >= by_month[m]["date"]:
                try:
                    by_month[m] = {"date": r["date"], "month": m, "net_worth": float(r["net_worth_eur"])}
                except ValueError:
                    continue
    return [by_month[m] for m in sorted(by_month)]
