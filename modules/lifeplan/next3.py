"""Lebensplan v3 "Next 3 years": 3-5 goals per year (2027-2029) generated from the
model, editable, with done ticks.

Goals come from the targets path (``targets.compute_targets``) and the timeline.
The stored state in ``lifeplan_v2.json`` (``next3``) holds per goal id
``{text?, done?, hidden?}`` and ``custom`` goals ``[{id, year, text, done}]``.
Ticks are automatic where the ledger can tell (net worth by December, cash
buffer full), else manual. The old decision points are shown below the three
years as "later checkpoints". Pure functions, no I/O.
"""
from __future__ import annotations

from typing import Any, Optional

from modules.lifeplan.nearterm import MONTHS, START_YEAR
from modules.lifeplan.timeline import BIRTH_YEAR

YEARS = (START_YEAR, START_YEAR + 1, START_YEAR + 2)


def _eur(v: float) -> str:
    return f"€{v / 1e3:,.0f}k" if abs(v) >= 1e4 else f"€{v:,.0f}"


def _goal(gid: str, text: str, auto: Optional[str] = None, value: Optional[float] = None) -> dict[str, Any]:
    return {"id": gid, "text": text, "auto": auto, "value": value}


def generate(targets: dict[str, Any], tl: dict[str, Any], tp: dict[str, Any], buffer_full: Optional[str],
             money: dict[str, Any]) -> dict[int, list[dict[str, Any]]]:
    """Model goals per year."""
    rows = {r["year"]: r for r in tl["rows"]}
    monthly = targets.get("monthly") or []
    out: dict[int, list[dict[str, Any]]] = {y: [] for y in YEARS}
    side = tp.get("side") or {}
    pp = tp.get("partner") or {}
    ladder = targets.get("ladder") or {}
    for y in YEARS:
        r = rows.get(y)
        if not r:
            continue
        ms = [m for m in monthly if m["month"].startswith(str(y))]
        g = out[y]
        if y == START_YEAR:
            buf = float(money.get("buffer") or 0)
            when = f" by {buffer_full.split()[0]}" if buffer_full else ""
            g.append(_goal(f"{y}-buffer", f"Buffer {_eur(buf)} full{when}", "buffer", buf))
            etf = [m["etf"] for m in ms if not m["bonus_month"] and m["etf"] > 0]
            if etf:
                g.append(_goal(f"{y}-etf", f"{_eur(sum(etf) / len(etf))} a month into the ETF"))
            bonus = sum(m["bonus"] for m in ms)
            if bonus:
                g.append(_goal(f"{y}-bonus", f"July bonus saved (~{_eur(bonus)} net)"))
        else:
            if ms:
                g.append(_goal(f"{y}-save", f"Save {_eur(sum(m['saving'] for m in ms) / 12)} a month on average"))
            g.append(_goal(f"{y}-creep", f"Lifestyle growth under {tp['creep']:g} % of the raise"))
        prev = rows.get(y - 1)
        if prev and r["title"] and prev["title"] and r["title"] != prev["title"]:
            g.append(_goal(f"{y}-career", f"Career step: {r['title']}"))
        if side.get("on") and side.get("age") == y - BIRTH_YEAR:
            g.append(_goal(f"{y}-side", "Side business: first test run"))
        if pp.get("on") and pp.get("together") == y - BIRTH_YEAR:
            g.append(_goal(f"{y}-partner", "Partner: shared budget starts"))
        if ladder.get("safety") == y - BIRTH_YEAR:
            g.append(_goal(f"{y}-safety", f"Safety level reached ({_eur(float(tp.get('safety') or 0))})", "safety",
                           float(tp.get("safety") or 0)))
        dec = next((m["net_worth"] for m in ms if m["month"].endswith("-12")), r["net_worth"])
        g.append(_goal(f"{y}-nw", f"Net worth by Dec: <b>{_eur(dec)}</b>", "net_worth", dec))
    return out


def auto_done(goal: dict[str, Any], year: int, live: Optional[dict[str, Any]], today_month: str) -> Optional[bool]:
    """Tick from the ledger where possible (None = manual)."""
    if not live or not goal.get("auto"):
        return None
    if goal["auto"] == "buffer" and live.get("cash") is not None:
        return live["cash"] >= (goal["value"] or 0)
    if goal["auto"] == "safety" and live.get("cash") is not None:
        return (live.get("cash") or 0) + (live.get("portfolio") or 0) >= (goal["value"] or 0)
    if goal["auto"] == "net_worth" and live.get("net_worth") is not None:
        if today_month[:4] < str(year):
            return None
        return live["net_worth"] >= (goal["value"] or 0)
    return None


def build(targets: dict[str, Any], tl: dict[str, Any], tp: dict[str, Any], buffer_full: Optional[str],
          money: dict[str, Any], state: Optional[dict[str, Any]], decisions: list[dict[str, Any]],
          live: Optional[dict[str, Any]], today_month: str) -> dict[str, Any]:
    """Years with goals (model + custom, edits and ticks applied) and later checkpoints."""
    state = state or {}
    gen = generate(targets, tl, tp, buffer_full, money)
    years = []
    for y in YEARS:
        goals = []
        for g in gen[y] + [{**c, "auto": None, "value": None, "custom": True}
                           for c in state.get("custom") or [] if int(c.get("year", 0)) == y]:
            st = state.get(g["id"]) or {}
            if st.get("hidden"):
                continue
            auto = auto_done(g, y, live, today_month)
            done = bool(st["done"]) if "done" in st else bool(g.get("done")) or bool(auto)
            goals.append({**g, "text": st.get("text") or g["text"], "done": done,
                          "auto_done": auto, "edited": "text" in st})
        years.append({"year": y, "age": y - BIRTH_YEAR, "goals": goals})
    later = [d for d in decisions if not any(str(y) in str(d.get("when", "")) for y in YEARS[:1])]
    return {"years": years, "later": later, "months": list(MONTHS)}
