"""Lebensplan v3 "Plan" screen: goal ladder, KPIs, verdict, tornado, purchase costs,
input sensitivities and "worth finding out".

Built on the already computed timeline (``timeline.simulate``) and its parameters;
every "what if" is one more simulate run with a single change. Pure functions,
no I/O.
"""
from __future__ import annotations

from typing import Any, Callable, Optional

from modules.lifeplan.career import PATHS
from modules.lifeplan.solve import GOAL_LABELS, Change, Excel, goal_age, run
from modules.lifeplan.timeline import END_AGE, HOUSE_KEY, net_worth_at

LEVELS = ("safety", "free", "home", "dream")
NEVER = END_AGE + 1          # "not by 75" counts as 76 when sizing bars


# --------------------------------------------------------------------------- helpers
def _eur(v: Optional[float]) -> str:
    if v is None:
        return "–"
    a = abs(v)
    sign = "−" if v < 0 else ""
    if a >= 1e6:
        return f"{sign}€{a / 1e6:.2f}m"
    if a >= 1e4:
        return f"{sign}€{a / 1e3:,.0f}k"
    return f"{sign}€{a:,.0f}"


def years_delta(var: Optional[int], cur: Optional[int]) -> dict[str, Any]:
    """Change of a goal age (negative = earlier). ``bar`` counts "never" as 76."""
    if var is None and cur is None:
        return {"years": 0, "bar": 0, "text": "not by 75 either way", "never": True}
    bar = (var if var is not None else NEVER) - (cur if cur is not None else NEVER)
    if var is None:
        return {"years": None, "bar": bar, "text": "not by 75 any more", "never": True}
    if cur is None:
        return {"years": None, "bar": bar, "text": f"reached at {var} (now not by 75)", "never": False}
    d = var - cur
    if d == 0:
        return {"years": 0, "bar": 0, "text": "no change", "never": False}
    return {"years": d, "bar": d, "text": f"{abs(d)} y {'earlier' if d < 0 else 'later'}", "never": False}


def _cost_text(with_age: Optional[int], without: Optional[int]) -> dict[str, Any]:
    """Years a purchase costs: goal age with it minus goal age without it."""
    if with_age is None and without is None:
        return {"years": None, "text": "–"}
    if with_age is None:
        return {"years": None, "text": f"blocks it (else {without})"}
    if without is None:
        return {"years": None, "text": "0"}
    d = with_age - without
    return {"years": d, "text": "0" if d == 0 else f"{'+' if d > 0 else '−'}{abs(d)} year{'s' if abs(d) != 1 else ''}"}


# --------------------------------------------------------------------------- ladder
def ladder(tl: dict[str, Any], tp: dict[str, Any], totals: dict[str, Any], nw_now: float) -> list[dict[str, Any]]:
    """Four goal levels with EUR needed, age reached and progress (net worth now / needed)."""
    ms = tl["milestones"]
    rows = {r["age"]: r for r in tl["rows"]}
    free_age = ms.get("free")
    free_row = rows.get(free_age) or tl["rows"][-1]
    free_need = free_row.get("free_need_life") or 0.0
    house = next((p for p in tl.get("purchases") or [] if p["key"] == HOUSE_KEY), None)
    home_need = house["equity"] if house else tp["house_price"] * 0.3
    last = tl["rows"][-1]
    not_bought = sum(p["equity"] for p in tl.get("purchases") or [] if p["age"] is None)
    gap = max(0.0, totals["liquid_needed"] - last["liquid"]) + not_bought if ms.get("dream") is None else 0.0

    def lvl(key: str, need: float, age: Optional[int], note: str, **extra: Any) -> dict[str, Any]:
        return {"key": key, "label": GOAL_LABELS[key], "need": need, "age": age, "note": note,
                "progress": max(0.0, min(1.0, nw_now / need)) if need else 0.0, **extra}
    return [
        lvl("safety", float(tp.get("safety") or 0), ms.get("safety"), "cash buffer + €100k"),
        lvl("free", free_need, free_age, "portfolio carries the household spending then"),
        lvl("home", home_need, ms.get("house"), "Grünwald bought and still on the way to free", cash=True),
        lvl("dream", totals["total"], ms.get("dream"), "all purchases + running costs paid by the portfolio",
            gap=gap),
    ]


