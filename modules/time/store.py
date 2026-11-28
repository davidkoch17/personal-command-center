"""Read/write layer for ``time_log.json`` — the single source of truth for time tracking.

The file sits next to ``todos.json`` and is also read (and possibly appended to)
by chat-Claude, so every write follows the same protocol as the to-do store:

1. Re-read the file from disk right before the change.
2. Change only the entries being touched; unknown fields stay as they are.
3. Copy the current file to ``time_log.json.bak``.
4. Stamp ``updated`` and write atomically (temp file + ``os.replace``). If the
   file changed on disk meanwhile, re-read and re-apply instead of overwriting.

Shape (version 1)::

    {"version": 1, "updated": "YYYY-MM-DD", "active": null | {...},
     "settings": {"idle_prompt_minutes": 180, "week_starts": "monday",
                  "goals": {"weekly_total_h": null | h, "monthly_total_h": null | h,
                            "forward_pct_target": 70},
                  "project_meta": {"<folder>": {"default_mode", "weekly_target_h",
                                                "monthly_target_h": null | h, "color"}}},
     "sessions": [{"id", "project", "mode", "start", "end", "minutes", "note", "source"}]}

``mode`` is ``forward`` (moves me forward: learning, skill-building, real
project work) or ``admin`` (paperwork, organising, dashboard/system work).
Times are ISO 8601 with the Europe/Berlin offset. ``project`` is a project
folder name (same rule as ``todos.json``).
"""
from __future__ import annotations

import json
import os
import shutil
import tempfile
import threading
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable
from zoneinfo import ZoneInfo

from core.config import TIME_LOG_FILE, get_logger
from modules.todos import store as todo_store

logger = get_logger(__name__)

TZ = ZoneInfo("Europe/Berlin")
MODES = ("forward", "admin")
SCHEMA_VERSION = 1
_MAX_WRITE_ATTEMPTS = 3
_LOCK = threading.Lock()

# Calm, distinct project colours (auto-assigned in folder order); Personal Admin is grey.
PALETTE = ["#2F6F73", "#B07E62", "#4A6FA5", "#7A5C8E", "#5E8C4A", "#A6863C", "#8C4A5E", "#3E7C9E", "#6B6B9E", "#9E6B3E"]
ADMIN_GREY = "#9A968E"

DEFAULT_META: dict[str, dict[str, Any]] = {
    "9 - K&E Mobility": {"default_mode": "forward", "weekly_target_h": 5},
    "4 - Career": {"default_mode": "forward", "weekly_target_h": 3},
    "2 - Equity Research": {"default_mode": "forward", "weekly_target_h": 3},
    "1 - Portfolio Management": {"default_mode": "forward", "weekly_target_h": 1},
    "7 - Learning": {"default_mode": "forward", "weekly_target_h": 2},
    "8 - Ideas": {"default_mode": "forward", "weekly_target_h": 0},
    "6 - Immos": {"default_mode": "forward", "weekly_target_h": 0},
    "3 - Project Ulli Acebuche": {"default_mode": "forward", "weekly_target_h": 0},
    "5 - Personal Admin": {"default_mode": "admin", "weekly_target_h": 0},
}


MONTH_FACTOR = 4.3  # auto monthly goal = weekly goal × 4.3
DEFAULT_FORWARD_PCT = 70.0
DEFAULT_GOALS: dict[str, Any] = {"weekly_total_h": None, "monthly_total_h": None, "forward_pct_target": 70}


class TimeError(ValueError):
    """Invalid time-tracking operation (bad project/mode/times, nothing running ...)."""


# --- clock (patched in tests) ---------------------------------------------------
def now() -> datetime:
    """Current time in Europe/Berlin, whole seconds."""
    return datetime.now(TZ).replace(microsecond=0)


def iso(dt: datetime) -> str:
    return dt.astimezone(TZ).replace(microsecond=0).isoformat()


