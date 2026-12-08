"""Read/write layer for ``todos.json`` — the single source of truth for the
Personal Admin to-do tracker.

The same file is edited by the dashboard *and* by chat-Claude (OneDrive
connector), so every write follows the same protocol:

1. Re-read the file from disk (never trust an in-memory copy).
2. Apply a small, targeted change to that fresh copy — unknown fields on the
   document, tasks and subtasks are left untouched.
3. Copy the current file to ``todos.backup.json``.
4. Stamp ``updated`` and write atomically (temp file + ``os.replace``). If the
   file changed on disk while the change was being applied (chat-Claude saved
   in between), the change is re-applied to the newer file instead.

The JSON is written in the file's own style (indent, line endings, trailing
newline), so a change only touches the lines of the fields it changes.

Task fields (schema v1): ``id``, ``title``, ``notes``, ``status``, ``due``,
``priority`` (1–3), ``project`` (a ``1 - Projects`` folder name, e.g.
``"9 - K&E Mobility"``), ``area`` (finer tag inside a project), ``order``
(sort position, steps of 10), ``session`` (working-session flag), ``subtasks``.

Plain Python file I/O only (see CLAUDE.md: vault writes never go through the
editor tools).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
import threading
import unicodedata
from datetime import date
from pathlib import Path
from typing import Any, Callable

from core.config import TODOS_FILE, get_logger
from modules.projects import overview as project_overview

logger = get_logger(__name__)

STATUSES = ("open", "in_progress", "waiting", "done")
# Fixed area list (schema v1, see CLAUDE.md "To-do-Tracker"). Extend here — the
# API exposes it to the UI dropdown.
AREAS = (
    "Banking", "Wohnung", "Versicherung", "Rechnungen",
    "Business", "Career", "Investing", "Reading",
    "Admin", "Reisen", "Lifestyle", "Other",
)
DEFAULT_AREA = "Other"
# Tasks without a ``project`` belong here (and the UI shows a "no project" hint).
DEFAULT_PROJECT = "5 - Personal Admin"
ORDER_STEP = 10
_MAX_WRITE_ATTEMPTS = 3
PRIORITY_MIN, PRIORITY_MAX = 1, 3
SCHEMA_VERSION = 1

_LOCK = threading.Lock()

# Light guard against sensitive data landing in a synced file: Luhn-valid card
# numbers (13–19 digits, optionally spaced/dashed). Passwords / activation codes
# can't be detected reliably — that rule stays a convention. Payee IBANs are
# allowed (payment to-dos need them).
_CARD_RE = re.compile(r"(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)")
_IBAN_RE = re.compile(r"\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b")


class TodoError(ValueError):
    """Invalid to-do operation (unknown id, bad field value, sensitive data)."""


# --- File I/O ----------------------------------------------------------------
def _path() -> Path:
    return Path(TODOS_FILE)


def _backup_path(path: Path) -> Path:
    return path.with_name(path.stem + ".backup.json")


def _empty_doc() -> dict[str, Any]:
    return {"version": SCHEMA_VERSION, "updated": date.today().isoformat(), "tasks": []}


def _read_raw(path: Path) -> str | None:
    if not path.exists():
        return None
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        return fh.read()


def _parse(raw: str | None, path: Path) -> dict[str, Any]:
    if raw is None:
        return _empty_doc()
    doc = json.loads(raw)
    if not isinstance(doc, dict):
        raise TodoError(f"{path} does not contain a JSON object")
    doc.setdefault("tasks", [])
    return doc


def load() -> dict[str, Any]:
    """Return the current document from disk (an empty doc if the file is missing)."""
    path = _path()
    raw = _read_raw(path)
    if raw is None:
        logger.warning("todos file not found at %s — returning empty doc", path)
    return _parse(raw, path)


def _serialize(doc: dict[str, Any], raw: str | None) -> str:
    """JSON text in the existing file's style (indent, newline, trailing newline)."""
    indent, newline, trailing = 2, "\n", "\n"
    if raw:
        newline = "\r\n" if "\r\n" in raw else "\n"
        m = re.search(r"\n( +)\S", raw)
        indent = len(m.group(1)) if m else 2
        trailing = newline if raw.endswith(("\n", "\r")) else ""
    text = json.dumps(doc, ensure_ascii=False, indent=indent)
    return text.replace("\n", newline) + trailing


class _Conflict(Exception):
    """The file changed on disk between read and write."""


