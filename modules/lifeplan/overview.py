"""Lebensplan v2 "Overview" tab: everything on one page, built on the v2 timeline.

Takes the already computed timeline (``timeline.simulate``), its parameters,
the Dream life result and the lever run, and derives the verdict sentence,
KPI row, chart events, life lanes and the "where the numbers come from"
table. Pure functions, no I/O. The numbers are the same as the header KPIs
because they come from the same timeline run.
"""
from __future__ import annotations

import copy
from typing import Any, Callable, Optional

from modules.lifeplan import dream as dream_mod
from modules.lifeplan import partner as partner_mod
from modules.lifeplan.career import LOCATIONS, START_AGE
from modules.lifeplan.timeline import END_AGE, net_worth_at, simulate

LOC_NAMES = {"de": "Germany", "uk": "London", "ch": "Zurich", "ae": "Dubai"}


def _eur(v: Optional[float]) -> str:
    if v is None:
        return "–"
    if abs(v) >= 1e6:
        return f"EUR {v / 1e6:.1f}m".replace(".", ",")
    return f"EUR {v:,.0f}".replace(",", ".")


def _age(a: Optional[int]) -> str:
    return "not by 75" if a is None else f"age {a}"


# --------------------------------------------------------------------------- KPIs
def kpis(tl: dict[str, Any], tp: dict[str, Any], dream_target: float) -> list[dict[str, Any]]:
    """KPI row: same milestones as the header, plus net worth and lowest liquid money."""
    ms = tl["milestones"]
    low = min(tl["rows"], key=lambda r: r["liquid"])
    partner_on = bool((tp.get("partner") or {}).get("on"))
    out = [
        {"key": "free_today", "label": "Free at today's spending", "age": ms.get("free_today"), "tab": "timeline"},
    ]
    if partner_on:
        out.append({"key": "free_partner", "label": "Free while she keeps working",
                    "age": ms.get("free_partner"), "tab": "timeline"})
    out += [
        {"key": "m1", "label": "EUR 1m", "age": ms.get("m1"), "tab": "timeline"},
        {"key": "house", "label": "Grünwald house", "age": ms.get("house"), "tab": "dream"},
        {"key": "dream", "label": "Dream reached", "age": ms.get("dream"), "tab": "dream"},
        {"key": "dream_target", "label": "Dream target", "amount": dream_target, "tab": "dream"},
        {"key": "nw40", "label": "Net worth at 40", "amount": net_worth_at(tl, 40), "tab": "timeline"},
        {"key": "nw50", "label": "Net worth at 50", "amount": net_worth_at(tl, 50), "tab": "timeline"},
        {"key": "low_liquid", "label": "Lowest liquid money", "amount": low["liquid"], "age": low["age"],
         "tab": "next" if low["age"] <= START_AGE + 2 else "timeline"},
    ]
    return out


# --------------------------------------------------------------------------- events
def events(tl: dict[str, Any], tp: dict[str, Any]) -> list[dict[str, Any]]:
    """Markers on the age axis; ``tab`` is the tab that sets the event."""
    ev: list[dict[str, Any]] = []
    rows = tl["rows"]
    end_age = int(tp["end_age"])
    prev_title, prev_loc = None, None
    for r in rows:
        if r["age"] > end_age or not r["title"]:
            continue
        if r["title"] != prev_title:
            kind = "career"
            label = r["title"]
            if prev_loc is not None and r["loc"] != prev_loc:
                kind, label = "move", f"Move to {LOC_NAMES.get(r['loc'], r['loc'])}: {r['title']}"
            if prev_title is not None or r["age"] == START_AGE:
                ev.append({"age": r["age"], "kind": kind, "label": label,
                           "tab": "company" if "Owner-CEO" in r["title"] else "career"})
        prev_title, prev_loc = r["title"], r["loc"]
    side, buy = tp["side"], tp["buy"]
    if side.get("on"):
        ev.append({"age": side["age"], "kind": "business", "label": "Side business starts", "tab": "company",
                   "detail": f"profit {_eur(side['profit'])} a year after {side['ramp']} years"})
        if side.get("sale"):
            ev.append({"age": side["sale_age"], "kind": "business", "label": "Side business sold", "tab": "company",
                       "detail": _eur(side["sale"])})
    if buy.get("on"):
        ev.append({"age": buy["age"], "kind": "business", "label": "Buy a company", "tab": "company",
                   "detail": f"equity {_eur(buy['equity'])}"})
        ev.append({"age": buy["age"] + buy["years"], "kind": "business", "label": "Company sold", "tab": "company",
                   "detail": _eur(buy["payout"])})
    pp = tp.get("partner") or {}
    if pp.get("on"):
        ev.append({"age": pp["together"], "kind": "partner", "label": "Together", "tab": "timeline"})
        ev.append({"age": pp["married"], "kind": "partner", "label": "Married", "tab": "timeline"})
        for i, k in enumerate(partner_mod.kid_ages(pp), start=1):
            ev.append({"age": k, "kind": "child", "label": f"Child {i}", "tab": "timeline"})
    for it in tl.get("purchases") or []:
        if it["age"] is not None:
            ev.append({"age": it["age"], "kind": "purchase", "label": it["label"], "tab": "timeline",
                       "detail": f"{_eur(it['price'])}, cash out {_eur(it['equity'])}", "key": it["key"]})
    car = tp.get("car") or {}
    if car.get("on"):
        ev.append({"age": car["age"], "kind": "purchase", "label": "Car now", "tab": "next",
                   "detail": _eur(car["price"])})
    if end_age < END_AGE:
        ev.append({"age": end_age + 1, "kind": "stop", "label": "Stop working", "tab": "timeline"})
    return sorted(ev, key=lambda e: e["age"])