def measure_level(lad: list[dict[str, Any]], nw_now: float) -> str:
    """Level the sensitivities are measured on: the first of Free / Home / Full dream not
    reached today (Safety is a cash cushion, not a plan goal)."""
    for lv in lad:
        if lv["key"] != "safety" and nw_now < lv["need"]:
            return lv["key"]
    return "dream"


# --------------------------------------------------------------------------- KPIs + verdict
LEVER_NOUN = {"spending": "your spending", "creep": "how much of each raise goes into lifestyle",
              "return": "the market return", "career": "how far your career goes",
              "partner": "your partner's income", "house": "when you buy the house"}


def kpis(tl: dict[str, Any], tp: dict[str, Any], totals: dict[str, Any], lad: list[dict[str, Any]]) -> dict[str, Any]:
    ms = tl["milestones"]
    house = next((p for p in tl.get("purchases") or [] if p["key"] == HOUSE_KEY), None)
    own = None
    if house and house.get("price"):
        own = round((1 - (house.get("loan") or 0) / house["price"]) * 100)
    dream = next(lv for lv in lad if lv["key"] == "dream")
    return {
        "dream_total": totals["total"], "dream_age": ms.get("dream"), "dream_gap": dream.get("gap", 0.0),
        "free_age": ms.get("free"), "home_age": ms.get("house"),
        "home_price": house["price"] if house else tp["house_price"], "home_own_pct": own,
        "m1_age": ms.get("m1"), "nw40": net_worth_at(tl, 40), "nw50": net_worth_at(tl, 50),
        "end_age": tl.get("end_age"),
    }


def verdict(tl: dict[str, Any], top: Optional[dict[str, Any]]) -> str:
    """One sentence from the numbers."""
    ms = tl["milestones"]
    parts = []
    if ms.get("house") is not None:
        parts.append(f"you buy the Grünwald house at <b>{ms['house']}</b>")
    free = ms.get("free")
    parts.append(f"are free at <b>{free}</b>" if free is not None else "are <b>not free by 75</b>")
    bought = [p for p in tl.get("purchases") or [] if p["age"] is not None]
    allp = tl.get("purchases") or []
    if allp and len(bought) == len(allp):
        parts.append(f"own everything on the list by {max(p['age'] for p in bought)}")
    elif allp:
        parts.append(f"{len(allp) - len(bought)} of {len(allp)} purchases never happen")
    d = ms.get("dream")
    tail = (f"the <b>full dream is reached at {d}</b>" if d is not None
            else "the <b>full dream is not reached by 75</b>")
    text = "On this plan " + ", ".join(parts) + ", and " + tail + "."
    if top:
        text += f" The biggest lever is {LEVER_NOUN.get(top.get('key', ''), top['label'].lower())}."
    return text


# --------------------------------------------------------------------------- variants
def _move(age: int, track: str, loc: str, level: int) -> Change:
    def f(d: dict[str, Any]) -> None:
        d["career"]["moves"][0] = {"on": True, "age": age, "track": track, "loc": loc, "level": level}
    return f


def _house_at(age: int) -> Change:
    def f(d: dict[str, Any]) -> None:
        for it in d["purchases"]["items"]:
            if it["key"] == HOUSE_KEY:
                it["mode"] = age
    return f


def _item_off(key: str, wr: float) -> Change:
    def f(d: dict[str, Any]) -> None:
        for it in d["purchases"]["items"]:
            if it["key"] == key and it.get("on", True):
                it["on"] = False
                if d.get("dream_portfolio") is not None and wr:
                    d["dream_portfolio"] -= it["running"] / wr
                d["dream"] -= it["equity"] + it.get("loan", 0) + (it["running"] / wr if wr else 0)
    return f


