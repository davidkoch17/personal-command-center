"""Levers / trade-offs for Lebensplan v2 (M6 section 3).

Runs the timeline once per one-change variation and reports the change in
free age, net worth at 40 and 50, and dream age. Pure functions, no I/O.
"""
from __future__ import annotations

import copy
from typing import Any, Callable, Optional

from modules.lifeplan.partner import PARTNER_DEFAULTS
from modules.lifeplan.timeline import net_worth_at, simulate, with_defaults

Mutator = Callable[[dict[str, Any]], None]

LEVER_DEFAULTS = {"spend_less": 500, "creep_down": 10, "creep_up": 15}


def _move(age: int, track: str, loc: str, level: int) -> Mutator:
    def f(d: dict[str, Any]) -> None:
        d["career"]["moves"][0] = {"on": True, "age": age, "track": track, "loc": loc, "level": level}
    return f


def _partner_on(d: dict[str, Any]) -> None:
    """Partner income with the default dials (keeps the current dials if already on)."""
    if not d["partner"].get("on"):
        d["partner"] = {**PARTNER_DEFAULTS, "on": True}


def lever_list(cfg: dict[str, Any] | None = None) -> list[tuple[str, str, Mutator]]:
    """(key, label, mutator) for every variation."""
    c = {**LEVER_DEFAULTS, **(cfg or {})}
    x, down, up = c["spend_less"], c["creep_down"], c["creep_up"]
    return [
        ("spend_less", f"Spend EUR {x:,.0f} a month less from now".replace(",", "."),
         lambda d: d.update(cut=d["cut"] + x)),
        ("creep_down", f"Lifestyle creep {down:g} points lower", lambda d: d.update(creep=max(0, d["creep"] - down))),
        ("creep_up", f"Lifestyle creep {up:g} points higher", lambda d: d.update(creep=d["creep"] + up)),
        ("london", "Move to London, same track, at 29 (as Associate)", _move(29, "ib", "uk", 3)),
        ("zurich", "Move to Zurich, same track, at 29", _move(29, "ib", "ch", 3)),
        ("dubai", "Move to Dubai, same track, at 29", _move(29, "ib", "ae", 3)),
        ("pe_de", "Private equity in Germany from 28", _move(28, "pe", "de", 0)),
        ("pe_uk", "Private equity in London from 28", _move(28, "pe", "uk", 0)),
        ("stall_dir", "Banking stalls at Director", lambda d: d["career"].update(ceiling="dir")),
        ("side_more", "Side business makes EUR 20.000 more a year",
         lambda d: d["side"].update(on=True, profit=d["side"]["profit"] + 20000)),
        ("side_off", "No side business", lambda d: d["side"].update(on=False)),
        ("buy_solid", "Buy a company at 39 (solid exit EUR 3m)",
         lambda d: d["buy"].update(on=True, age=39, payout=3_000_000)),
        ("buy_strong", "Buy a company at 39 (strong exit EUR 10m)",
         lambda d: d["buy"].update(on=True, age=39, payout=10_000_000)),
        ("car", "Buy the car now", lambda d: d["car"].update(on=True)),
        ("partner_on", "Partner income on (defaults)", _partner_on),
        ("partner_full_time", "Partner works full time after the kids",
         lambda d: d["partner"].update(on=True, pt_until=0)),
    ]


def _metrics(res: dict[str, Any]) -> dict[str, Optional[float]]:
    ms = res["milestones"]
    return {"free_age": ms.get("free_today"), "nw40": net_worth_at(res, 40),
            "nw50": net_worth_at(res, 50), "dream_age": ms.get("dream")}


def _delta(a: Optional[float], b: Optional[float]) -> Optional[float]:
    return None if a is None or b is None else a - b


def run_levers(p: dict[str, Any], excel: Optional[list[tuple[float, float]]] = None,
               cfg: dict[str, Any] | None = None, base: dict[str, Any] | None = None) -> dict[str, Any]:
    """Current plan + one row per variation (with deltas vs. the plan)."""
    p = with_defaults(p)
    cur = _metrics(base if base is not None else simulate(p, excel))
    rows = []
    for key, label, fn in lever_list(cfg):
        d = copy.deepcopy(p)
        fn(d)
        m = _metrics(simulate(d, excel))
        rows.append({"key": key, "label": label, **m,
                     "d_free": _delta(m["free_age"], cur["free_age"]),
                     "d_nw40": _delta(m["nw40"], cur["nw40"]),
                     "d_nw50": _delta(m["nw50"], cur["nw50"]),
                     "d_dream": _delta(m["dream_age"], cur["dream_age"])})
    return {"current": cur, "rows": rows}