# --------------------------------------------------------------------------- lanes
def _segments(values: list[tuple[int, Optional[str]]]) -> list[dict[str, Any]]:
    """Run-length segments [{from, to, label}] of consecutive equal labels (None = gap)."""
    out: list[dict[str, Any]] = []
    for age, label in values:
        if label is None:
            continue
        if out and out[-1]["label"] == label and out[-1]["to"] == age - 1:
            out[-1]["to"] = age
        else:
            out.append({"from": age, "to": age, "label": label})
    return out


def lanes(tl: dict[str, Any], tp: dict[str, Any]) -> list[dict[str, Any]]:
    """Gantt lanes on the same age axis as the chart."""
    rows = tl["rows"]
    end_age = int(tp["end_age"])
    career = _segments([(r["age"], r["title"] or None) for r in rows])
    loc_of = {r["age"]: r["loc"] for r in rows}
    for s in career:
        s["loc"] = loc_of[s["from"]]
        s["tone"] = s["loc"]
    out = [{"key": "career", "label": "Career", "tab": "career", "segments": career}]

    pp = tp.get("partner") or {}
    if pp.get("on"):
        stop = partner_mod.stop_age(pp, end_age)

        def ps(age: int) -> Optional[str]:
            if age < pp["together"] or age > stop:
                return None
            w = partner_mod.work_share(age, pp)
            return "leave" if w == 0 else ("full time" if w >= 1 else f"part time {pp['pt_share']:g} %")
        out.append({"key": "partner", "label": "Partner", "tab": "timeline",
                    "segments": [{**s, "tone": s["label"].split()[0]} for s in
                                 _segments([(r["age"], ps(r["age"])) for r in rows])]})
        kids = []
        for i, k in enumerate(partner_mod.kid_ages(pp), start=1):
            kids.append({"from": k, "to": min(END_AGE, k + partner_mod.CHILD_BENEFIT_UNTIL - 1),
                         "label": f"Child {i}", "tone": "child"})
        out.append({"key": "children", "label": "Children", "tab": "timeline", "segments": kids})

    biz = []
    side, buy = tp["side"], tp["buy"]
    if side.get("on"):
        to = side["sale_age"] if side.get("sale") else end_age
        biz.append({"from": side["age"], "to": min(to, end_age), "label": "Side business", "tone": "side"})
    if buy.get("on"):
        biz.append({"from": buy["age"], "to": buy["age"] + buy["years"] - 1, "label": "Own company",
                    "tone": "company"})
    out.append({"key": "business", "label": "Side business / company", "tab": "company", "segments": biz})

    owned = []
    for it in tl.get("purchases") or []:
        if it["age"] is not None:
            owned.append({"from": it["age"], "to": END_AGE, "label": it["label"],
                          "tone": "home" if "house" in it["key"] else "car"})
    out.append({"key": "homes", "label": "Homes and cars", "tab": "timeline", "segments": owned})

    free = tl["milestones"].get("free_today")

    def ws(age: int) -> str:
        if age > end_age:
            return "stopped working"
        return "working, free" if free is not None and age >= free else "working"
    out.append({"key": "work", "label": "Working / free", "tab": "timeline",
                "segments": [{**s, "tone": {"working": "work", "working, free": "free"}.get(s["label"], "stop")}
                             for s in _segments([(r["age"], ws(r["age"])) for r in rows])]})
    return out