def parse_dt(value: Any) -> datetime:
    """ISO text → aware datetime (naive values are taken as Europe/Berlin)."""
    if isinstance(value, datetime):
        dt = value
    else:
        try:
            dt = datetime.fromisoformat(str(value).strip())
        except ValueError as exc:
            raise TimeError(f"invalid time: {value!r} (expected ISO 8601, e.g. 2026-11-28T21:40)") from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=TZ)
    return dt.astimezone(TZ).replace(microsecond=0)


# --- file I/O ---------------------------------------------------------------------
def _path() -> Path:
    return Path(TIME_LOG_FILE)


def _empty_doc() -> dict[str, Any]:
    return {
        "version": SCHEMA_VERSION,
        "updated": date.today().isoformat(),
        "active": None,
        "settings": {
            "idle_prompt_minutes": 180,
            "week_starts": "monday",
            "goals": dict(DEFAULT_GOALS),
            "project_meta": {k: {**v, "monthly_target_h": None} for k, v in DEFAULT_META.items()},
        },
        "sessions": [],
    }


def _read_raw(path: Path) -> str | None:
    if not path.exists():
        return None
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        return fh.read()


def _parse(raw: str | None) -> dict[str, Any]:
    if raw is None:
        return _empty_doc()
    doc = json.loads(raw)
    if not isinstance(doc, dict):
        raise TimeError("time_log.json does not contain a JSON object")
    doc.setdefault("active", None)
    doc.setdefault("settings", {})
    doc["settings"].setdefault("project_meta", {})
    doc.setdefault("sessions", [])
    return doc


def load() -> dict[str, Any]:
    """The document from disk (the default document if the file does not exist yet)."""
    return _parse(_read_raw(_path()))


def _serialize(doc: dict[str, Any], raw: str | None) -> str:
    """JSON in the existing file's style (indent, newline, trailing newline)."""
    import re

    indent, newline, trailing = 2, "\n", "\n"
    if raw:
        newline = "\r\n" if "\r\n" in raw else "\n"
        m = re.search(r"\n( +)\S", raw)
        indent = len(m.group(1)) if m else 2
        trailing = newline if raw.endswith(("\n", "\r")) else ""
    return json.dumps(doc, ensure_ascii=False, indent=indent).replace("\n", newline) + trailing


class _Conflict(Exception):
    pass


