"""Project overviews — parse and surgically edit ``_overview.md`` in each project folder.

Every project folder ``1 - Projects/<N> - <Name>/`` carries an ``_overview.md``:
YAML frontmatter (``project``, ``status``, ``updated``, ``next_action``,
``review_by``) plus fixed ``##`` sections recognised by their emoji:

* 🧭 status — free text with "Was gerade läuft" / "Nächste Aktion"
* ✅ open items — ``- [ ]`` / ``- [x]`` grouped under ``**Group**`` lines; ⏳ = waiting
* 🕒 recent activity — ``- **DD.MM.** text`` bullets, newest first
* 📝 notes & decisions — free Markdown
* 📂 where things live — a Markdown table
* 💬 updates — inbox: an HTML comment, then free lines Claude folds in later

David and Claude (chat sessions) maintain these files; the dashboard only reads
them and makes two tiny edits: toggling one checkbox and appending one update
line. Writes re-read the file, change exactly one line (plus ``updated`` in the
frontmatter), save a ``.bak`` first and replace the file atomically — never a
rewrite from a cached copy, because Claude may be editing the same file.

Parsing is forgiving: a missing file, missing sections or extra text yield empty
fields, never an exception.
"""
from __future__ import annotations

import heapq
import json
import logging
import os
import re
import shutil
import tempfile
import threading
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable

import yaml

from core.config import IDEAS_PATH, PROJECT_GROUP_OTHER, PROJECT_GROUPS, PROJECTS_PATH, VAULT_PATH

logger = logging.getLogger(__name__)

OVERVIEW_NAME = "_overview.md"
# Optional JSON side files (written by Claude chat / the business model; read-only here).
ROADMAP_NAME = "_roadmap.json"
from modules.projects.sysfiles import SYSTEM_DIR_NAME, system_file  # noqa: E402
BP_SUMMARY_REL = "08_Strategie_Konzept/bp_summary.json"  # legacy location
BP_SUMMARY_NAME = "bp_summary.json"
# Data contract C: every Excel sheet as a table, next to bp_summary.json (lazy-loaded).
BP_TABLES_NAME = "bp_model_tables.json"


def _bp_summary_path(folder: Path) -> Path:
    """Legacy ``08_Strategie_Konzept/bp_summary.json``, else the first ``bp_summary.json``
    up to three folder levels down (skipping ``!old``), else the legacy path."""
    legacy = folder / BP_SUMMARY_REL
    if legacy.exists():
        return legacy
    for pattern in ("*/" + BP_SUMMARY_NAME, "*/*/" + BP_SUMMARY_NAME, "*/*/*/" + BP_SUMMARY_NAME):
        hits = sorted(h for h in folder.glob(pattern) if "!old" not in h.parts)
        if hits:
            return hits[0]
    return legacy
STALE_DAYS = 21
STATUS_ORDER = {"active": 1, "waiting": 2, "paused": 3, "done": 4}
STATUSES = tuple(STATUS_ORDER)

# Patched in tests to point at a temporary projects folder.
PROJECTS_ROOT: Path = PROJECTS_PATH
VAULT_ROOT: Path = VAULT_PATH
# The ideas folder: its project page also shows the ideas hub (``is_ideas``).
IDEAS_ROOT: Path = IDEAS_PATH

_FOLDER_RE = re.compile(r"^(\d+)\s+-\s+(.+)$")
_CHECK_RE = re.compile(r"^(\s*[-*]\s+\[)([ xX])(\]\s?)(.*)$")
_GROUP_RE = re.compile(r"^\*\*(.+?)\*\*\s*(.*)$")
_ACTIVITY_RE = re.compile(r"^\s*[-*]\s+\*\*(.+?)\*\*\s*(.*)$")
_DDMM_RE = re.compile(r"(\d{1,2})\.(\d{1,2})\.(\d{2,4})?")
_LABEL_RE = re.compile(r"\*\*([^*]+?):\*\*\s*(.*)")

SECTION_EMOJI = {
    "🧭": "status",
    "✅": "open",
    "🕒": "activity",
    "📝": "notes",
    "📂": "files",
    "💬": "updates",
    "🗺": "roadmap",
    "📊": "plan",
}

_SKIP_DIR_NAMES = {"!old", "__pycache__", "node_modules", SYSTEM_DIR_NAME}
_SKIP_FILE_NAMES = {OVERVIEW_NAME, "_bootstrap.py", ".status.json", "desktop.ini", "thumbs.db"}

_WRITE_LOCK = threading.Lock()


class OverviewError(Exception):
    """A write could not be applied (unknown project, item not found, ...)."""


# --------------------------------------------------------------------------- #
# Locating projects
# --------------------------------------------------------------------------- #
def _project_dirs() -> list[tuple[str, Path]]:
    """``[(id, folder)]`` for every ``<N> - <Name>`` folder, sorted by number."""
    out: list[tuple[str, Path]] = []
    if not PROJECTS_ROOT.exists():
        return out
    for d in PROJECTS_ROOT.iterdir():
        m = _FOLDER_RE.match(d.name)
        if d.is_dir() and m:
            out.append((str(int(m.group(1))), d))
    return sorted(out, key=lambda x: int(x[0]))


def project_dir(project_id: str) -> Path:
    """Resolve ``"3"``, ``"03"``, ``"3 - Project Ulli Acebuche"`` or ``"03_..."`` to a folder.

    Raises ``FileNotFoundError`` if no project folder matches.
    """
    m = re.match(r"^\s*(\d+)", str(project_id))
    if m:
        want = str(int(m.group(1)))
        for pid, d in _project_dirs():
            if pid == want:
                return d
    raise FileNotFoundError(f"No project folder for id {project_id!r}")