def _item_at(key: str, age: int) -> Change:
    def f(d: dict[str, Any]) -> None:
        for it in d["purchases"]["items"]:
            if it["key"] == key:
                it["mode"] = age
    return f


def _partner(**kw: Any) -> Change:
    def f(d: dict[str, Any]) -> None:
        d["partner"] = {**d["partner"], **kw}
    return f


def _set(**kw: Any) -> Change:
    return lambda d: d.update(**kw)


def _wr(tp: dict[str, Any]) -> float:
    return tp["wr"] / 100 * (1 - tp["wtax"] / 100)


class Runner:
    """Runs one-change variants once and remembers the goal ages."""

    def __init__(self, tp: dict[str, Any], excel: Excel, base: dict[str, Any]):
        self.tp, self.excel, self.base = tp, excel, base
        self._cache: dict[str, dict[str, Any]] = {}

    def ages(self, key: str, change: Change) -> dict[str, Optional[int]]:
        if key not in self._cache:
            res = run(self.tp, self.excel, change)
            self._cache[key] = {g: goal_age(res, g) for g in LEVELS} | {"end_age": res.get("end_age")}
        return self._cache[key]

    def base_ages(self) -> dict[str, Optional[int]]:
        return {g: goal_age(self.base, g) for g in LEVELS}


def _house_age(tl: dict[str, Any]) -> Optional[int]:
    return tl["milestones"].get("house")


# --------------------------------------------------------------------------- tornado
def tornado_drivers(tp: dict[str, Any], tl: dict[str, Any]) -> list[tuple[str, str, Change, str, Change, str]]:
    """(key, label, earlier change, its label, later change, its label) per driver."""
    pp = tp.get("partner") or {}
    out = [
        ("spending", "Spending −/+ €500 a month", _set(cut=tp["cut"] + 500), "spend €500 a month less",
         _set(cut=tp["cut"] - 500), "spend €500 a month more"),
        ("creep", "Creep −10 / +10 points", _set(creep=max(0, tp["creep"] - 10)), "creep 10 points lower",
         _set(creep=tp["creep"] + 10), "creep 10 points higher"),
        ("return", "Return +1 / −1 point", _set(ret=tp["ret"] + 1), "return 1 point higher",
         _set(ret=tp["ret"] - 1), "return 1 point lower"),
        ("career", "Zurich at 29 / stall at Director", _move(29, "ib", "ch", 3), "move to Zurich at 29",
         lambda d: d["career"].update(ceiling="dir"), "stall at Director"),
    ]
    if pp.get("on"):
        out.append(("partner", "Partner full time / off", _partner(pt_until=0), "partner full time after the kids",
                    _partner(on=False), "partner income off"))
    h = _house_age(tl)
    if h is not None:
        out.append(("house", f"House at {h + 5} / at {max(26, h - 5)}", _house_at(h + 5), f"house at {h + 5}",
                    _house_at(max(26, h - 5)), f"house at {max(26, h - 5)}"))
    return out


def tornado(runner: Runner, tl: dict[str, Any], level: str) -> list[dict[str, Any]]:
    """Each driver tested in both directions, in years for ``level``, largest first."""
    cur = runner.base_ages()[level]
    rows = []
    for key, label, down, down_l, up, up_l in tornado_drivers(runner.tp, tl):
        a = years_delta(runner.ages(f"tor:{key}:a", down)[level], cur)
        b = years_delta(runner.ages(f"tor:{key}:b", up)[level], cur)
        rows.append({"key": key, "label": label, "a": {**a, "label": down_l}, "b": {**b, "label": up_l},
                     "size": max(abs(a["bar"]), abs(b["bar"]))})
    return sorted(rows, key=lambda r: -r["size"])


