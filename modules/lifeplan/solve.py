"""Goal-seek for Lebensplan v3 ("What does it take?").

Each solver changes one thing, keeps the rest of the plan fixed and bisects on
``timeline.simulate`` until the goal level is reached by the target age:

- ``spend_cap``: the most household lifestyle spending per month (today's money),
  from now on (a cap that ended at the target age would make "free" meaningless),
- ``extra_save``: extra saving per month on top of the plan,
- ``income``: David's gross pay (from age 30) scaled up or down,
- ``stop_age``: the earliest fixed age to stop working.

Money answers are exact to EUR 100 (a month) or EUR 100 of gross pay a year;
ages are whole years. While solving, every purchase stays at its plan age
(:func:`freeze_purchases`), otherwise cheaper living would also buy the house
earlier and the answers would stop being monotonic. Pure functions, no I/O.
"""
from __future__ import annotations

import copy
from typing import Any, Callable, Optional

from modules.lifeplan.career import START_AGE
from modules.lifeplan.timeline import END_AGE, simulate

Excel = Optional[list[tuple[float, float]]]
Change = Callable[[dict[str, Any]], None]

# goal-ladder level -> timeline milestone key
GOALS: dict[str, str] = {"safety": "safety", "free": "free", "home": "house", "dream": "dream"}
GOAL_LABELS: dict[str, str] = {"safety": "Safety", "free": "Free", "home": "Home", "dream": "Full dream"}
INCOME_FROM = 30
TOL_EUR = 100.0


def goal_age(res: dict[str, Any], goal: str) -> Optional[int]:
    """Age the goal level is reached in a simulation result (None = not by 75)."""
    return res["milestones"].get(GOALS.get(goal, goal))


def variant(tp: dict[str, Any], change: Change) -> dict[str, Any]:
    """Deep copy of the timeline parameters with one change applied."""
    d = copy.deepcopy(tp)
    change(d)
    return d


def run(tp: dict[str, Any], excel: Excel, change: Optional[Change] = None) -> dict[str, Any]:
    """Simulate the plan, optionally with one change."""
    return simulate(variant(tp, change) if change else tp, excel)


def freeze_purchases(tp: dict[str, Any], res: dict[str, Any]) -> dict[str, Any]:
    """Copy of ``tp`` with every bought item fixed at its plan age ("the others fixed"), so a
    solver's change does not also move the auto purchases."""
    ages = {p["key"]: p["age"] for p in res.get("purchases") or [] if p["age"] is not None}
    d = copy.deepcopy(tp)
    for it in (d.get("purchases") or {}).get("items") or []:
        if it["key"] in ages:
            it["mode"] = ages[it["key"]]
    return d


def reached(tp: dict[str, Any], excel: Excel, goal: str, age: int, change: Change) -> bool:
    a = goal_age(run(tp, excel, change), goal)
    return a is not None and a <= age


def _bisect(ok: Callable[[float], bool], lo: float, hi: float, tol: float, want_max: bool) -> Optional[float]:
    """Threshold of a monotonic test on [lo, hi].

    ``want_max``: largest x with ok(x) (ok holds below the threshold), else the
    smallest x with ok(x) (ok holds above it). None if no x in the range works.
    """
    if want_max:
        if not ok(lo):
            return None
        if ok(hi):
            return hi
        while hi - lo > tol:
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if ok(mid) else (lo, mid)
        return lo
    if not ok(hi):
        return None
    if ok(lo):
        return lo
    while hi - lo > tol:
        mid = (lo + hi) / 2
        lo, hi = (lo, mid) if ok(mid) else (mid, hi)
    return hi


# --------------------------------------------------------------------------- changes
def cap_change(cap_month: float, until: Optional[int]) -> Change:
    def f(d: dict[str, Any]) -> None:
        d["spend_cap"] = cap_month
        d["cap_until"] = until
    return f


def save_change(extra_month: float) -> Change:
    def f(d: dict[str, Any]) -> None:
        d["extra_save"] = (d.get("extra_save") or 0) + extra_month
    return f


def scale_change(scale: float) -> Change:
    def f(d: dict[str, Any]) -> None:
        d["income_scale"] = scale
        d["scale_from"] = INCOME_FROM
    return f


def stop_change(age: int) -> Change:
    def f(d: dict[str, Any]) -> None:
        d["stop"] = {**(d.get("stop") or {}), "rule": "fixed"}
        d["end_age"] = age
    return f


# --------------------------------------------------------------------------- plan values
def plan_spending_month(res: dict[str, Any], until: int) -> float:
    """Highest lifestyle spending per month in the plan up to ``until``."""
    vals = [r["lifestyle"] for r in res["rows"] if r["age"] <= until]
    return max(vals) / 12 if vals else 0.0