# --------------------------------------------------------------------------- drivers
Variant = Callable[[dict[str, Any]], None]


def _metrics(res: dict[str, Any]) -> dict[str, Any]:
    ms = res["milestones"]
    return {"dream_age": ms.get("dream"), "free_age": ms.get("free_today"), "nw50": net_worth_at(res, 50)}


def _effect(var: dict[str, Any], cur: dict[str, Any]) -> dict[str, Any]:
    """Change in dream age (years, negative = earlier) and a sort weight."""
    a, b = var["dream_age"], cur["dream_age"]
    if a is None and b is None:
        d, weight = None, 0.0
    elif a is None:
        d, weight = None, 50.0           # dream lost
    elif b is None:
        d, weight = None, 50.0 + (END_AGE - a) / 100   # dream won
    else:
        d, weight = a - b, float(abs(a - b))
    dnw = None if var["nw50"] is None or cur["nw50"] is None else var["nw50"] - cur["nw50"]
    weight += abs(dnw or 0) / 1e9         # tie-break on net worth at 50
    return {"dream_age": a, "d_dream": d, "d_nw50": dnw, "weight": weight}


def drivers(tl: dict[str, Any], tp: dict[str, Any], dream_p: dict[str, Any], dream_res: dict[str, Any],
            lever_out: Optional[dict[str, Any]], excel: Optional[list[tuple[float, float]]] = None
            ) -> list[dict[str, Any]]:
    """One row per driver (value, source tab, effect of its lever variation), largest effect first."""
    cur = _metrics(tl)
    lev = {r["key"]: r for r in (lever_out or {}).get("rows") or []}

    def lever(keys: list[str]) -> Optional[dict[str, Any]]:
        best = None
        for k in keys:
            r = lev.get(k)
            if not r:
                continue
            e = _effect({"dream_age": r["dream_age"], "nw50": r["nw50"]}, cur)
            if best is None or e["weight"] > best["weight"]:
                best = {**e, "variation": r["label"]}
        return best

    def custom(label: str, fn: Variant) -> dict[str, Any]:
        d = copy.deepcopy(tp)
        fn(d)
        return {**_effect(_metrics(simulate(d, excel)), cur), "variation": label}

    def with_wr(wr: float) -> Variant:
        r = dream_mod.calc({**dream_p, "wr": wr})

        def f(d: dict[str, Any]) -> None:
            d["wr"] = wr
            d["dream"] = r["target"]
            if d.get("dream_portfolio") is not None:
                d["dream_portfolio"] = r["portfolio_needed"] + r["reserve"]
        return f

    def cheaper_running(d: dict[str, Any]) -> None:
        d["dream"] -= 0.1 * dream_res["portfolio_needed"]
        if d.get("dream_portfolio") is not None:
            d["dream_portfolio"] -= 0.1 * dream_res["portfolio_needed"]

    c, side, buy, pp = tp["career"], tp["side"], tp["buy"], tp.get("partner") or {}
    moves = [m for m in c.get("moves") or [] if m.get("on")]
    move_txt = ", ".join(f"{LOC_NAMES.get(m['loc'], m['loc'])} at {m['age']}" for m in moves) or "no moves"
    biz = []
    if side.get("on"):
        biz.append(f"side business {_eur(side['profit'])} a year from {side['age']}")
    if buy.get("on"):
        biz.append(f"company at {buy['age']}, exit {_eur(buy['payout'])}")
    rows = [
        {"key": "today", "label": "Start net worth and spending", "tab": "today",
         "value": f"{_eur(tp['nw0'])} · {_eur(tp['spend0'])} a year", **(lever(["spend_less"]) or {})},
        {"key": "saving", "label": "Saving and buffer", "tab": "next",
         "value": "car now " + (_eur(tp["car"]["price"]) if tp["car"].get("on") else "off"),
         **(lever(["car"]) or {})},
        {"key": "dream", "label": "Dream target and running costs", "tab": "dream",
         "value": f"{_eur(dream_res['target'])} · running {_eur(dream_res['running'])} a month",
         **custom("Dream running costs 10 % lower", cheaper_running)},
        {"key": "career", "label": "Career path and moves", "tab": "career",
         "value": f"{c.get('plan', 'ladder')} to {c.get('ceiling', 'md')} · {move_txt}",
         **(lever(["london", "zurich", "dubai", "pe_de", "pe_uk", "stall_dir"]) or {})},
        {"key": "company", "label": "Side business / company", "tab": "company",
         "value": " · ".join(biz) or "off",
         **(lever(["side_more", "side_off", "buy_solid", "buy_strong"]) or {})},
        {"key": "partner", "label": "Partner", "tab": "timeline",
         "value": (f"together {pp['together']}, married {pp['married']}, {_eur(pp['gross'])} gross"
                   if pp.get("on") else "off"),
         **(lever(["partner_full_time" if pp.get("on") else "partner_on"]) or {})},
        {"key": "return", "label": "Return after inflation", "tab": "timeline", "value": f"{tp['ret']:g} %",
         **custom("Return 1 point lower", lambda d: d.update(ret=d["ret"] - 1))},
        {"key": "creep", "label": "Lifestyle creep", "tab": "timeline", "value": f"{tp['creep']:g} % of each raise",
         **(lever(["creep_down", "creep_up"]) or {})},
        {"key": "withdrawal", "label": "Withdrawal rate and tax", "tab": "dream",
         "value": f"{tp['wr']:g} % · tax {tp['wtax']:g} %",
         **custom("Withdrawal rate 4.0 %" if tp["wr"] < 4 else "Withdrawal rate 3.0 %",
                  with_wr(4.0 if tp["wr"] < 4 else 3.0))},
    ]
    for r in rows:
        r.setdefault("weight", 0.0)
    return sorted(rows, key=lambda r: -r["weight"])


