"""Lebensplan v3 "Key issues": live diagnostics of the current plan.

Each rule looks at the computed timeline (plus a few one-change re-runs and
:mod:`solve`) and returns issues ``{key, severity (red|amber), title, why, fix,
effect}``. ``effect`` is the size in years used for sorting. At most five are
shown, red first, then by effect. When nothing is red, a "No blockers. Biggest
risk: ..." line comes from the largest tornado bar. Rules are a list of
functions, so new ones are easy to add. Pure functions, no I/O.
"""
from __future__ import annotations

from typing import Any, Callable, Optional

from modules.lifeplan import solve
from modules.lifeplan.plan_v3 import NEVER, Runner, _item_at, md_chance, years_delta
from modules.lifeplan.timeline import END_AGE, HOUSE_KEY

MAX_ISSUES = 5
Ctx = dict[str, Any]
Issue = dict[str, Any]


def _eur(v: Optional[float]) -> str:
    if v is None:
        return "–"
    a = abs(v)
    s = "−" if v < 0 else ""
    if a >= 1e6:
        return f"{s}€{a / 1e6:.1f}m"
    if a >= 1e4:
        return f"{s}€{a / 1e3:,.0f}k"
    return f"{s}€{a:,.0f}"


def _issue(key: str, severity: str, title: str, why: str, fix: str, effect: float) -> Issue:
    return {"key": key, "severity": severity, "title": title, "why": why, "fix": fix, "effect": float(effect)}


def _rows(ctx: Ctx) -> dict[int, dict[str, Any]]:
    return {r["age"]: r for r in ctx["tl"]["rows"]}


# --------------------------------------------------------------------------- rules
def goal_not_reached(ctx: Ctx) -> list[Issue]:
    """Full dream (or Free) not reached by 75; fix = smallest single change from solve."""
    out = []
    ms = ctx["tl"]["milestones"]
    for goal in ("free", "dream"):
        if ms.get(solve.GOALS[goal]) is not None:
            continue
        lv = next(x for x in ctx["ladder"] if x["key"] == goal)
        last = ctx["tl"]["rows"][-1]
        if goal == "dream":
            title = f"Full dream not reached by 75 (gap {_eur(lv.get('gap'))})."
            why = (f"Running costs after the purchases ~{_eur(last['spending'])} a year, "
                   f"work stops at {ctx['tl'].get('end_age')}.")
        else:
            title = "Not free by 75."
            why = f"Spending ~{_eur(last['spending'])} a year is more than the portfolio can carry."
        fix = _smallest_fix(ctx, goal, END_AGE)
        out.append(_issue(f"goal_{goal}", "red", title, why, fix["text"], fix["effect"]))
        if goal == "free":
            break
    return out