def overview_path(project_id: str) -> Path:
    """Path of the project's ``_overview.md`` (may not exist)."""
    return system_file(project_dir(project_id), OVERVIEW_NAME)


# --------------------------------------------------------------------------- #
# Parsing
# --------------------------------------------------------------------------- #
def _split_frontmatter(text: str) -> tuple[dict[str, Any], list[str], int]:
    """Return (frontmatter dict, body lines, index of first body line in the file)."""
    lines = text.splitlines()
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() == "---":
                return load_frontmatter(lines[1:i]), lines[i + 1:], i + 1
    return {}, lines, 0


_FLAT_KEY_RE = re.compile(r"^([A-Za-z_][\w-]*):\s?(.*)$")


def load_frontmatter(lines: list[str]) -> dict[str, Any]:
    """YAML frontmatter as a dict. Invalid YAML (typically an unquoted ``: `` inside
    a value such as ``next_action: a · next: b``) falls back to flat ``key: value``
    lines, so one bad value never hides ``status`` / ``group`` / ``order``."""
    try:
        meta = yaml.safe_load("\n".join(lines)) or {}
        return meta if isinstance(meta, dict) else {}
    except yaml.YAMLError:
        pass
    logger.warning("invalid YAML frontmatter; reading it line by line")
    meta: dict[str, Any] = {}
    for line in lines:
        m = _FLAT_KEY_RE.match(line)
        if not m:
            continue
        value = m.group(2).strip()
        try:
            parsed = yaml.safe_load(value) if value else None
        except yaml.YAMLError:
            parsed = value
        meta[m.group(1)] = value if isinstance(parsed, (dict, list)) else parsed
    return meta


def _group_key(text: str) -> str:
    """Comparison key of a group name: lowercase letters/digits only
    (``Capital · Business`` == ``capital - business``)."""
    return re.sub(r"[^a-z0-9]+", "", text.lower())


def normalize_group(value: Any) -> str | None:
    """The canonical name from ``PROJECT_GROUPS`` for a frontmatter ``group``;
    ``None`` when missing or unknown (the dashboard shows those under "Other")."""
    if value is None:
        return None
    key = _group_key(str(value))
    if not key:
        return None
    for name in PROJECT_GROUPS:
        if _group_key(name) == key:
            return name
    return None


def group_index(group: str | None) -> int:
    """Position of a group block on /projects (unknown/missing = after all groups)."""
    return PROJECT_GROUPS.index(group) if group in PROJECT_GROUPS else len(PROJECT_GROUPS)


def _section_key(heading: str) -> str | None:
    for emoji, key in SECTION_EMOJI.items():
        if emoji in heading:
            return key
    return None


def _sections(lines: list[str], offset: int) -> dict[str, dict[str, Any]]:
    """Map section key -> {"title", "start", "lines": [(file_line_no, text)]}.

    ``start`` is the file line number of the ``##`` heading. A section runs until
    the next ``#``/``##`` heading or a bare ``---`` rule (the footer separator).
    """
    out: dict[str, dict[str, Any]] = {}
    current: dict[str, Any] | None = None
    for i, line in enumerate(lines):
        n = i + offset
        s = line.strip()
        if s.startswith("#"):
            current = None
            if s.startswith("## "):
                key = _section_key(s)
                if key and key not in out:
                    current = {"title": s[3:].strip(), "start": n, "lines": []}
                    out[key] = current
            continue
        if s == "---":
            current = None
            continue
        if current is not None:
            current["lines"].append((n, line))
    return out


def _iso(value: Any) -> str | None:
    if value is None or value == "":
        return None
    if isinstance(value, (date, datetime)):
        return value.isoformat()[:10]
    s = str(value).strip()
    try:
        return date.fromisoformat(s[:10]).isoformat()
    except ValueError:
        return None


def _infer_date(raw: str, ref: date) -> str | None:
    """``"15.11."`` -> ISO date. Uses the last DD.MM. in ``raw`` (ranges like
    ``03.–04.10.``); a missing year is the one that puts the date on/before ``ref``."""
    matches = list(_DDMM_RE.finditer(raw))
    if not matches:
        return None
    m = matches[-1]
    day, month = int(m.group(1)), int(m.group(2))
    try:
        if m.group(3):
            year = int(m.group(3))
            year = year + 2000 if year < 100 else year
            return date(year, month, day).isoformat()
        d = date(ref.year, month, day)
        if d > ref + timedelta(days=1):
            d = date(ref.year - 1, month, day)
        return d.isoformat()
    except ValueError:
        return None


def _text(sec: dict[str, Any] | None) -> str:
    if not sec:
        return ""
    return "\n".join(t for _, t in sec["lines"]).strip()


def _parse_status(sec: dict[str, Any] | None) -> dict[str, Any]:
    md = _text(sec)
    current = next_action = None
    for line in md.splitlines():
        m = _LABEL_RE.search(line)
        if not m:
            continue
        label = m.group(1).strip().lower()
        if "läuft" in label or "lauft" in label or "current" in label:
            current = m.group(2).strip()
        elif "nächste" in label or "next" in label:
            next_action = m.group(2).strip()
    return {"markdown": md, "current": current, "next_action": next_action}