# --------------------------------------------------------------------------- purchases
def purchase_costs(runner: Runner, tl: dict[str, Any]) -> list[dict[str, Any]]:
    """Per bought-or-planned item: years it costs "free" and "full dream", and the effect
    of buying it 5 years later."""
    cur = runner.base_ages()
    wr = _wr(runner.tp)
    out = []
    for it in tl.get("purchases") or []:
        k = it["key"]
        off = runner.ages(f"off:{k}", _item_off(k, wr))
        row = {"key": k, "cost_free": _cost_text(cur["free"], off["free"]),
               "cost_dream": _cost_text(cur["dream"], off["dream"]), "move": None}
        if it["age"] is not None and it["age"] + 5 <= END_AGE:
            later = runner.ages(f"later:{k}", _item_at(k, it["age"] + 5))
            row["move"] = {"age": it["age"] + 5, "free": later["free"], "dream": later["dream"],
                           "cost_free": _cost_text(later["free"], off["free"]),
                           "d_free": years_delta(later["free"], cur["free"])}
        out.append(row)
    return out


# --------------------------------------------------------------------------- inputs
CARDS = ("income", "spending", "partner", "dream", "business", "market")

# key, card, label, default confidence, [(variant label, change factory)]
InputSpec = tuple[str, str, str, str, list[tuple[str, Callable[[dict[str, Any], dict[str, Any]], Change]]]]

INPUTS: list[InputSpec] = [
    ("career_ceiling", "income", "How far you get in banking (MD vs Director)", "guess",
     [("stall at Director", lambda tp, tl: lambda d: d["career"].update(ceiling="dir"))]),
    ("career_move", "income", "Moving abroad", "your choice",
     [("Zurich at 29", lambda tp, tl: _move(29, "ib", "ch", 3))]),
    ("spending_today", "spending", "Spending today", "known",
     [("+€500 a month", lambda tp, tl: _set(cut=tp["cut"] - 500)),
      ("−€500 a month", lambda tp, tl: _set(cut=tp["cut"] + 500))]),
    ("creep", "spending", "Share of each raise into lifestyle", "your choice",
     [("creep −10 points", lambda tp, tl: _set(creep=max(0, tp["creep"] - 10))),
      ("creep +10 points", lambda tp, tl: _set(creep=tp["creep"] + 10))]),
    ("partner_salary", "partner", "Partner's salary path", "estimate",
     [("her pay −20 %", lambda tp, tl: _partner(gross=(tp["partner"].get("gross") or 0) * 0.8)),
      ("her pay +20 %", lambda tp, tl: _partner(gross=(tp["partner"].get("gross") or 0) * 1.2))]),
    ("children", "partner", "When children come and what they cost", "guess",
     [("children 2 years later", lambda tp, tl: _partner(kids=[k + 2 if k is not None else None
                                                              for k in tp["partner"].get("kids") or []])),
      ("+€500 a month per child", lambda tp, tl: _partner(kid_cost=(tp["partner"].get("kid_cost") or 0) + 500))]),
    ("partner_cost", "partner", "Her living cost", "guess",
     [("+€500 a month", lambda tp, tl: _partner(cost=(tp["partner"].get("cost") or 0) + 500))]),
    ("partner_work", "partner", "Partner working", "estimate",
     [("partner off", lambda tp, tl: _partner(on=False)),
      ("full time after the kids", lambda tp, tl: _partner(pt_until=0))]),
    ("house_age", "dream", "When the house is bought", "your choice",
     [("house 5 years later", lambda tp, tl: _house_at((_house_age(tl) or 40) + 5))]),
    ("house_price", "dream", "House price", "your choice",
     [("house €1m cheaper", lambda tp, tl: _house_price(tp, -1_000_000))]),
    ("side_profit", "business", "Side business profit", "guess",
     [("+€20k profit", lambda tp, tl: lambda d: d["side"].update(on=True, profit=d["side"]["profit"] + 20000)),
      ("no side business", lambda tp, tl: lambda d: d["side"].update(on=False))]),
    ("company", "business", "Buying a company", "your choice",
     [("buy at 39, strong exit €10m", lambda tp, tl: lambda d: d["buy"].update(on=True, age=39,
                                                                                payout=10_000_000))]),
    ("return", "market", "Return after inflation", "estimate",
     [("return −1 point", lambda tp, tl: _set(ret=tp["ret"] - 1)),
      ("return +1 point", lambda tp, tl: _set(ret=tp["ret"] + 1))]),
    ("stop_rule", "market", "Stop working rule", "your choice",
     [("stop at a fixed 55", lambda tp, tl: lambda d: d.update(end_age=55, stop={**(d.get("stop") or {}),
                                                                                  "rule": "fixed"}))]),
]