def _smallest_fix(ctx: Ctx, goal: str, age: int) -> dict[str, Any]:
    base = ctx["tl"]
    tp, excel = solve.freeze_purchases(ctx["tp"], base), ctx["excel"]
    cap = solve.solve_spend_cap(tp, excel, goal, age)
    plan_spend = solve.plan_spending_month(base, age)
    if cap is not None and cap >= 2500:
        cap = int(cap // 100) * 100
        got = solve.goal_age(solve.run(tp, excel, solve.cap_change(cap, None)), goal)
        return {"text": f"Fix: spend ≤ €{cap:,.0f}/mo (plan up to €{plan_spend:,.0f}) → "
                        f"{solve.GOAL_LABELS[goal].lower()} at {got}.", "effect": NEVER - (got or NEVER)}
    inc = solve.solve_income(tp, excel, goal, age, base)
    if inc is not None:
        got = solve.goal_age(solve.run(tp, excel, solve.scale_change(inc["scale"])), goal)
        return {"text": f"Fix: earn ~{_eur(inc['gross'])} gross a year from 30 (plan {_eur(inc['plan_gross'])}) → "
                        f"{solve.GOAL_LABELS[goal].lower()} at {got}.", "effect": NEVER - (got or NEVER)}
    stop = solve.solve_stop_age(tp, excel, goal, age)
    if stop is not None:
        return {"text": f"Fix: keep working until {stop}.", "effect": 1}
    return {"text": "No single change fixes it: lower the dream budget (Inputs › Dream life).", "effect": 0}


def liquid_negative(ctx: Ctx) -> list[Issue]:
    """Liquid money below zero in any year: ages, deepest point, the purchase causing it."""
    neg = [r for r in ctx["tl"]["rows"] if r["liquid"] < 0]
    if not neg:
        return []
    deep = min(neg, key=lambda r: r["liquid"])
    first = neg[0]["age"]
    cause = None
    for p in ctx["tl"].get("purchases") or []:
        if p["age"] is not None and p["age"] <= first and (cause is None or p["age"] > cause["age"]):
            cause = p
    ages = f"{neg[0]['age']}–{neg[-1]['age']}" if len(neg) > 1 else str(first)
    fix = "Fix: buy later or with more mortgage."
    effect = len(neg)
    if cause:
        for later in range(cause["age"] + 1, END_AGE + 1):
            res = solve.run(ctx["tp"], ctx["excel"], _item_at(cause["key"], later))
            if all(r["liquid"] >= 0 for r in res["rows"]):
                fix = f"Fix: buy the {cause['label']} at {later} instead of {cause['age']}."
                break
    return [_issue("liquid_negative", "red", f"Liquid money negative at age {ages} (lowest {_eur(deep['liquid'])}).",
                   f"Caused by {cause['label']} at {cause['age']}." if cause else "Spending above income.",
                   fix, effect)]


def purchase_delays_free(ctx: Ctx) -> list[Issue]:
    """A purchase that pushes "free" back by more than 2 years."""
    out = []
    rows = _rows(ctx)
    for pc in ctx["purchase_costs"]:
        y = pc["cost_free"]["years"]
        if y is None or y <= 2:
            continue
        it = next(p for p in ctx["tl"]["purchases"] if p["key"] == pc["key"])
        before = rows.get((it["age"] or 27) - 1, {}).get("liquid")
        after = rows.get(it["age"], {}).get("liquid")
        free_now = ctx["tl"]["milestones"].get("free")
        title = (f"{it['label']} at {it['age']} pushes \"free\" from {free_now - y} to {free_now}."
                 if free_now is not None else f"{it['label']} at {it['age']} delays \"free\" by {y} years.")
        why = f"Cash drops from {_eur(before)} to {_eur(after)}." if before is not None and after is not None else ""
        fix = "Fix: buy it later."
        mv = pc.get("move")
        if mv and mv["free"] is not None:
            fix = (f"Fix: buy at {mv['age']} → free at {mv['free']}, "
                   f"{'house' if it['key'] == HOUSE_KEY else 'item'} 5 years later.")
        out.append(_issue(f"purchase_{it['key']}", "red" if y >= 4 else "amber", title, why, fix, y))
    return out


def lifestyle_eats_raises(ctx: Ctx) -> list[Issue]:
    """Spending growth > 30 % of net pay growth over the next 5 years."""
    rows = _rows(ctx)
    a, b = min(rows), min(rows) + 5
    if b not in rows:
        return []
    d_pay = rows[b]["income"] - rows[a]["income"]
    d_sp = rows[b]["spending"] - rows[a]["spending"]
    if d_pay <= 0 or d_sp / d_pay <= 0.30:
        return []
    share = d_sp / d_pay
    creep = ctx["tp"]["creep"]
    down = ctx["runner"].ages("tor:creep:a", lambda d: d.update(creep=max(0, creep - 10)))
    eff = years_delta(down[ctx["level"]], ctx["runner"].base_ages()[ctx["level"]])
    return [_issue("lifestyle", "amber",
                   f"Lifestyle eats the raises: spending grows {share:.0%} of the extra net pay by {b}.",
                   f"Spending +{_eur(d_sp)} a year vs pay +{_eur(d_pay)} (creep {creep:g} %, partner and children).",
                   f"Fix: creep {max(0, creep - 10):g} % → {ctx['level_label'].lower()} {eff['text']}.",
                   abs(eff["bar"]))]


def stop_before_free(ctx: Ctx) -> list[Issue]:
    """Work stops before "free", or the portfolio shrinks after stopping."""
    tl, ms = ctx["tl"], ctx["tl"]["milestones"]
    end = tl.get("end_age", END_AGE)
    if end >= END_AGE:
        return []
    free = ms.get("free")
    rows = _rows(ctx)
    rule = (ctx["tp"].get("stop") or {}).get("rule", "fixed")
    if free is None or free > end:
        alt = ctx["runner"].ages("stop:free", lambda d: d.update(stop={"rule": "goal", "goal": "free",
                                                                         "min_age": 45}))
        return [_issue("stop_before_free", "red", f"Work stops at {end}, before you are free.",
                       "Stop working is set to a fixed age.",
                       f"Fix: stop when free → free at {alt['free']}." if rule == "fixed" else "Fix: work longer.",
                       NEVER - end)]
    after = [rows[a] for a in range(end + 1, END_AGE + 1) if a in rows]
    shrink = [r for r in after if r["liquid"] < rows[r["age"] - 1]["liquid"] - 1 and not r["purchases_out"]]
    if not shrink:
        return []
    r = shrink[0]
    port_inc = rows[r["age"] - 1]["liquid"] * ctx["tp"]["ret"] / 100
    return [_issue("portfolio_shrinks", "amber", f"Portfolio shrinks after you stop at {end}.",
                   f"Spending {_eur(r['spending'])} vs portfolio income {_eur(port_inc)} at {r['age']}.",
                   "Fix: stop when free, or buy the big items later." if rule == "fixed"
                   else "Fix: buy the big items later or lower their running costs.", len(shrink) / 5)]


def mortgage_too_high(ctx: Ctx) -> list[Issue]:
    """Loan payment above 40 % of household net income in any year."""
    bad = [r for r in ctx["tl"]["rows"] if r.get("loan_payment") and r["income"] > 0
           and r["loan_payment"] > 0.4 * r["income"]]
    if not bad:
        return []
    r = max(bad, key=lambda x: x["loan_payment"] / max(1.0, x["income"]))
    return [_issue("mortgage", "red", f"Mortgage payment {r['loan_payment'] / max(1.0, r['income']):.0%} of net income "
                   f"at {r['age']} ({len(bad)} years over 40 %).",
                   f"{_eur(r['loan_payment'])} a year on {_eur(r['income'])} net income.",
                   "Fix: more own money, a longer repayment, or buy the house later.",
                   len(bad))]


def unlikely_career(ctx: Ctx) -> list[Issue]:
    """The plan needs MD / Partner (chance < 20 %)."""
    c = ctx["tp"]["career"]
    if c.get("plan", "ladder") != "ladder" or c.get("ceiling", "md") != "md":
        return []
    chance = md_chance()
    if chance >= 0.2:
        return []
    stall = ctx["runner"].ages("tor:career:b", lambda d: d["career"].update(ceiling="dir"))
    base = ctx["runner"].base_ages()
    eff = years_delta(stall["free"], base["free"])
    house = f", house at {stall['home']}" if stall.get("home") is not None else ""
    free_txt = f"free at {stall['free']}" if stall["free"] is not None else "not free by 75"
    return [_issue("career", "amber", f"Plan needs MD (chance ~{chance:.0%}).",
                   f"If you stall at Director: {free_txt}{house}.", "See Inputs › Income.", abs(eff["bar"]))]


def guess_inputs(ctx: Ctx) -> list[Issue]:
    """A "guess" input that moves the plan by more than 3 years."""
    big = [s for s in ctx["worth"] if s["size"] > 3]
    if not big:
        return []
    s = big[0]
    return [_issue(f"guess_{s['key']}", "amber", f"{s['label']} is a guess and moves the plan ±{s['size']} years.",
                   "; ".join(f"{e['label']}: {e['text']}" for e in s["effects"]) + ".",
                   "Go to Inputs › Worth finding out.", s["size"])]


def this_year_off_track(ctx: Ctx) -> list[Issue]:
    """Saving or spending from the ledger behind the plan for 3 months in a row."""
    ot = ctx.get("on_track") or {}
    out = []
    months = ot.get("months") or []
    if len(months) >= 3:
        save_t, spend_t = ot.get("saving_target"), ot.get("spending_budget")
        if save_t and all(m["saving"] < save_t for m in months[-3:]):
            avg = sum(m["saving"] for m in months[-3:]) / 3
            out.append(_issue("saving_behind", "amber",
                              f"Saving this year below target (€{avg:,.0f} vs €{save_t:,.0f} a month, 3 months).",
                              "From the ledger.", f"Fix: about €{save_t - avg:,.0f} a month more, or the July bonus.",
                              0.5))
        if spend_t and all(m["spending"] > spend_t for m in months[-3:]):
            avg = sum(m["spending"] for m in months[-3:]) / 3
            out.append(_issue("spending_over", "amber",
                              f"Spending over the plan budget 3 months in a row (€{avg:,.0f} vs €{spend_t:,.0f}).",
                              "From the ledger.", "Fix: review the categories in Cashflow.", 0.5))
    return out


RULES: list[Callable[[Ctx], list[Issue]]] = [
    goal_not_reached, liquid_negative, purchase_delays_free, lifestyle_eats_raises, stop_before_free,
    mortgage_too_high, unlikely_career, guess_inputs, this_year_off_track,
]


def key_issues(ctx: Ctx) -> dict[str, Any]:
    """All rules, sorted (red first, then by effect), max :data:`MAX_ISSUES`."""
    issues: list[Issue] = []
    for rule in RULES:
        try:
            issues += rule(ctx)
        except Exception as exc:  # noqa: BLE001 - one broken rule must not hide the others
            issues.append(_issue(rule.__name__, "amber", f"Check '{rule.__name__}' failed", str(exc), "", 0))
    issues.sort(key=lambda i: (i["severity"] != "red", -i["effect"]))
    shown = issues[:MAX_ISSUES]
    summary = None
    if not any(i["severity"] == "red" for i in shown):
        top = (ctx.get("tornado") or [None])[0]
        summary = (f"No blockers. Biggest risk: {top['b']['label']} ({top['b']['text']} for "
                   f"{ctx['level_label'].lower()})." if top else "No blockers.")
    return {"issues": shown, "total": len(issues), "summary": summary}
