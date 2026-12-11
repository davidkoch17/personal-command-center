"""Lebensplan v3 "Your targets" and the targets API (single source of truth).

:func:`compute_targets` answers "what must I hit for this plan to work?" for one
main goal and age: if the plan reaches the goal, the targets are the plan's own
path; if not, the smallest realistic fix from :mod:`solve` is applied (spending
cap of at least EUR 2,500 a month first, then at most 3x the planned pay) and that
path is used. If no single realistic change gets there, the plan's own path is
shown with ``no_fix`` set. Out come the "This year" numbers, a
table by period and a month-by-month path for the next 36 months.

:func:`publish` stores the targets of the saved base (``lifeplan_targets.json``)
and appends a dated copy to ``lifeplan_targets_history.jsonl``; the rest of the
dashboard reads only the published file, so playing in the sandbox never changes
other pages.
"""
from __future__ import annotations

import json
import os
import shutil
import tempfile
from datetime import date, datetime
from pathlib import Path
from typing import Any, Optional

from modules.lifeplan import solve
from modules.lifeplan.nearterm import MONTHS, START_YEAR
from modules.lifeplan.timeline import BIRTH_YEAR, END_AGE

PERIODS: list[tuple[str, int, int]] = [
    ("2027", 26, 26), ("2028", 27, 27), ("2029", 28, 28), ("Age 29–34", 29, 34),
    ("Age 35–39", 35, 39), ("Age 40–44", 40, 44), ("Age 45–49", 45, 49), ("Age 50+", 50, END_AGE),
]
DEFAULT_TARGET = {"goal": "free", "age": 40}
MONTHS_AHEAD = 36
BONUS_MONTH = 7
MIN_CAP = 2500.0     # a spending cap below this is not a realistic fix (today ~EUR 3,400)
MAX_SCALE = 3.0      # more than 3x the planned pay is not a realistic fix