# --------------------------------------------------------------------------- verdict
def verdict(tl: dict[str, Any], tp: dict[str, Any], top: Optional[dict[str, Any]]) -> str:
    """One sentence from the numbers."""
    ms = tl["milestones"]
    parts = []
    free = ms.get("free_today")
    parts.append(f"you are free at {free}" if free is not None else "you are not free by 75")
    house = ms.get("house")
    if tp["purchases"].get("on"):
        bought = [p for p in tl.get("purchases") or [] if p["age"] is not None]
        if house is not None:
            parts.append(f"buy the Grünwald house at {house}")
        last = max((p["age"] for p in bought), default=None)
        n_all = len(tl.get("purchases") or [])
        if last is not None and len(bought) == n_all and n_all > 1:
            parts.append(f"own everything on the list at {last}")
        elif n_all and len(bought) < n_all:
            parts.append(f"{n_all - len(bought)} of {n_all} purchases never happen")
    elif house is not None:
        parts.append(f"could afford the Grünwald house at {house}")
    d = ms.get("dream")
    tail = (f"reach the full dream life at {d}" if d is not None else "do not reach the full dream life by 75")
    text = "On this plan " + ", ".join(parts) + " and " + tail + "."
    if top and top.get("weight"):
        text += f" Biggest lever: {top['label'].lower()} ({top['variation']})."
    return text


def build(tl: dict[str, Any], tp: dict[str, Any], dream_p: dict[str, Any], dream_res: dict[str, Any],
          lever_out: Optional[dict[str, Any]], excel: Optional[list[tuple[float, float]]] = None
          ) -> dict[str, Any]:
    """Everything the Overview tab needs that is not already in ``timeline``."""
    drv = drivers(tl, tp, dream_p, dream_res, lever_out, excel) if lever_out is not None else []
    dream_line = tp.get("dream_portfolio") if tp["purchases"].get("on") and tp.get("dream_portfolio") else tp["dream"]
    return {
        "verdict": verdict(tl, tp, drv[0] if drv else None),
        "kpis": kpis(tl, tp, dream_res["target"]),
        "events": events(tl, tp),
        "lanes": lanes(tl, tp),
        "drivers": drv,
        "purchases": tl.get("purchases") or [],
        "dream_line": {"value": dream_line,
                       "label": ("Dream: liquid money for running costs + reserve"
                                 if dream_line != tp["dream"] else "Dream target (net worth)")},
        "locations": {k: LOC_NAMES.get(k, k) for k in LOCATIONS},
    }
