"""Statistics over ``time_log.json`` sessions (read-only).

Sessions are split by local (Europe/Berlin) day and hour for every statistic;
the stored session stays one entry. A session with pauses has fewer
``minutes`` than its start–end span: its minutes are spread proportionally
over that span. ``Forward %`` = forward minutes ÷ all minutes.
"""
from __future__ import annotations

import calendar
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any, Iterable

from modules.time import store
from modules.time.store import TZ, parse_dt

RANGES = ("week", "month", "year", "all")


def _slices(session: dict[str, Any]) -> list[tuple[datetime, float]]:
    """(local hour start, minutes) pieces of one session, split at every full hour.

    Hour-level pieces give the day split (midnight) and the weekday × hour heatmap.
    """
    try:
        st, en = parse_dt(session["start"]), parse_dt(session["end"])
    except (KeyError, store.TimeError):
        return []
    span = (en - st).total_seconds() / 60
    if span <= 0:
        return []
    minutes = float(session.get("minutes") if session.get("minutes") is not None else span)
    factor = min(1.0, minutes / span)
    out: list[tuple[datetime, float]] = []
    cur = st
    while cur < en:
        hour_start = cur.replace(minute=0, second=0)
        nxt = min(en, hour_start + timedelta(hours=1))
        out.append((hour_start, (nxt - cur).total_seconds() / 60 * factor))
        cur = nxt
    return out