def _fix(tp: dict[str, Any], excel: solve.Excel, goal: str, age: int) -> Optional[dict[str, Any]]:
    """Smallest single fix that reaches ``goal`` by ``age``: spending cap first, then income."""
    cap = solve.solve_spend_cap(tp, excel, goal, age)
    if cap is not None and cap >= MIN_CAP:
        cap = float(int(cap // 100) * 100)
        return {"kind": "spend_cap", "label": "spending cap", "value": cap, "until": None,
                "change": solve.cap_change(cap, None),
                "text": f"lifestyle spending capped at €{cap:,.0f} a month"}
    inc = solve.solve_income(tp, excel, goal, age)
    if inc is not None and inc["scale"] <= MAX_SCALE:
        return {"kind": "income", "label": "more income", "value": inc["gross"], "scale": inc["scale"],
                "change": solve.scale_change(inc["scale"]),
                "text": f"gross pay x{inc['scale']:.2f} from 30 (about €{inc['gross']:,.0f} a year)"}
    return None


def _span(vals: list[float]) -> dict[str, float]:
    return {"min": min(vals), "max": max(vals)} if vals else {"min": 0.0, "max": 0.0}


def periods(res: dict[str, Any]) -> list[dict[str, Any]]:
    """Table by period: income, spending, saving, savings rate, net worth at the end, purchases."""
    rows = {r["age"]: r for r in res["rows"]}
    bought: dict[int, list[str]] = {}
    for p in res.get("purchases") or []:
        if p["age"] is not None:
            bought.setdefault(p["age"], []).append(p["label"])
    out = []
    for label, a, b in PERIODS:
        rs = [rows[x] for x in range(a, b + 1) if x in rows]
        if not rs:
            continue
        saving = [r["income"] - r["spending"] for r in rs]
        rate = [(r["income"] - r["spending"]) / r["income"] for r in rs if r["income"] > 0]
        out.append({
            "label": label, "from": a, "to": b,
            "gross": _span([r["gross"] + r["partner_gross"] for r in rs]),
            "net": _span([r["income"] for r in rs]),
            "spend_month": _span([r["spending"] / 12 for r in rs]),
            "save_month": _span([s / 12 for s in saving]),
            "save_year": _span(saving),
            "rate": _span(rate) if rate else None,
            "net_worth_end": rs[-1]["net_worth"],
            "working": any(r["working"] for r in rs),
            "purchases": [x for age in range(a, b + 1) for x in bought.get(age, [])],
        })
    return out


def monthly(res: dict[str, Any], start: dict[str, Any], money: dict[str, Any]) -> list[dict[str, Any]]:
    """Next 36 months (Jan 2027 on): planned net worth, saving, spending budget, ETF
    contribution, cash buffer target and expected income (salary, July bonus).

    Each year of the timeline is split into 12 months: the bonus (net, from the
    3-year money plan) arrives in July, the rest evenly. Saving fills the cash
    buffer first, the rest goes into the ETF. The net-worth path is corrected so
    that December equals the yearly plan.
    """
    rows = {r["year"]: r for r in res["rows"]}
    buffer = float(money.get("buffer") or 0)
    ret_m = (1 + float(money.get("ret") or 0) / 100) ** (1 / 12)
    cash = float(start.get("cash") or 0)
    nw_prev = float(start.get("net_worth") or 0)
    out: list[dict[str, Any]] = []
    for y in range(START_YEAR, START_YEAR + MONTHS_AHEAD // 12):
        r = rows.get(y)
        if not r:
            break
        bonus = float(money.get("bonus") or 0) * (1 + float(money.get("bonus_growth") or 0) / 100) ** (y - START_YEAR)
        bonus = min(bonus, max(0.0, r["income"] * 0.5))
        save_year = r["income"] - r["spending"] - (r.get("purchases_out") or 0)
        save_reg = (save_year - bonus) / 12
        salary_m = (r["income"] - bonus) / 12
        path, nw = [], nw_prev
        for m in range(1, 13):
            nw = nw * ret_m + save_reg + (bonus if m == BONUS_MONTH else 0.0)
            path.append(nw)
        corr = (r["net_worth"] - path[-1]) / 12
        for i, m in enumerate(range(1, 13)):
            s = save_reg + (bonus if m == BONUS_MONTH else 0.0)
            to_cash = max(0.0, min(s, buffer - cash)) if s > 0 else s
            cash += to_cash
            out.append({
                "month": f"{y}-{m:02d}", "label": f"{MONTHS[m - 1]} {y}", "age": y - BIRTH_YEAR,
                "net_worth": path[i] + corr * (i + 1), "saving": s, "spending_budget": r["spending"] / 12,
                "etf": s - to_cash, "cash_target": cash, "buffer_target": buffer,
                "income": salary_m + (bonus if m == BONUS_MONTH else 0.0), "salary": salary_m,
                "bonus": bonus if m == BONUS_MONTH else 0.0, "bonus_month": m == BONUS_MONTH,
            })
        nw_prev = r["net_worth"]
    return out


def compute_targets(tp: dict[str, Any], excel: solve.Excel, goal: str, age: int, start: dict[str, Any],
                    money: dict[str, Any], base: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """Targets for "<goal> by <age>": the plan's path, or the path with the smallest fix."""
    base = base or solve.run(tp, excel)
    plan_age = solve.goal_age(base, goal)
    reached = plan_age is not None and plan_age <= age
    if not reached:
        tp = solve.freeze_purchases(tp, base)
    fix = None if reached else _fix(tp, excel, goal, age)
    res = solve.run(tp, excel, fix["change"]) if fix else base
    first = next((r for r in res["rows"] if r["year"] == START_YEAR), res["rows"][0])
    lad = {g: solve.goal_age(res, g) for g in solve.GOALS}
    return {
        "goal": goal, "goal_label": solve.GOAL_LABELS.get(goal, goal), "age": age,
        "plan_age": plan_age, "reached": reached,
        "fix": None if not fix else {k: v for k, v in fix.items() if k != "change"},
        "no_fix": not reached and fix is None,
        "fixed_age": solve.goal_age(res, goal),
        "this_year": {
            "year": first["year"], "gross": first["gross"] + first["partner_gross"],
            "net": first["income"], "save_month": (first["income"] - first["spending"]) / 12,
            "spend_month": first["spending"] / 12, "net_worth_dec": first["net_worth"],
        },
        "periods": periods(res),
        "monthly": monthly(res, start, money),
        "ladder": lad, "free_age": lad["free"], "end_age": res.get("end_age"),
    }


# --------------------------------------------------------------------------- publish
def read_published(path: Path) -> Optional[dict[str, Any]]:
    """Published targets, or None."""
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def publish(path: Path, history: Path, targets: dict[str, Any], source: str = "save as base") -> dict[str, Any]:
    """Store ``targets`` as the published set (``.bak`` + atomic write) and append a dated
    copy to the history (one JSON object per line)."""
    doc = {**targets, "published": datetime.now().isoformat(timespec="seconds"), "source": source}
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        shutil.copy2(path, path.with_name(path.name + ".bak"))
    fd, tmp = tempfile.mkstemp(prefix=".lifeplan_targets-", suffix=".json", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(doc, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        os.replace(tmp, path)
    except Exception:
        Path(tmp).unlink(missing_ok=True)
        raise
    history.parent.mkdir(parents=True, exist_ok=True)
    with history.open("a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps({"date": date.today().isoformat(), **doc}, ensure_ascii=False) + "\n")
    return doc


def plan_value_for_month(published: dict[str, Any], month: str) -> Optional[dict[str, Any]]:
    """The published monthly row for ``YYYY-MM`` (before the plan starts: the first row's
    start values, after it: the last row)."""
    rows = published.get("monthly") or []
    if not rows:
        return None
    hit = next((r for r in rows if r["month"] == month), None)
    if hit:
        return hit
    return rows[0] if month < rows[0]["month"] else rows[-1]