def _house_price(tp: dict[str, Any], delta: float) -> Change:
    """House price changed by ``delta`` (equity, loan, upkeep and the dream total follow)."""
    def f(d: dict[str, Any]) -> None:
        wr = _wr(d)
        d["house_price"] = max(0.0, d["house_price"] + delta)
        for it in d["purchases"]["items"]:
            if it["key"] == HOUSE_KEY and it.get("price"):
                ratio = max(0.0, it["price"] + delta) / it["price"]
                old_total, old_run = it["equity"] + it.get("loan", 0), it["running"]
                for k in ("price", "value", "equity", "loan", "running"):
                    it[k] = it.get(k, 0) * ratio
                d_pf = (it["running"] - old_run) / wr if wr else 0.0
                d["dream"] += it["equity"] + it["loan"] - old_total + d_pf
                if d.get("dream_portfolio") is not None:
                    d["dream_portfolio"] += d_pf
    return f


def input_sensitivity(runner: Runner, tl: dict[str, Any], level: str,
                      confidence: dict[str, str]) -> list[dict[str, Any]]:
    """Each input's variants with their effect on ``level`` (and the full dream)."""
    cur = runner.base_ages()
    out = []
    for key, card, label, conf, variants in INPUTS:
        if key.startswith("partner") or key == "children":
            if not (runner.tp.get("partner") or {}).get("on"):
                continue
        effects = []
        for v_label, factory in variants:
            a = runner.ages(f"in:{key}:{v_label}", factory(runner.tp, tl))
            lv = years_delta(a[level], cur[level])
            dr = years_delta(a["dream"], cur["dream"])
            use_dream = lv["bar"] == 0 and dr["bar"] != 0
            eff = dr if use_dream else lv
            effects.append({"label": v_label, "level": "dream" if use_dream else level, **eff})
        size = max((abs(e["bar"]) for e in effects), default=0)
        out.append({"key": key, "card": card, "label": label, "confidence": confidence.get(key, conf),
                    "default_confidence": conf, "effects": effects, "size": size})
    return out


def worth_finding_out(sens: list[dict[str, Any]], limit: int = 6) -> list[dict[str, Any]]:
    """Inputs tagged "guess", biggest sensitivity first."""
    rows = [s for s in sens if s["confidence"] == "guess"]
    return sorted(rows, key=lambda s: -s["size"])[:limit]


def card_lines(sens: list[dict[str, Any]], level: str) -> dict[str, list[dict[str, Any]]]:
    """Two strongest effects per input card for the sensitivity line."""
    out: dict[str, list[dict[str, Any]]] = {c: [] for c in CARDS}
    for s in sens:
        for e in s["effects"]:
            out[s["card"]].append({"input": s["key"], **e})
    for c in out:
        out[c] = sorted(out[c], key=lambda e: -abs(e["bar"]))[:2]
    return out


# --------------------------------------------------------------------------- career odds
def md_chance() -> float:
    """Chance to reach MD on the banking path (product of the M4 stage odds up to MD)."""
    odds = 1.0
    for s in PATHS["ib"]["stages"]:
        odds *= s[6]
        if s[0] == "MD":
            break
    return odds