def _parse_open(sec: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Checkbox items in file order, each tagged with its group (bold line above)."""
    items: list[dict[str, Any]] = []
    group: str | None = None
    group_note = ""
    if not sec:
        return items
    for n, line in sec["lines"]:
        m = _CHECK_RE.match(line)
        if m:
            text = m.group(4).strip()
            items.append({
                "index": len(items),
                "line": n,
                "text": text,
                "checked": m.group(2) in "xX",
                "waiting": "⏳" in text,
                "group": group,
                "group_note": group_note,
            })
            continue
        g = _GROUP_RE.match(line.strip())
        if g and not line.lstrip().startswith(("- ", "* ")):
            group, group_note = g.group(1).strip(), g.group(2).strip()
    return items


def _parse_activity(sec: dict[str, Any] | None, ref: date) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if not sec:
        return out
    for _, line in sec["lines"]:
        m = _ACTIVITY_RE.match(line)
        if m:
            raw = m.group(1).strip()
            out.append({"date_raw": raw, "date": _infer_date(raw, ref), "text": m.group(2).strip()})
        elif line.strip().startswith(("- ", "* ")):
            out.append({"date_raw": "", "date": None, "text": line.strip()[2:].strip()})
    return out


def _parse_table(sec: dict[str, Any] | None, folder: Path | None) -> dict[str, Any]:
    """Markdown table -> {"headers": [...], "rows": [{"cells": [...], "path", "vault_path", "is_dir"}]}."""
    headers: list[str] = []
    rows: list[dict[str, Any]] = []
    extra: list[str] = []
    if not sec:
        return {"headers": headers, "rows": rows, "extra": ""}
    for _, line in sec["lines"]:
        s = line.strip()
        if not s.startswith("|"):
            if s:
                extra.append(s)
            continue
        # Split on unescaped pipes only (Obsidian wikilinks in tables use ``\|``).
        cells = [c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", s.strip().strip("|"))]
        if all(re.fullmatch(r":?-{2,}:?", c) for c in cells if c):
            continue
        if not headers:
            headers = cells
            continue
        row: dict[str, Any] = {"cells": cells, "path": None, "vault_path": None, "is_dir": False}
        if folder is not None and cells:
            first = cells[0]
            ticked = re.findall(r"`([^`]+)`", first)
            candidate = (ticked[0] if ticked else first).strip().strip("/")
            if candidate:
                p = folder / candidate
                try:
                    if p.exists():
                        row["path"] = str(p)
                        row["vault_path"] = _vault_rel(p)
                        row["is_dir"] = p.is_dir()
                except OSError:
                    pass
        rows.append(row)
    return {"headers": headers, "rows": rows, "extra": "\n".join(extra)}


def _parse_updates(sec: dict[str, Any] | None) -> list[str]:
    """Free lines under 💬, minus HTML comments and blanks."""
    out: list[str] = []
    if not sec:
        return out
    in_comment = False
    for _, line in sec["lines"]:
        s = line.strip()
        if in_comment:
            if "-->" in s:
                in_comment = False
                s = s.split("-->", 1)[1].strip()
            else:
                continue
        while "<!--" in s:
            before, _, after = s.partition("<!--")
            if "-->" in after:
                s = (before + after.split("-->", 1)[1]).strip()
            else:
                s = before.strip()
                in_comment = True
                break
        if s:
            out.append(s)
    return out


def _vault_rel(p: Path) -> str | None:
    try:
        return p.relative_to(VAULT_ROOT).as_posix()
    except ValueError:
        return None


def _parse_intro(body: list[str]) -> dict[str, Any]:
    """Text between the frontmatter and the first ``##``: the ``> `` blurb and
    nav lines such as ``↩ [[Home]]`` (the ``# Title`` line itself is skipped)."""
    quote: list[str] = []
    nav: list[str] = []
    for line in body:
        s = line.strip()
        if s.startswith("## "):
            break
        if not s or s.startswith("# ") or s == "---":
            continue
        if s.startswith(">"):
            quote.append(s.lstrip(">").strip())
        else:
            nav.append(s)
    return {"quote": [q for q in quote if q], "nav": nav}


def parse_overview(text: str, folder: Path | None = None, today: date | None = None) -> dict[str, Any]:
    """Parse an ``_overview.md`` text into its frontmatter + sections. Never raises."""
    meta, body, offset = _split_frontmatter(text or "")
    secs = _sections(body, offset)
    ref = today or date.today()
    status = str(meta.get("status") or "").strip().lower() or None
    return {
        "project": str(meta.get("project")).strip() if meta.get("project") else None,
        "status": status,
        "updated": _iso(meta.get("updated")),
        "next_action": str(meta.get("next_action")).strip() if meta.get("next_action") else None,
        "review_by": _iso(meta.get("review_by")),
        "decision": _str_or_none(meta.get("decision")),
        "decision_due": _iso(meta.get("decision_due")),
        "cash_balance": _float_or_none(meta.get("cash_balance")),
        "cash_as_of": _iso(meta.get("cash_as_of")),
        "cash_source": _str_or_none(meta.get("cash_source")),
        "order": _int_or_none(meta.get("order")),
        "group_raw": _str_or_none(meta.get("group")),
        "group": normalize_group(meta.get("group")),
        "intro": _parse_intro(body),
        "sections_present": sorted(secs.keys()),
        "status_section": _parse_status(secs.get("status")),
        "open": _parse_open(secs.get("open")),
        "activity": _parse_activity(secs.get("activity"), ref),
        "notes_md": _text(secs.get("notes")),
        "files_table": _parse_table(secs.get("files"), folder),
        "updates": _parse_updates(secs.get("updates")),
        "roadmap_md": _text(secs.get("roadmap")),
        "plan_md": _text(secs.get("plan")),
        "titles": {k: v["title"] for k, v in secs.items()},
    }


def _str_or_none(value: Any) -> str | None:
    text = str(value).strip() if value is not None else ""
    return text or None


def _float_or_none(value: Any) -> float | None:
    """Numbers from YAML; also accepts "1.164,06" / "1164.06" strings."""
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace("€", "").replace(" ", "")
    if "," in text:  # German format: thousands "." and decimal ","
        text = text.replace(".", "").replace(",", ".")
    try:
        return float(text)
    except ValueError:
        return None


def _read_json(path: Path) -> tuple[Any, str | None]:
    """``(data, error)`` for an optional JSON side file. Missing → ``(None, None)``. Never raises."""
    if not path.exists():
        return None, None
    try:
        with path.open("r", encoding="utf-8-sig") as fh:
            return json.load(fh), None
    except (OSError, ValueError) as exc:
        logger.warning("could not parse %s: %s", path, exc)
        return None, f"{path.name}: {exc}"


ROADMAP_STEP_STATUSES = ("done", "in_progress", "open", "blocked", "skipped")
_STEP_DONE = ("done", "skipped")


def _clean_step(step: dict[str, Any]) -> dict[str, Any]:
    """A step as written, with an unknown/missing status normalised to ``open``."""
    out = dict(step)
    if out.get("status") not in ROADMAP_STEP_STATUSES:
        out["status"] = "open"
    return out


def _valid_steps(raw: Any) -> list[dict[str, Any]]:
    return [_clean_step(st) for st in raw or [] if isinstance(st, dict) and st.get("title")]


def parse_roadmap(data: Any) -> tuple[dict[str, Any] | None, str | None]:
    """Validate ``_roadmap.json`` loosely and derive phase states (never stored in the file).

    Unknown keys pass through (``what``, ``why``, ``status_note``, ``doc`` ...).
    Each phase gets ``done`` / ``total`` step counts and ``state``:
    ``done`` (has steps, all done or skipped), ``current`` (first phase that is
    not done) or ``future``. The top level gets ``current_phase`` (id or None)
    and ``progress`` ({phases_done, phases, steps_done, steps}).
    """
    if data is None:
        return None, None
    if not isinstance(data, dict) or not isinstance(data.get("phases"), list):
        return None, "_roadmap.json: expected an object with a \"phases\" list"
    out = dict(data)
    out["workstreams"] = [w for w in data.get("workstreams") or [] if isinstance(w, dict) and w.get("id")]
    steps = _valid_steps(data.get("steps"))
    out["steps"] = steps
    phases: list[dict[str, Any]] = []
    current: str | None = None
    for ph in data["phases"]:
        if not (isinstance(ph, dict) and ph.get("id")):
            continue
        mine = [st for st in steps if st.get("phase") == ph["id"]]
        done = sum(1 for st in mine if st["status"] in _STEP_DONE)
        is_done = bool(mine) and done == len(mine)
        if is_done:
            state = "done"
        elif current is None:
            state, current = "current", ph["id"]
        else:
            state = "future"
        phases.append({**ph, "done": done, "total": len(mine), "state": state})
    out["phases"] = phases
    out["current_phase"] = current
    out["progress"] = {
        "phases_done": sum(1 for ph in phases if ph["state"] == "done"),
        "phases": len(phases),
        "steps_done": sum(1 for st in steps if st["status"] in _STEP_DONE),
        "steps": len(steps),
    }
    alt = data.get("alternative")
    out["alternative"] = {**alt, "steps": _valid_steps(alt.get("steps"))} if isinstance(alt, dict) else None
    return out, None


def parse_bp_summary(data: Any) -> tuple[dict[str, Any] | None, str | None]:
    """Validate the ``bp_summary.json`` shape loosely (kpis / criteria lists)."""
    if data is None:
        return None, None
    if not isinstance(data, dict) or not isinstance(data.get("kpis"), list):
        return None, "bp_summary.json: expected an object with a \"kpis\" list"
    out = dict(data)
    out["kpis"] = [k for k in data["kpis"] if isinstance(k, dict) and k.get("id")]
    out["criteria"] = [c for c in data.get("criteria") or [] if isinstance(c, dict) and c.get("label")]
    return out, None


def _int_or_none(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _read_text(path: Path) -> str:
    """Read preserving line endings (``newline=""``); empty string if missing."""
    try:
        with path.open("r", encoding="utf-8-sig", newline="") as fh:
            return fh.read()
    except FileNotFoundError:
        return ""


# --------------------------------------------------------------------------- #
# Recent files
# --------------------------------------------------------------------------- #
def _skip_dir(name: str) -> bool:
    low = name.lower()
    return (
        name.startswith(".")
        or name in _SKIP_DIR_NAMES
        or "cacheclip" in low
        or ("davinci" in low and "backup" in low)
        or "resolve project backups" in low
    )


def _skip_file(name: str) -> bool:
    low = name.lower()
    return (
        name.startswith((".", "~$"))
        or name in _SKIP_FILE_NAMES
        or low.endswith(".status.json")
        or ".bak" in low
        or low.endswith(".tmp")
    )


def _iter_files(folder: Path):
    for dirpath, dirnames, filenames in os.walk(folder):
        dirnames[:] = [d for d in dirnames if not _skip_dir(d)]
        for fn in filenames:
            if _skip_file(fn):
                continue
            p = Path(dirpath) / fn
            try:
                st = p.stat()
            except OSError:
                continue
            yield p, st


def recent_files(project_id: str, limit: int = 15) -> list[dict[str, Any]]:
    """Newest files in the project folder: rel path, modified (ISO), size, abs + vault path."""
    try:
        folder = project_dir(project_id)
    except FileNotFoundError:
        return []
    newest = heapq.nlargest(limit, _iter_files(folder), key=lambda x: x[1].st_mtime)
    return [
        {
            "rel_path": p.relative_to(folder).as_posix(),
            "name": p.name,
            "modified": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
            "size": st.st_size,
            "path": str(p),
            "vault_path": _vault_rel(p),
        }
        for p, st in newest
    ]


# --------------------------------------------------------------------------- #
# Reading
# --------------------------------------------------------------------------- #
def _same_path(a: Path, b: Path) -> bool:
    """True when both paths point at the same folder (case-insensitive on Windows)."""
    try:
        return os.path.normcase(str(a.resolve())) == os.path.normcase(str(b.resolve()))
    except OSError:
        return False


def read_overview(project_id: str, today: date | None = None) -> dict[str, Any]:
    """Full parsed overview for one project. Missing file -> empty sections."""
    folder = project_dir(project_id)
    path = system_file(folder, OVERVIEW_NAME)
    data = parse_overview(_read_text(path), folder, today)
    m = _FOLDER_RE.match(folder.name)
    data.update({
        "id": str(int(m.group(1))) if m else folder.name,
        "folder": folder.name,
        "name": data["project"] or (m.group(2) if m else folder.name),
        "exists": path.exists(),
        "overview_path": str(path),
        "overview_vault_path": _vault_rel(path),
        "is_ideas": _same_path(folder, IDEAS_ROOT),
    })
    roadmap, roadmap_err = _read_json(system_file(folder, ROADMAP_NAME))
    if roadmap_err is None:
        roadmap, roadmap_err = parse_roadmap(roadmap)
    bp_path = _bp_summary_path(folder)
    bp, bp_err = _read_json(bp_path)
    if bp_err is None:
        bp, bp_err = parse_bp_summary(bp)
    model = bp_path.parent / str(bp["model_file"]) if bp and bp.get("model_file") else None
    if model is not None and not model.exists() and bp:
        model = folder / str(bp["model_file"])  # legacy: model_file relative to the project folder
    data.update({
        "roadmap": roadmap,
        "roadmap_error": roadmap_err,
        "bp_summary": bp,
        "bp_summary_error": bp_err,
        "bp_model_path": str(model) if model else None,
        "bp_model_exists": bool(model and model.exists()),
        # Folder of bp_summary.json, vault-relative: base for its relative
        # sources (1 - Assumptions/xx.md, audit_doc) opened in Obsidian.
        "bp_vault_dir": _vault_rel(bp_path.parent) if bp else None,
        "bp_tables_available": bool(bp) and (bp_path.parent / BP_TABLES_NAME).exists(),
    })
    return data


def read_bp_tables(project_id: str) -> tuple[dict[str, Any] | None, str | None]:
    """``bp_model_tables.json`` (contract C) from the folder of the project's ``bp_summary.json``.

    Returns ``(data, error)``; ``(None, None)`` when there is no such file. Never raises
    for bad content; unknown keys pass through, sheets without a ``rows`` list are dropped.
    """
    folder = project_dir(project_id)
    path = _bp_summary_path(folder).parent / BP_TABLES_NAME
    data, err = _read_json(path)
    if err is not None or data is None:
        return None, err
    if not isinstance(data, dict) or not isinstance(data.get("sheets"), list):
        return None, f"{BP_TABLES_NAME}: expected an object with a \"sheets\" list"
    out = dict(data)
    out["sheets"] = [
        sh for sh in data["sheets"]
        if isinstance(sh, dict) and sh.get("name") and isinstance(sh.get("rows"), list)
    ]
    return out, None


def _card(project_id: str, today: date) -> dict[str, Any]:
    ov = read_overview(project_id, today)
    unchecked = [i for i in ov["open"] if not i["checked"]]
    waiting = sum(1 for i in unchecked if i["waiting"])
    last = ov["activity"][0] if ov["activity"] else None
    newest_file = recent_files(project_id, limit=1)
    last_file = newest_file[0]["modified"][:10] if newest_file else None
    dates = [d for d in ((last or {}).get("date"), last_file) if d]
    freshest = max(dates) if dates else None
    stale = freshest is None or date.fromisoformat(freshest) < today - timedelta(days=STALE_DAYS)
    review_due = bool(ov["review_by"] and ov["review_by"] <= today.isoformat())
    return {
        "id": ov["id"],
        "name": ov["name"],
        "folder": ov["folder"],
        "status": ov["status"],
        "next_action": ov["next_action"] or ov["status_section"]["next_action"],
        "updated": ov["updated"],
        "review_by": ov["review_by"],
        "order": ov["order"],
        "group": ov["group"] or PROJECT_GROUP_OTHER,
        "group_index": group_index(ov["group"]),
        "open_count": len(unchecked) - waiting,
        "waiting_count": waiting,
        "last_activity": last,
        "last_file_change": last_file,
        "last_touch": freshest,
        "stale": stale,
        "review_due": review_due,
        "exists": ov["exists"],
    }


def _sort_key(card: dict[str, Any]) -> tuple[int, int, int]:
    return (
        0 if card["review_due"] else 1,
        STATUS_ORDER.get(card["status"] or "", 5),
        int(card["id"]) if str(card["id"]).isdigit() else 999,
    )


def list_projects(today: date | None = None) -> list[dict[str, Any]]:
    """Card data for every project, sorted: review due -> active -> waiting -> paused -> done."""
    ref = today or date.today()
    cards: list[dict[str, Any]] = []
    for pid, _ in _project_dirs():
        try:
            cards.append(_card(pid, ref))
        except Exception:  # one broken project must not take down the grid
            logger.warning("could not build project card for %s", pid, exc_info=True)
    return sorted(cards, key=_sort_key)


def projects_in_group(group: str) -> list[dict[str, Any]]:
    """``[{id, folder, name}]`` of every project whose ``_overview.md`` has this
    ``group`` (frontmatter only; cheap), in folder-number order."""
    want = normalize_group(group)
    if want is None:
        return []
    out: list[dict[str, Any]] = []
    for pid, folder in _project_dirs():
        meta, _, _ = _split_frontmatter(_read_text(system_file(folder, OVERVIEW_NAME)))
        if normalize_group(meta.get("group")) != want:
            continue
        m = _FOLDER_RE.match(folder.name)
        name = _str_or_none(meta.get("project")) or (m.group(2) if m else folder.name)
        out.append({"id": pid, "folder": folder.name, "name": name})
    return out


def group_blocks(cards: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Cards in /projects blocks: ``PROJECT_GROUPS`` order, then "Other"; inside a
    block by status, then ``order``, then folder number. Empty blocks are left out."""
    blocks: list[dict[str, Any]] = []
    names = [*PROJECT_GROUPS, PROJECT_GROUP_OTHER]
    for i, name in enumerate(names):
        members = [c for c in cards if c.get("group_index", len(PROJECT_GROUPS)) == i]
        if not members:
            continue
        members.sort(key=lambda c: (
            STATUS_ORDER.get(c.get("status") or "", 1),
            c["order"] if c.get("order") is not None else 10**9,
            int(c["id"]) if str(c["id"]).isdigit() else 999,
        ))
        blocks.append({"group": name, "cards": members})
    return blocks


# --------------------------------------------------------------------------- #
# Writing (surgical, one line at a time)
# --------------------------------------------------------------------------- #
@dataclass
class _Doc:
    lines: list[str]  # keepends=True
    newline: str


def _load_doc(path: Path) -> _Doc:
    if not path.exists():
        raise OverviewError(f"{path} does not exist")
    text = _read_text(path)
    newline = "\r\n" if "\r\n" in text else "\n"
    return _Doc(text.splitlines(keepends=True), newline)


def _stamp_updated(doc: _Doc, today: date) -> None:
    """Set ``updated:`` inside the frontmatter (insert it if missing)."""
    lines = doc.lines
    if not lines or lines[0].strip() != "---":
        return
    for i in range(1, len(lines)):
        s = lines[i].strip()
        if s == "---":
            lines.insert(i, f"updated: {today.isoformat()}{doc.newline}")
            return
        if re.match(r"^updated\s*:", s):
            ending = lines[i][len(lines[i].rstrip("\r\n")):] or doc.newline
            lines[i] = f"updated: {today.isoformat()}{ending}"
            return


def _write_doc(path: Path, doc: _Doc) -> None:
    """Back up, then atomically replace ``path`` with ``doc``."""
    shutil.copy2(path, path.with_name(path.name + ".bak"))
    fd, tmp = tempfile.mkstemp(prefix=".overview-", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
            fh.write("".join(doc.lines))
        os.replace(tmp, path)
    except Exception:
        Path(tmp).unlink(missing_ok=True)
        raise


def _mutate(project_id: str, fn: Callable[[_Doc, dict[str, Any]], Any], today: date | None) -> Any:
    """Re-read the file, let ``fn`` change one line, stamp ``updated``, write back."""
    ref = today or date.today()
    path = overview_path(project_id)
    with _WRITE_LOCK:
        doc = _load_doc(path)
        parsed = parse_overview("".join(doc.lines), None, ref)
        result = fn(doc, parsed)
        _stamp_updated(doc, ref)
        _write_doc(path, doc)
        return result


def toggle_item(
    project_id: str,
    item: int | str,
    expected_text: str | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """Flip one ``- [ ]`` / ``- [x]`` under ✅.

    ``item`` is the 0-based item index or the item's text. With an index plus
    ``expected_text``, the text must still match (else it is looked up by text),
    so a concurrent edit by Claude can never make us tick the wrong line.
    """
    def apply(doc: _Doc, parsed: dict[str, Any]) -> dict[str, Any]:
        items = parsed["open"]
        target = None
        if isinstance(item, int) or (isinstance(item, str) and item.isdigit() and expected_text is not None):
            idx = int(item)
            if 0 <= idx < len(items) and (expected_text is None or items[idx]["text"] == expected_text.strip()):
                target = items[idx]
        text = expected_text if expected_text is not None else (item if isinstance(item, str) else None)
        if target is None and text is not None:
            matches = [i for i in items if i["text"] == text.strip()]
            if len(matches) == 1:
                target = matches[0]
        if target is None:
            raise OverviewError("open item not found (file changed?) — reload and try again")
        n = target["line"]
        m = _CHECK_RE.match(doc.lines[n].rstrip("\r\n"))
        if not m:
            raise OverviewError("line is no longer a checkbox — reload and try again")
        ending = doc.lines[n][len(doc.lines[n].rstrip("\r\n")):]
        new_mark = " " if m.group(2) in "xX" else "x"
        doc.lines[n] = f"{m.group(1)}{new_mark}{m.group(3)}{m.group(4)}{ending}"
        return {"index": target["index"], "text": target["text"], "checked": new_mark == "x"}

    return _mutate(project_id, apply, today)


def append_update(project_id: str, text: str, now: datetime | None = None) -> dict[str, Any]:
    """Insert ``- DD.MM. HH:MM – <text>`` at the end of the 💬 section. Nothing else changes."""
    clean = " ".join((text or "").split())
    if not clean:
        raise OverviewError("update text is empty")
    ts = now or datetime.now()
    entry = f"- {ts:%d.%m. %H:%M} – {clean}"

    def apply(doc: _Doc, parsed: dict[str, Any]) -> dict[str, Any]:
        _, body, offset = _split_frontmatter("".join(doc.lines))
        sec = _sections(body, offset).get("updates")
        nl = doc.newline
        if sec is None:
            # No inbox section yet: add one at the end of the file.
            if doc.lines and not doc.lines[-1].endswith(("\n", "\r")):
                doc.lines[-1] += nl
            doc.lines.extend([nl, f"## 💬 Updates{nl}", f"{entry}{nl}"])
            return {"line": entry}
        last = sec["start"]
        for n, line in sec["lines"]:
            if line.strip():
                last = n
        if not doc.lines[last].endswith(("\n", "\r")):
            doc.lines[last] += nl
        doc.lines.insert(last + 1, f"{entry}{nl}")
        return {"line": entry}

    return _mutate(project_id, apply, ts.date())


# --------------------------------------------------------------------------- #
# Frontmatter writes: status / order (projects page drag and drop)
# --------------------------------------------------------------------------- #
def _set_frontmatter_key(doc: _Doc, key: str, value: str) -> bool:
    """Set ``key: value`` in the frontmatter (insert before the closing ``---`` if missing).

    Returns True if a line changed. Raises if the file has no frontmatter.
    """
    lines = doc.lines
    if not lines or lines[0].strip() != "---":
        raise OverviewError("_overview.md has no frontmatter")
    pattern = re.compile(rf"^{re.escape(key)}\s*:")
    for i in range(1, len(lines)):
        s = lines[i].strip()
        if s == "---":
            lines.insert(i, f"{key}: {value}{doc.newline}")
            return True
        if pattern.match(s):
            ending = lines[i][len(lines[i].rstrip("\r\n")):] or doc.newline
            new = f"{key}: {value}{ending}"
            if lines[i] == new:
                return False
            lines[i] = new
            return True
    raise OverviewError("_overview.md frontmatter is not closed")


def _clean_status(status: Any) -> str:
    value = str(status or "").strip().lower()
    if value not in STATUSES:
        raise OverviewError(f"invalid status: {status!r} (one of {', '.join(STATUSES)})")
    return value


def _clean_order(order: Any) -> int:
    value = _int_or_none(order)
    if value is None:
        raise OverviewError(f"invalid order: {order!r} (expected an integer)")
    return value


def set_meta(
    project_id: str,
    status: str | None = None,
    order: int | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """Change ``status`` and/or ``order`` in the frontmatter (+ ``updated``). Body untouched.

    Same write rules as the other writers: re-read, change only those lines,
    ``.bak`` first, atomic replace. Nothing is written if nothing changes.
    """
    fields: dict[str, str] = {}
    if status is not None:
        fields["status"] = _clean_status(status)
    if order is not None:
        fields["order"] = str(_clean_order(order))
    if not fields:
        raise OverviewError("nothing to change (status or order required)")
    path = overview_path(project_id)
    if not path.exists():
        raise OverviewError(f"{path} does not exist")
    current = parse_overview(_read_text(path))
    if all(str(current.get(k)) == v for k, v in fields.items()):
        return {"id": str(project_id), "status": current["status"], "order": current["order"], "changed": False}

    def apply(doc: _Doc, _parsed: dict[str, Any]) -> dict[str, Any]:
        for key, value in fields.items():
            _set_frontmatter_key(doc, key, value)
        return {"changed": True}

    res = _mutate(project_id, apply, today)
    logger.info("overview: %s set %s", project_id, fields)
    return {
        "id": str(project_id),
        "status": fields.get("status", current["status"]),
        "order": int(fields["order"]) if "order" in fields else current["order"],
        **res,
    }


def reorder(items: list[dict[str, Any]], today: date | None = None) -> list[dict[str, Any]]:
    """Apply one drag and drop on the projects page: ``[{id, order, status?}]``.

    Everything is validated before the first file is touched; then each
    project's ``_overview.md`` gets its own surgical frontmatter write.
    """
    if not items:
        return []
    for item in items:
        if not item.get("id"):
            raise OverviewError("reorder item without id")
        project_dir(str(item["id"]))  # FileNotFoundError for unknown projects
        _clean_order(item.get("order"))
        if item.get("status") is not None:
            _clean_status(item["status"])
    return [
        set_meta(str(i["id"]), status=i.get("status"), order=i.get("order"), today=today)
        for i in items
    ]


# --------------------------------------------------------------------------- #
# Roadmap steps (data contract A): the dashboard may set one step's status
# --------------------------------------------------------------------------- #
ROADMAP_OLD_DIR = "!old"
_ROADMAP_WRITE_ATTEMPTS = 3


def roadmap_path(project_id: str) -> Path:
    """``_roadmap.json`` of a project (``99 - System/`` first, legacy top level second)."""
    return system_file(project_dir(project_id), ROADMAP_NAME)


def _json_style(raw: str) -> tuple[int, str, str]:
    """``(indent, newline, trailing)`` of an existing JSON file, so a rewrite diffs minimally."""
    newline = "\r\n" if "\r\n" in raw else "\n"
    m = re.search(r"\n( +)\S", raw)
    indent = len(m.group(1)) if m else 2
    trailing = newline if raw.endswith(("\n", "\r")) else ""
    return indent, newline, trailing


def _roadmap_backup(path: Path, now: datetime) -> Path:
    """Copy ``path`` to ``!old/_roadmap_<YYYY-MM-DD_HHMM>.json`` next to it (never overwrite one)."""
    old_dir = path.parent / ROADMAP_OLD_DIR
    old_dir.mkdir(exist_ok=True)
    stem = f"{path.stem}_{now:%Y-%m-%d_%H%M}"
    target = old_dir / f"{stem}{path.suffix}"
    n = 2
    while target.exists():
        target = old_dir / f"{stem}-{n}{path.suffix}"
        n += 1
    shutil.copy2(path, target)
    return target


def _find_step(doc: dict[str, Any], step_id: str) -> dict[str, Any] | None:
    """The raw step dict with this id in ``steps`` or ``alternative.steps``."""
    pools = [doc.get("steps")]
    alt = doc.get("alternative")
    if isinstance(alt, dict):
        pools.append(alt.get("steps"))
    for pool in pools:
        for st in pool if isinstance(pool, list) else []:
            if isinstance(st, dict) and str(st.get("id")) == step_id:
                return st
    return None


_UNSET: Any = object()


def set_roadmap_step(
    project_id: str,
    step_id: str,
    status: str,
    status_note: Any = _UNSET,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Set one step's ``status`` (and ``status_note`` if given) in ``_roadmap.json``.

    Re-reads the file, changes only that step (plus top-level ``updated``),
    copies the old file to ``!old/`` first and replaces it atomically. Key order,
    unknown fields and the file's indent / line endings are kept. An empty
    ``status_note`` sets the field to ``null`` (only if it exists).

    Raises ``FileNotFoundError`` (unknown project / no roadmap), ``KeyError``
    (unknown step id) or ``OverviewError`` (bad status, invalid JSON).
    """
    if status not in ROADMAP_STEP_STATUSES:
        raise OverviewError(
            f"invalid status {status!r} (use one of: {', '.join(ROADMAP_STEP_STATUSES)})"
        )
    ts = now or datetime.now()
    path = roadmap_path(project_id)
    if not path.exists():
        raise FileNotFoundError(f"project {project_id} has no {ROADMAP_NAME}")
    with _WRITE_LOCK:
        for attempt in range(1, _ROADMAP_WRITE_ATTEMPTS + 1):
            raw = _read_text(path)
            try:
                doc = json.loads(raw)
            except ValueError as exc:
                raise OverviewError(f"{ROADMAP_NAME} is not valid JSON ({exc}) — fix the file first")
            if not isinstance(doc, dict):
                raise OverviewError(f"{ROADMAP_NAME}: expected a JSON object")
            step = _find_step(doc, step_id)
            if step is None:
                raise KeyError(step_id)
            previous = step.get("status")
            step["status"] = status
            if status_note is not _UNSET:
                note = "" if status_note is None else str(status_note).strip()
                if note:
                    step["status_note"] = note
                elif "status_note" in step:
                    step["status_note"] = None
            doc["updated"] = ts.date().isoformat()
            indent, newline, trailing = _json_style(raw)
            text = json.dumps(doc, ensure_ascii=False, indent=indent).replace("\n", newline) + trailing
            if _read_text(path) != raw:
                logger.warning("roadmap: %s changed during write (attempt %d) — re-applying", path, attempt)
                continue
            backup = _roadmap_backup(path, ts)
            fd, tmp = tempfile.mkstemp(prefix=".roadmap-", suffix=".tmp", dir=path.parent)
            try:
                with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
                    fh.write(text)
                os.replace(tmp, path)
            except Exception:
                Path(tmp).unlink(missing_ok=True)
                raise
            logger.info("roadmap: %s step %s %s -> %s", project_id, step_id, previous, status)
            break
        else:
            raise OverviewError(f"{ROADMAP_NAME} keeps changing on disk — try again in a moment")
    todo = _sync_step_todo(step.get("todo_id"), previous, status)
    return {"id": str(project_id), "step": step, "previous": previous, "backup": backup.name, "todo": todo}


def _sync_step_todo(todo_id: Any, previous: Any, status: str) -> dict[str, Any] | None:
    """Step done → linked to-do done; step reopened (done → open / in progress /
    blocked) → to-do open. Roadmap → to-do only, never the other way round.

    Returns ``{id, status}`` when the to-do was changed, else ``None``. A sync
    failure is logged, never raised (the roadmap write already happened).
    """
    if not todo_id:
        return None
    from modules.todos import store as todo_store  # local: keeps the overview parser import-light

    try:
        task = next((t for t in todo_store.load().get("tasks", []) if t.get("id") == todo_id), None)
        if task is None:
            return None
        if status == "done" and task.get("status") != "done":
            new = "done"
        elif status in ("open", "in_progress", "blocked") and previous == "done" and task.get("status") == "done":
            new = "open"
        else:
            return None
        todo_store.update_task(str(todo_id), {"status": new})
        return {"id": str(todo_id), "status": new}
    except Exception:  # noqa: BLE001 — never fail the step write over the to-do
        logger.exception("roadmap: could not sync to-do %s", todo_id)
        return None