def _write(doc: dict[str, Any], based_on: str | None) -> None:
    path = _path()
    path.parent.mkdir(parents=True, exist_ok=True)
    current = _read_raw(path)
    if current != based_on:
        raise _Conflict()
    if current is not None:
        shutil.copy2(path, path.with_name(path.name + ".bak"))
    doc["updated"] = date.today().isoformat()
    fd, tmp = tempfile.mkstemp(prefix=".time_log-", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
            fh.write(_serialize(doc, current))
        os.replace(tmp, path)
    except Exception:
        Path(tmp).unlink(missing_ok=True)
        raise


def _mutate(fn: Callable[[dict[str, Any]], Any]) -> Any:
    """Re-read, apply ``fn``, write; on a concurrent change re-read and re-apply."""
    path = _path()
    with _LOCK:
        for attempt in range(1, _MAX_WRITE_ATTEMPTS + 1):
            raw = _read_raw(path)
            doc = _parse(raw)
            result = fn(doc)
            try:
                _write(doc, raw)
                return result
            except _Conflict:
                logger.warning("time_log: file changed during write (attempt %d), re-applying", attempt)
        raise TimeError("time_log.json keeps changing on disk, try again in a moment")


# --- validation / settings --------------------------------------------------------
def _clean_project(value: Any) -> str:
    try:
        return todo_store._clean_project(value)
    except todo_store.TodoError as exc:
        raise TimeError(str(exc)) from exc


def _clean_mode(value: Any) -> str:
    mode = str(value or "").strip().lower()
    if mode not in MODES:
        raise TimeError(f"invalid mode: {value!r} (forward or admin)")
    return mode


def project_meta(doc: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Effective meta for every project folder: stored values, else defaults.

    New project folders get ``{default_mode: forward, weekly_target_h: 0}``;
    colours are auto-assigned in folder order (Personal Admin grey) unless set.
    """
    stored = (doc.get("settings") or {}).get("project_meta") or {}
    folders = todo_store.project_folders()
    names = folders + [p for p in stored if p not in folders]
    out: dict[str, dict[str, Any]] = {}
    for i, name in enumerate(names):
        base = {"default_mode": "forward", "weekly_target_h": 0, "monthly_target_h": None}
        base.update(DEFAULT_META.get(name, {}))
        base.update({k: v for k, v in (stored.get(name) or {}).items()})
        if not base.get("color"):
            base["color"] = ADMIN_GREY if name == "5 - Personal Admin" else PALETTE[i % len(PALETTE)]
        # Derived, never stored: the monthly goal in effect (auto = weekly × 4.3).
        base["monthly_auto"] = base.get("monthly_target_h") is None
        base["monthly_goal_h"] = monthly_goal(base)
        out[name] = base
    return out


def monthly_goal(meta: dict[str, Any]) -> float:
    """Effective monthly goal of one project: the fixed value, else weekly × 4.3 (auto)."""
    fixed = meta.get("monthly_target_h")
    if fixed is not None:
        return float(fixed)
    return round(float(meta.get("weekly_target_h") or 0) * MONTH_FACTOR + 1e-9, 1)


def goals(doc: dict[str, Any], meta: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    """Overall goals: stored values plus effective ones (auto = sum of the projects)."""
    stored = (doc.get("settings") or {}).get("goals") or {}
    meta = meta if meta is not None else project_meta(doc)
    weekly_sum = round(sum(float(m.get("weekly_target_h") or 0) for m in meta.values()), 1)
    monthly_sum = round(sum(monthly_goal(m) for m in meta.values()), 1)
    weekly = stored.get("weekly_total_h")
    monthly = stored.get("monthly_total_h")
    fwd = stored.get("forward_pct_target")
    return {
        "weekly_total_h": weekly,
        "monthly_total_h": monthly,
        "forward_pct_target": float(fwd) if fwd is not None else DEFAULT_FORWARD_PCT,
        "weekly_total_effective_h": float(weekly) if weekly is not None else weekly_sum,
        "monthly_total_effective_h": float(monthly) if monthly is not None else monthly_sum,
        "weekly_auto": weekly is None,
        "monthly_auto": monthly is None,
    }


def settings(doc: dict[str, Any] | None = None) -> dict[str, Any]:
    d = doc or load()
    s = d.get("settings") or {}
    meta = project_meta(d)
    return {
        "idle_prompt_minutes": int(s.get("idle_prompt_minutes") or 180),
        "week_starts": s.get("week_starts") or "monday",
        "project_meta": meta,
        "goals": goals(d, meta),
    }


def _hours(value: Any, field: str, upper: float) -> float | int | None:
    """Validated hour value (0.5 steps are fine); ``None`` / ``"auto"`` → None (auto)."""
    if value is None or (isinstance(value, str) and value.strip().lower() in ("", "auto")):
        return None
    try:
        h = float(value)
    except (TypeError, ValueError) as exc:
        raise TimeError(f"{field} must be a number of hours") from exc
    if h < 0 or h > upper:
        raise TimeError(f"{field} must be between 0 and {upper:g}")
    h = round(h * 2) / 2  # 0.5 h steps
    return int(h) if h.is_integer() else h


def update_settings(changes: dict[str, Any]) -> dict[str, Any]:
    """Patch ``idle_prompt_minutes``, per-project meta and overall ``goals``.

    Project meta: ``default_mode``, ``weekly_target_h``, ``monthly_target_h``
    (``"auto"`` / null = weekly × 4.3), ``color``. Goals: ``weekly_total_h`` /
    ``monthly_total_h`` (``"auto"`` = sum of the projects), ``forward_pct_target``.
    """
    def op(doc: dict[str, Any]) -> dict[str, Any]:
        s = doc.setdefault("settings", {})
        if "idle_prompt_minutes" in changes and changes["idle_prompt_minutes"] is not None:
            minutes = int(changes["idle_prompt_minutes"])
            if not 5 <= minutes <= 24 * 60:
                raise TimeError("idle_prompt_minutes must be between 5 and 1440")
            s["idle_prompt_minutes"] = minutes
        g = changes.get("goals") or {}
        if g:
            stored = s.setdefault("goals", {})
            if "weekly_total_h" in g:
                stored["weekly_total_h"] = _hours(g["weekly_total_h"], "weekly_total_h", 168)
            if "monthly_total_h" in g:
                stored["monthly_total_h"] = _hours(g["monthly_total_h"], "monthly_total_h", 744)
            if "forward_pct_target" in g and g["forward_pct_target"] is not None:
                pct = float(g["forward_pct_target"])
                if not 0 <= pct <= 100:
                    raise TimeError("forward_pct_target must be between 0 and 100")
                stored["forward_pct_target"] = int(pct) if pct.is_integer() else pct
        meta = s.setdefault("project_meta", {})
        for project, patch in (changes.get("project_meta") or {}).items():
            name = _clean_project(project)
            entry = meta.setdefault(name, {"default_mode": "forward", "weekly_target_h": 0, "monthly_target_h": None})
            if "default_mode" in patch and patch["default_mode"] is not None:
                entry["default_mode"] = _clean_mode(patch["default_mode"])
            if "weekly_target_h" in patch and patch["weekly_target_h"] is not None:
                entry["weekly_target_h"] = _hours(patch["weekly_target_h"], "weekly_target_h", 80) or 0
            if "monthly_target_h" in patch:
                entry["monthly_target_h"] = _hours(patch["monthly_target_h"], "monthly_target_h", 350)
            if "color" in patch and patch["color"]:
                color = str(patch["color"]).strip()
                if not (color.startswith("#") and len(color) in (4, 7)):
                    raise TimeError(f"invalid colour: {color!r} (use #rrggbb)")
                entry["color"] = color
        return settings(doc)

    return _mutate(op)


# --- timer ------------------------------------------------------------------------
def _session_id(doc: dict[str, Any], start: datetime) -> str:
    base = f"s_{start:%Y%m%d_%H%M}"
    existing = {s.get("id") for s in doc["sessions"]}
    candidate, n = base, 2
    while candidate in existing:
        candidate, n = f"{base}_{n}", n + 1
    return candidate


def _active_elapsed(active: dict[str, Any], at: datetime) -> tuple[float, float]:
    """(working minutes, paused minutes) of the running timer up to ``at``."""
    start = parse_dt(active["start"])
    paused = float(active.get("paused_minutes") or 0)
    if active.get("paused_at"):
        paused += max(0.0, (at - parse_dt(active["paused_at"])).total_seconds() / 60)
    total = max(0.0, (at - start).total_seconds() / 60)
    return max(0.0, total - paused), paused


def active_status(doc: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """The running timer with live ``elapsed_seconds`` (None when nothing runs)."""
    d = doc or load()
    a = d.get("active")
    if not a:
        return None
    work, _ = _active_elapsed(a, now())
    return {**a, "paused": bool(a.get("paused_at")), "elapsed_seconds": int(round(work * 60))}


def _stop_active(doc: dict[str, Any], end: datetime, note: str | None) -> dict[str, Any] | None:
    """Close the running timer into a session (None if it ran < 1 minute)."""
    a = doc.get("active")
    if not a:
        return None
    start = parse_dt(a["start"])
    if end < start:
        raise TimeError("the end time is before the start of the timer")
    if a.get("paused_at") and parse_dt(a["paused_at"]) > end:
        a = {**a, "paused_at": iso(end)}
    work, _ = _active_elapsed(a, end)
    doc["active"] = None
    minutes = int(round(work))
    if minutes < 1:
        logger.info("time: discarded a session under 1 minute (%s)", a.get("project"))
        return None
    session = {
        "id": _session_id(doc, start),
        "project": a["project"],
        "mode": a.get("mode") or "forward",
        "start": iso(start),
        "end": iso(end),
        "minutes": minutes,
        "note": (note or "").strip(),
        "source": "timer",
    }
    doc["sessions"].append(session)
    return session


def start(project: str, mode: str | None = None) -> dict[str, Any]:
    """Start a timer; a running one (any project) is stopped and saved first."""
    name = _clean_project(project)

    def op(doc: dict[str, Any]) -> dict[str, Any]:
        at = now()
        stopped = _stop_active(doc, at, None)
        m = _clean_mode(mode) if mode else project_meta(doc).get(name, {}).get("default_mode", "forward")
        doc["active"] = {"project": name, "mode": m, "start": iso(at), "paused_minutes": 0, "paused_at": None}
        return {"active": active_status(doc), "stopped": stopped}

    return _mutate(op)


def pause() -> dict[str, Any]:
    def op(doc: dict[str, Any]) -> dict[str, Any]:
        a = doc.get("active")
        if not a:
            raise TimeError("no timer is running")
        if not a.get("paused_at"):
            a["paused_at"] = iso(now())
        return {"active": active_status(doc)}

    return _mutate(op)


def resume() -> dict[str, Any]:
    def op(doc: dict[str, Any]) -> dict[str, Any]:
        a = doc.get("active")
        if not a:
            raise TimeError("no timer is running")
        if a.get("paused_at"):
            paused = (now() - parse_dt(a["paused_at"])).total_seconds() / 60
            a["paused_minutes"] = round(float(a.get("paused_minutes") or 0) + max(0.0, paused), 2)
            a["paused_at"] = None
        return {"active": active_status(doc)}

    return _mutate(op)


def stop(note: str | None = None, end: Any = None) -> dict[str, Any]:
    """Stop the timer (optionally at an earlier real end time) and save the session."""
    def op(doc: dict[str, Any]) -> dict[str, Any]:
        if not doc.get("active"):
            raise TimeError("no timer is running")
        at = parse_dt(end) if end else now()
        if at > now() + timedelta(minutes=1):
            raise TimeError("the end time is in the future")
        return {"session": _stop_active(doc, at, note), "active": None}

    return _mutate(op)


# --- sessions ---------------------------------------------------------------------
def _find(doc: dict[str, Any], session_id: str) -> dict[str, Any]:
    for s in doc["sessions"]:
        if s.get("id") == session_id:
            return s
    raise KeyError(session_id)


def _span_minutes(start: datetime, end: datetime) -> int:
    if end <= start:
        raise TimeError("end must be after start")
    return int(round((end - start).total_seconds() / 60))


def list_sessions(frm: str | None = None, to: str | None = None, project: str | None = None) -> list[dict[str, Any]]:
    """Sessions (newest first), optionally overlapping [from, to] dates and one project."""
    doc = load()
    lo = date.fromisoformat(frm) if frm else None
    hi = date.fromisoformat(to) if to else None
    want = _clean_project(project) if project else None
    out = []
    for s in doc["sessions"]:
        try:
            st, en = parse_dt(s["start"]), parse_dt(s["end"])
        except (KeyError, TimeError):
            continue
        if want and s.get("project") != want:
            continue
        if lo and en.date() < lo:
            continue
        if hi and st.date() > hi:
            continue
        out.append(s)
    return sorted(out, key=lambda s: s["start"], reverse=True)


def add_session(fields: dict[str, Any]) -> dict[str, Any]:
    """Manual entry: project, start, end (+ mode, note). Minutes = end − start."""
    name = _clean_project(fields.get("project"))
    st, en = parse_dt(fields.get("start")), parse_dt(fields.get("end"))
    minutes = _span_minutes(st, en)
    if minutes < 1:
        raise TimeError("a session must be at least 1 minute")

    def op(doc: dict[str, Any]) -> dict[str, Any]:
        mode = _clean_mode(fields["mode"]) if fields.get("mode") else project_meta(doc).get(name, {}).get("default_mode", "forward")
        session = {
            "id": _session_id(doc, st),
            "project": name,
            "mode": mode,
            "start": iso(st),
            "end": iso(en),
            "minutes": minutes,
            "note": str(fields.get("note") or "").strip(),
            "source": "manual",
        }
        doc["sessions"].append(session)
        return session

    return _mutate(op)


def update_session(session_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    """Patch project / mode / start / end / note / minutes; changed times recompute minutes."""
    def op(doc: dict[str, Any]) -> dict[str, Any]:
        s = _find(doc, session_id)
        if "project" in fields and fields["project"] is not None:
            s["project"] = _clean_project(fields["project"])
        if "mode" in fields and fields["mode"] is not None:
            s["mode"] = _clean_mode(fields["mode"])
        if "note" in fields and fields["note"] is not None:
            s["note"] = str(fields["note"]).strip()
        times = {k: fields[k] for k in ("start", "end") if fields.get(k)}
        if times:
            st = parse_dt(times.get("start", s["start"]))
            en = parse_dt(times.get("end", s["end"]))
            s["start"], s["end"] = iso(st), iso(en)
            s["minutes"] = _span_minutes(st, en)
        if fields.get("minutes") is not None:
            m = int(fields["minutes"])
            span = _span_minutes(parse_dt(s["start"]), parse_dt(s["end"]))
            if not 1 <= m <= span:
                raise TimeError(f"minutes must be between 1 and the session length ({span})")
            s["minutes"] = m
        return s

    return _mutate(op)


def delete_session(session_id: str) -> None:
    def op(doc: dict[str, Any]) -> None:
        doc["sessions"].remove(_find(doc, session_id))

    _mutate(op)


def ensure_file() -> None:
    """Create ``time_log.json`` with the default settings if it does not exist."""
    path = _path()
    if path.exists():
        return
    with _LOCK:
        if path.exists():
            return
        doc = _empty_doc()
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".time_log-", suffix=".tmp", dir=path.parent)
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
            fh.write(json.dumps(doc, ensure_ascii=False, indent=2) + "\n")
        os.replace(tmp, path)
        logger.info("time_log: created %s", path)


def migrate_goals() -> bool:
    """Add ``settings.goals`` and ``monthly_target_h: null`` (auto) where missing.

    Writes only when something is missing; a dated backup
    (``time_log.json.bak-YYYYMMDD``) is taken before the first migration write.
    Returns True when the file was changed.
    """
    path = _path()
    doc = load()
    s = doc.get("settings") or {}
    meta = s.get("project_meta") or {}
    needed = "goals" not in s or any("monthly_target_h" not in (m or {}) for m in meta.values())
    if not needed or not path.exists():
        return False
    backup = path.with_name(f"{path.name}.bak-{date.today():%Y%m%d}")
    if not backup.exists():
        shutil.copy2(path, backup)

    def op(d: dict[str, Any]) -> None:
        st = d.setdefault("settings", {})
        g = st.setdefault("goals", {})
        for k, v in DEFAULT_GOALS.items():
            g.setdefault(k, v)
        for m in st.setdefault("project_meta", {}).values():
            if isinstance(m, dict):
                m.setdefault("monthly_target_h", None)

    _mutate(op)
    logger.info("time_log: migrated goals (backup %s)", backup.name)
    return True