def _write(doc: dict[str, Any], based_on: str | None = None, check: bool = False) -> None:
    """Back up the existing file, then write ``doc`` atomically.

    With ``check``, raise ``_Conflict`` (and write nothing) if the file on disk
    no longer matches ``based_on`` — the text the change was applied to.
    """
    path = _path()
    path.parent.mkdir(parents=True, exist_ok=True)
    current = _read_raw(path)
    if check and current != based_on:
        raise _Conflict()
    if current is not None:
        shutil.copy2(path, _backup_path(path))
    doc["updated"] = date.today().isoformat()
    text = _serialize(doc, current)
    fd, tmp = tempfile.mkstemp(prefix=".todos-", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
            fh.write(text)
        os.replace(tmp, path)
    except Exception:
        Path(tmp).unlink(missing_ok=True)
        raise


def _mutate(fn: Callable[[dict[str, Any]], Any]) -> Any:
    """Re-read the file, apply ``fn`` to the fresh doc, write it back.

    On a conflict (someone else saved in between) the file is read again and
    ``fn`` re-applied — never written over from the stale copy.
    """
    path = _path()
    with _LOCK:
        for attempt in range(1, _MAX_WRITE_ATTEMPTS + 1):
            raw = _read_raw(path)
            doc = _parse(raw, path)
            result = fn(doc)
            try:
                _write(doc, raw, check=True)
                return result
            except _Conflict:
                logger.warning("todos: file changed during write (attempt %d) — re-applying", attempt)
        raise TodoError("todos.json keeps changing on disk — try again in a moment")


# --- Validation helpers ------------------------------------------------------
def _luhn_ok(digits: str) -> bool:
    total = 0
    for i, ch in enumerate(reversed(digits)):
        d = int(ch)
        if i % 2:
            d = d * 2 - 9 if d > 4 else d * 2
        total += d
    return total % 10 == 0


def _looks_sensitive(text: str) -> bool:
    text = _IBAN_RE.sub(" ", text)  # IBAN digits can pass Luhn by chance
    # Luhn check keeps phone numbers / reference numbers from tripping the guard.
    return any(
        _luhn_ok(re.sub(r"\D", "", m.group())) for m in _CARD_RE.finditer(text)
    )


def _check_sensitive(*texts: Any) -> None:
    for text in texts:
        if isinstance(text, str) and _looks_sensitive(text):
            raise TodoError(
                "looks like a card number — sensitive data doesn't belong in todos.json"
            )


def _clean_due(value: Any, label: str = "due") -> str | None:
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(str(value)).isoformat()
    except ValueError as exc:
        raise TodoError(f"invalid {label} date: {value!r} (expected YYYY-MM-DD)") from exc


# A "later" task (``start`` in the future) still surfaces when it is due this soon.
LATER_DUE_SAFETY_DAYS = 7


def is_later(task: dict[str, Any], today: date | None = None) -> bool:
    """True if ``start`` is after today and ``due`` is not within 7 days (not actionable yet)."""
    today = today or date.today()
    try:
        start = date.fromisoformat(str(task.get("start"))) if task.get("start") else None
    except ValueError:
        return False
    if start is None or start <= today:
        return False
    try:
        due = date.fromisoformat(str(task.get("due"))) if task.get("due") else None
    except ValueError:
        due = None
    return not (due is not None and (due - today).days <= LATER_DUE_SAFETY_DAYS)


def _clean_priority(value: Any) -> int:
    try:
        p = int(value)
    except (TypeError, ValueError) as exc:
        raise TodoError(f"invalid priority: {value!r}") from exc
    if not PRIORITY_MIN <= p <= PRIORITY_MAX:
        raise TodoError(f"priority must be {PRIORITY_MIN}–{PRIORITY_MAX}, got {p}")
    return p


def _clean_area(value: Any) -> str:
    area = str(value or "").strip()
    if area not in AREAS:
        raise TodoError(f"invalid area: {area!r} (one of {', '.join(AREAS)})")
    return area


def project_folders() -> list[str]:
    """Valid ``project`` values: every ``<N> - <Name>`` folder in ``1 - Projects``, by number."""
    return [d.name for _, d in project_overview._project_dirs()]


def _clean_project(value: Any) -> str:
    """Accept a project folder name, or a project id (``"9"``) that resolves to one."""
    text = str(value or "").strip()
    folders = project_folders()
    if text in folders:
        return text
    if re.fullmatch(r"\d+", text):
        try:
            return project_overview.project_dir(text).name
        except FileNotFoundError:
            pass
    raise TodoError(
        f"invalid project: {text!r} — must be a project folder ({', '.join(folders) or 'none found'})"
    )


def _clean_order(value: Any) -> int:
    if isinstance(value, bool):
        raise TodoError(f"invalid order: {value!r} (expected an integer)")
    try:
        return int(value)
    except (TypeError, ValueError) as exc:
        raise TodoError(f"invalid order: {value!r} (expected an integer)") from exc


def _clean_status(value: Any) -> str:
    if value not in STATUSES:
        raise TodoError(f"invalid status: {value!r} (one of {', '.join(STATUSES)})")
    return str(value)


def slugify(text: str) -> str:
    """ASCII slug for task ids (``Konto kündigen`` → ``konto-kuendigen``)."""
    text = text.lower()
    for src, dst in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        text = text.replace(src, dst)
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")[:60] or "task"


def _unique_id(doc: dict[str, Any], title: str) -> str:
    existing = {t.get("id") for t in doc["tasks"]}
    base = slugify(title)
    candidate, n = base, 2
    while candidate in existing:
        candidate, n = f"{base}-{n}", n + 1
    return candidate


def _find(doc: dict[str, Any], task_id: str) -> dict[str, Any]:
    for task in doc["tasks"]:
        if task.get("id") == task_id:
            return task
    raise KeyError(task_id)


def _merge_subtasks(old: list[Any], new: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Replace the subtask list while keeping unknown keys of matching entries.

    Matching is by position — the UI always sends the full ordered list.
    """
    merged: list[dict[str, Any]] = []
    for i, sub in enumerate(new):
        title = str(sub.get("title", "")).strip()
        if not title:
            continue
        _check_sensitive(title)
        base = dict(old[i]) if i < len(old) and isinstance(old[i], dict) else {}
        base["title"] = title
        base["done"] = bool(sub.get("done", False))
        prio = sub.get("priority")
        if prio is not None:
            base["priority"] = _clean_priority(prio)
        elif "priority" in base:  # keep (and validate) an existing value, never add one
            base["priority"] = _clean_priority(base["priority"])
        merged.append(base)
    return merged


def _apply_fields(task: dict[str, Any], fields: dict[str, Any]) -> None:
    """Apply known editable fields to ``task`` in place; others are left alone."""
    if "title" in fields:
        title = str(fields["title"]).strip()
        if not title:
            raise TodoError("title is required")
        task["title"] = title
    if "area" in fields:
        task["area"] = _clean_area(fields["area"])
    if "priority" in fields:
        task["priority"] = _clean_priority(fields["priority"])
    if "status" in fields:
        task["status"] = _clean_status(fields["status"])
    if "due" in fields:
        task["due"] = _clean_due(fields["due"])
    if "start" in fields:
        # Optional "from" date: before it the task sits in the "Later" block.
        # Clearing it keeps an existing key (as null) but never adds one.
        start = _clean_due(fields["start"], "start")
        if start is not None or "start" in task:
            task["start"] = start
    if "waiting_on" in fields:
        # What the task waits for (status "waiting"); kept when the box is unticked.
        task["waiting_on"] = str(fields["waiting_on"] or "").strip()
    if "notes" in fields:
        task["notes"] = str(fields["notes"] or "")
    if "subtasks" in fields and fields["subtasks"] is not None:
        task["subtasks"] = _merge_subtasks(task.get("subtasks") or [], fields["subtasks"])
    if "project" in fields:
        task["project"] = _clean_project(fields["project"])
    if "order" in fields and fields["order"] is not None:
        task["order"] = _clean_order(fields["order"])
    if "session" in fields:
        # Optional flag: task is on the "working session" list. Leaving the
        # session keeps an existing key (as false) but never adds one.
        if fields["session"]:
            task["session"] = True
        elif "session" in task:
            task["session"] = False
    # Only the fields being changed — pre-existing content never blocks an edit.
    _check_sensitive(*(task.get(k) for k in ("title", "notes", "area", "waiting_on") if k in fields))


def _next_order(doc: dict[str, Any]) -> int:
    """An ``order`` after every existing task (= the end of any group)."""
    orders = [t["order"] for t in doc["tasks"] if isinstance(t.get("order"), int)]
    return (max(orders) if orders else 0) + ORDER_STEP


# --- Read view ---------------------------------------------------------------
def with_defaults(tasks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Copies of ``tasks`` with a missing ``project`` / ``order`` filled in for display.

    Nothing is written. No ``project`` → ``DEFAULT_PROJECT`` plus
    ``project_missing: True``; no ``order`` → after every ordered task, in
    file order.
    """
    orders = [t["order"] for t in tasks if isinstance(t.get("order"), int)]
    tail = (max(orders) if orders else 0) + 1000
    out: list[dict[str, Any]] = []
    for pos, task in enumerate(tasks):
        view = dict(task)
        if not view.get("project"):
            view["project"] = DEFAULT_PROJECT
            view["project_missing"] = True
        if not isinstance(view.get("order"), int):
            view["order"] = tail + pos
        out.append(view)
    return out


def query(
    session: bool | None = None,
    project: str | None = None,
    include_done: bool = True,
) -> list[dict[str, Any]]:
    """Tasks (with defaults) filtered by session flag, project and done-ness."""
    tasks = with_defaults(load()["tasks"])
    if project:
        want = _clean_project(project)
        tasks = [t for t in tasks if t["project"] == want]
    if session is not None:
        tasks = [t for t in tasks if bool(t.get("session")) == session]
    if not include_done:
        tasks = [t for t in tasks if t.get("status") != "done"]
    return tasks


def counts_by_project(today: date | None = None) -> dict[str, dict[str, int]]:
    """``{folder: {"open", "session", "waiting", "later"}}`` over tasks that are not done.

    "Later" tasks (see ``is_later``) count only under ``later``.
    """
    out: dict[str, dict[str, int]] = {}
    for t in with_defaults(load()["tasks"]):
        if t.get("status") == "done":
            continue
        c = out.setdefault(t["project"], {"open": 0, "session": 0, "waiting": 0, "later": 0})
        if is_later(t, today):
            c["later"] += 1
            continue
        c["open"] += 1
        if t.get("session"):
            c["session"] += 1
        if t.get("status") == "waiting":
            c["waiting"] += 1
    return out


# --- Public operations -------------------------------------------------------
def _new_task(doc: dict[str, Any], fields: dict[str, Any]) -> dict[str, Any]:
    """Build, validate and append one task to ``doc`` (no I/O)."""
    task: dict[str, Any] = {
        "id": "",
        "title": "",
        "project": DEFAULT_PROJECT,
        "area": DEFAULT_AREA,
        "priority": 2,
        "status": "open",
        "due": None,
        "notes": "",
        "subtasks": [],
        "order": _next_order(doc),
    }
    _apply_fields(task, {"subtasks": [], **fields})
    if not task["title"]:
        raise TodoError("title is required")
    task["id"] = _unique_id(doc, task["title"])
    doc["tasks"].append(task)
    logger.info("todos: created %s", task["id"])
    return task


def create_task(fields: dict[str, Any]) -> dict[str, Any]:
    """Add a task; returns it (with its generated id)."""
    return _mutate(lambda doc: _new_task(doc, fields))


def create_tasks(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Add several tasks in ONE read-modify-write (e.g. a screenshot import).

    All-or-nothing: if any item is invalid, nothing is written.
    """
    if not items:
        return []
    return _mutate(lambda doc: [_new_task(doc, f) for f in items])


def update_task(task_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    """Patch one task with the given fields; raises KeyError if the id is unknown."""
    def op(doc: dict[str, Any]) -> dict[str, Any]:
        task = _find(doc, task_id)
        _apply_fields(task, fields)
        logger.info("todos: updated %s (%s)", task_id, ", ".join(sorted(fields)))
        return task

    return _mutate(op)


def set_subtask_done(task_id: str, index: int, done: bool) -> dict[str, Any]:
    """Tick/untick one subtask by position."""
    def op(doc: dict[str, Any]) -> dict[str, Any]:
        task = _find(doc, task_id)
        subs = task.get("subtasks") or []
        if not 0 <= index < len(subs):
            raise TodoError(f"subtask index {index} out of range")
        subs[index]["done"] = bool(done)
        return task

    return _mutate(op)


_REORDER_CLEANERS: dict[str, Callable[[Any], Any]] = {
    "order": _clean_order,
    "priority": _clean_priority,
    "project": _clean_project,
}


def reorder(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Set ``order`` (and optionally ``priority`` / ``project``) of several tasks in ONE write.

    One drag-and-drop = one call: the moved task's new group field plus the
    recomputed ``order`` of its block. All-or-nothing; only those keys change,
    and only where the value actually differs.
    """
    if not items:
        return []
    for item in items:
        if not item.get("id"):
            raise TodoError("reorder item without id")
        if item.get("order") is None:
            raise TodoError(f"reorder item {item['id']!r} has no order")

    def op(doc: dict[str, Any]) -> list[dict[str, Any]]:
        changed = []
        for item in items:
            task = _find(doc, item["id"])
            for key, clean in _REORDER_CLEANERS.items():
                if item.get(key) is None:
                    continue
                value = clean(item[key])
                if task.get(key) != value:
                    task[key] = value
            changed.append(task)
        logger.info("todos: reordered %d task(s)", len(changed))
        return changed

    return _mutate(op)


def delete_task(task_id: str) -> None:
    """Remove a task entirely (the backup keeps the previous state)."""
    def op(doc: dict[str, Any]) -> None:
        task = _find(doc, task_id)
        doc["tasks"].remove(task)
        logger.info("todos: deleted %s", task_id)

    _mutate(op)