def _pieces(sessions: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Every hour slice with its session's project and mode."""
    out = []
    for s in sessions:
        for hour, minutes in _slices(s):
            out.append({"dt": hour, "day": hour.date(), "minutes": minutes, "project": s.get("project"), "mode": s.get("mode") or "forward"})
    return out


def week_start(d: date) -> date:
    return d - timedelta(days=d.weekday())  # Monday


def bounds(rng: str, ref: date) -> tuple[date | None, date | None]:
    """Inclusive [from, to] dates of the range around ``ref`` (None, None for all)."""
    if rng == "week":
        lo = week_start(ref)
        return lo, lo + timedelta(days=6)
    if rng == "month":
        return ref.replace(day=1), ref.replace(day=calendar.monthrange(ref.year, ref.month)[1])
    if rng == "year":
        return date(ref.year, 1, 1), date(ref.year, 12, 31)
    if rng == "all":
        return None, None
    raise store.TimeError(f"invalid range: {rng!r} ({', '.join(RANGES)})")


def _in(pieces: list[dict[str, Any]], lo: date | None, hi: date | None) -> list[dict[str, Any]]:
    return [p for p in pieces if (lo is None or p["day"] >= lo) and (hi is None or p["day"] <= hi)]


def _h(minutes: float) -> float:
    return round(minutes / 60, 2)


def _block(pieces: list[dict[str, Any]]) -> dict[str, Any]:
    """Totals for a set of pieces: hours, forward %, per project, top project."""
    total = sum(p["minutes"] for p in pieces)
    fwd = sum(p["minutes"] for p in pieces if p["mode"] == "forward")
    per: dict[str, float] = defaultdict(float)
    for p in pieces:
        per[p["project"]] += p["minutes"]
    top = max(per.items(), key=lambda kv: kv[1]) if per else None
    return {
        "hours": _h(total),
        "forward_pct": round(fwd / total * 100, 1) if total else None,
        "top_project": {"project": top[0], "hours": _h(top[1])} if top else None,
    }


def summary(rng: str = "week", ref: date | None = None, doc: dict[str, Any] | None = None) -> dict[str, Any]:
    """Everything the /time page needs for one range (plus 12-week series and targets)."""
    d = doc or store.load()
    today = ref or store.now().date()
    lo, hi = bounds(rng, today)
    pieces = _pieces(d.get("sessions") or [])
    sel = _in(pieces, lo, hi)
    meta = store.project_meta(d)

    total = sum(p["minutes"] for p in sel)
    by_project: dict[str, dict[str, float]] = defaultdict(lambda: {"forward": 0.0, "admin": 0.0})
    for p in sel:
        by_project[p["project"]][p["mode"] if p["mode"] in ("forward", "admin") else "forward"] += p["minutes"]
    per_project = sorted(
        (
            {"project": k, "hours": _h(v["forward"] + v["admin"]), "forward_h": _h(v["forward"]), "admin_h": _h(v["admin"])}
            for k, v in by_project.items()
        ),
        key=lambda x: -x["hours"],
    )
    fwd = sum(p["minutes"] for p in sel if p["mode"] == "forward")
    active_days = len({p["day"] for p in sel if p["minutes"] > 0})
    block = _block(sel)

    # Target vs. actual for the week that contains `ref`.
    wk_lo = week_start(today)
    wk = _in(pieces, wk_lo, wk_lo + timedelta(days=6))
    wk_per: dict[str, float] = defaultdict(float)
    for p in wk:
        wk_per[p["project"]] += p["minutes"]
    days_left = max(0, (wk_lo + timedelta(days=6) - store.now().date()).days + 1) if wk_lo <= store.now().date() <= wk_lo + timedelta(days=6) else (7 if wk_lo > store.now().date() else 0)
    targets = []
    for name, m in meta.items():
        target = float(m.get("weekly_target_h") or 0)
        actual = _h(wk_per.get(name, 0))
        if target <= 0 and actual <= 0:
            continue
        targets.append({
            "project": name,
            "target_h": target,
            "actual_h": actual,
            "pct": round(actual / target * 100, 1) if target else None,
            "reached": bool(target) and actual >= target,
        })

    # Series: last 12 weeks ending with the week of `ref`.
    weeks = [wk_lo - timedelta(weeks=i) for i in range(11, -1, -1)]
    weekly, forward_weekly = [], []
    for ws in weeks:
        ps = _in(pieces, ws, ws + timedelta(days=6))
        row: dict[str, Any] = {"week_start": ws.isoformat()}
        per: dict[str, float] = defaultdict(float)
        for p in ps:
            per[p["project"]] += p["minutes"]
        row["projects"] = {k: _h(v) for k, v in per.items()}
        row["total"] = _h(sum(per.values()))
        weekly.append(row)
        tot = sum(p["minutes"] for p in ps)
        f = sum(p["minutes"] for p in ps if p["mode"] == "forward")
        forward_weekly.append({"week_start": ws.isoformat(), "forward_pct": round(f / tot * 100, 1) if tot else None, "hours": _h(tot)})

    # Heatmap: weekday (0 = Monday) × hour, hours in the selected range.
    heat = [[0.0] * 24 for _ in range(7)]
    for p in sel:
        heat[p["dt"].weekday()][p["dt"].hour] += p["minutes"]

    return {
        "range": rng,
        "ref": today.isoformat(),
        "from": lo.isoformat() if lo else None,
        "to": hi.isoformat() if hi else None,
        "total_h": _h(total),
        "per_project": per_project,
        "per_mode": {"forward": _h(fwd), "admin": _h(total - fwd)},
        "forward_pct": round(fwd / total * 100, 1) if total else None,
        "avg_h_per_active_day": round(total / 60 / active_days, 2) if active_days else 0,
        "active_days": active_days,
        "top_project": block["top_project"],
        "targets": {"week_start": wk_lo.isoformat(), "days_left": days_left, "items": targets},
        "series": {
            "weekly_by_project": weekly,
            "forward_pct_weekly": forward_weekly,
            "heatmap": [[round(m / 60, 2) for m in row] for row in heat],
        },
        "project_meta": meta,
    }


def kpis(ref: date | None = None, doc: dict[str, Any] | None = None) -> dict[str, Any]:
    """Week and month blocks (hours, Forward %, top project) plus previous week / month."""
    d = doc or store.load()
    today = ref or store.now().date()
    pieces = _pieces(d.get("sessions") or [])
    w_lo, w_hi = bounds("week", today)
    m_lo, m_hi = bounds("month", today)
    pw_lo = w_lo - timedelta(days=7)
    pm_hi = m_lo - timedelta(days=1)
    pm_lo = pm_hi.replace(day=1)
    return {
        "ref": today.isoformat(),
        "today_h": _h(sum(p["minutes"] for p in pieces if p["day"] == today)),
        "week": {"from": w_lo.isoformat(), "to": w_hi.isoformat(), **_block(_in(pieces, w_lo, w_hi))},
        "prev_week": {"from": pw_lo.isoformat(), "to": (w_lo - timedelta(days=1)).isoformat(), **_block(_in(pieces, pw_lo, w_lo - timedelta(days=1)))},
        "month": {"from": m_lo.isoformat(), "to": m_hi.isoformat(), **_block(_in(pieces, m_lo, m_hi))},
        "prev_month": {"from": pm_lo.isoformat(), "to": pm_hi.isoformat(), **_block(_in(pieces, pm_lo, pm_hi))},
    }


def hours_by_project(ref: date | None = None, doc: dict[str, Any] | None = None) -> dict[str, dict[str, float]]:
    """``{folder: {week_h, month_h}}`` for the projects API."""
    d = doc or store.load()
    today = ref or store.now().date()
    pieces = _pieces(d.get("sessions") or [])
    out: dict[str, dict[str, float]] = defaultdict(lambda: {"week_h": 0.0, "month_h": 0.0})
    w_lo, w_hi = bounds("week", today)
    m_lo, m_hi = bounds("month", today)
    for p in pieces:
        if w_lo <= p["day"] <= w_hi:
            out[p["project"]]["week_h"] += p["minutes"]
        if m_lo <= p["day"] <= m_hi:
            out[p["project"]]["month_h"] += p["minutes"]
    return {k: {"week_h": _h(v["week_h"]), "month_h": _h(v["month_h"])} for k, v in out.items()}