def plan_gross(res: dict[str, Any], until: int) -> float:
    """Average gross pay a year from :data:`INCOME_FROM` to ``until`` (working years)."""
    vals = [r["gross"] for r in res["rows"] if INCOME_FROM <= r["age"] <= until and r["gross"] > 0]
    return sum(vals) / len(vals) if vals else 0.0


# --------------------------------------------------------------------------- solvers
def solve_spend_cap(tp: dict[str, Any], excel: Excel, goal: str, age: int) -> Optional[float]:
    """Most lifestyle spending per month (until ``age``) that still reaches the goal by ``age``."""
    return _bisect(lambda x: reached(tp, excel, goal, age, cap_change(x, None)), 500.0, 100_000.0, TOL_EUR, True)


def solve_extra_save(tp: dict[str, Any], excel: Excel, goal: str, age: int) -> Optional[float]:
    """Least extra saving per month that reaches the goal by ``age`` (0 = already reached)."""
    return _bisect(lambda x: reached(tp, excel, goal, age, save_change(x)), 0.0, 300_000.0, TOL_EUR, False)


def solve_income(tp: dict[str, Any], excel: Excel, goal: str, age: int,
                 base: Optional[dict[str, Any]] = None) -> Optional[dict[str, float]]:
    """Least gross pay a year (from 30, average to ``age``) that reaches the goal by ``age``."""
    base = base or run(tp, excel)
    g = plan_gross(base, max(age, INCOME_FROM + 1))
    if g <= 0 or age <= INCOME_FROM:
        return None
    s = _bisect(lambda x: reached(tp, excel, goal, age, scale_change(x)), 0.1, 20.0, TOL_EUR / g, False)
    return None if s is None else {"scale": s, "gross": s * g, "plan_gross": g}


def solve_stop_age(tp: dict[str, Any], excel: Excel, goal: str, age: int) -> Optional[int]:
    """Earliest fixed age to stop working that still reaches the goal by ``age``."""
    lo, hi = START_AGE, min(END_AGE, age)
    if not reached(tp, excel, goal, age, stop_change(hi)):
        return None
    while lo < hi:
        mid = (lo + hi) // 2
        if reached(tp, excel, goal, age, stop_change(mid)):
            hi = mid
        else:
            lo = mid + 1
    return lo


def _eur(v: float) -> str:
    if abs(v) >= 1e6:
        return f"€{v / 1e6:.2f}m".replace(".00m", "m")
    if abs(v) >= 1e5:
        return f"€{v / 1e3:,.0f}k"
    return f"€{v:,.0f}"


def solve_all(tp: dict[str, Any], excel: Excel, goal: str, age: int) -> dict[str, Any]:
    """All four answers for "Reach <goal> by <age>", each as numbers plus one sentence.
    Purchases stay at their plan ages while solving."""
    base = run(tp, excel)
    tp = freeze_purchases(tp, base)
    now = goal_age(base, goal)
    plan_spend = plan_spending_month(base, age)
    plan_end = base.get("end_age", END_AGE)
    cap = solve_spend_cap(tp, excel, goal, age)
    extra = solve_extra_save(tp, excel, goal, age)
    inc = solve_income(tp, excel, goal, age, base)
    stop = solve_stop_age(tp, excel, goal, age)
    label = GOAL_LABELS.get(goal, goal)
    answers = []
    if cap is None:
        answers.append({"key": "spend_cap", "value": None, "plan": plan_spend,
                        "text": "No spending level gets there on its own."})
    else:
        cap = round(cap / 100) * 100 if cap < 100_000 else cap
        answers.append({"key": "spend_cap", "value": cap, "plan": plan_spend,
                        "text": (f"Spend at most {_eur(cap)} a month (household lifestyle, today's money) "
                                 f"from now on (plan: up to {_eur(plan_spend)})")})
    if extra is None:
        answers.append({"key": "extra_save", "value": None, "text": "Extra saving alone does not get there."})
    else:
        extra = round(extra / 100) * 100
        answers.append({"key": "extra_save", "value": extra,
                        "text": ("No extra saving needed" if extra <= 0 else
                                 f"Save {_eur(extra)} a month more than the plan")})
    if inc is None:
        answers.append({"key": "income", "value": None, "text": "More pay alone does not get there."})
    else:
        answers.append({"key": "income", "value": inc["gross"], "plan": inc["plan_gross"],
                        "text": (f"Earn {_eur(inc['gross'])} gross a year on average from {INCOME_FROM} "
                                 f"(plan: {_eur(inc['plan_gross'])})")})
    if stop is None:
        answers.append({"key": "stop_age", "value": None, "plan": plan_end,
                        "text": f"Working longer alone does not get there by {age}."})
    else:
        answers.append({"key": "stop_age", "value": stop, "plan": plan_end,
                        "text": f"Keep working until at least {stop} (plan: {plan_end})"})
    return {"goal": goal, "goal_label": label, "age": age, "plan_age": now,
            "reached": now is not None and now <= age, "answers": answers}
