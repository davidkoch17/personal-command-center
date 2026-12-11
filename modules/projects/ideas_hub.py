"""Ideas hub — the idea folders in ``1 - Projects/8 - Ideas/``.

Reads every idea; writes only: "new idea", the status (``set_status``, with a
dated reason under ``## Decision``), "Go → create project" (``promote``) and the
one-off status migration. Every write re-reads the file, copies it to the idea's
``!old/`` first and replaces it atomically.

Each idea is a folder ``<Nr> - <Name>/`` with a ``MASTER.md``. New template::

    ---
    idea: Name
    status: validating | inbox | paused | go | closed
    group: Content & Media | Services | Products & Brands | Real Assets & Operations
    waiting_for: ...     (optional: what a paused idea waits for)
    one_liner: ...
    added: YYYY-MM-DD
    updated: YYYY-MM-DD
    next_step: ...
    ---
    # Name
    ## Short version
    ## <date> - <topic>      (any number of sections, tables, ```chart blocks)
    ## Open questions
    ## Decision

Old MASTERs have no frontmatter: the status comes from a ``**Status:**`` line,
the short version from ``## TL;DR``, dates from ``**Added:**`` /
``**Last reviewed:**``, the next step from ``## Next step``. Chart blocks point
at ``Data/<x>.chart.json`` inside the idea folder.

Parsing never raises; a broken MASTER yields an idea with empty fields.
"""
from __future__ import annotations

import json
import logging
import os
import re
import shutil
import tempfile
import threading
from datetime import date, datetime
from pathlib import Path
from typing import Any

from core.config import IDEA_GROUP_OTHER, IDEA_GROUPS, IDEAS_PATH, VAULT_PATH
from modules.projects.overview import _group_key, load_frontmatter

logger = logging.getLogger(__name__)

# Patched in tests to point at a temporary ideas folder.
IDEAS_ROOT: Path = IDEAS_PATH
VAULT_ROOT: Path = VAULT_PATH

MASTER_NAME = "MASTER.md"
STATUSES = ("validating", "inbox", "paused", "go", "closed")  # display order on /ideas
STATUS_LABELS = {"validating": "Validating", "inbox": "Inbox", "paused": "Paused", "go": "Go", "closed": "Closed"}
# Old values still read from older files; writes always use ``STATUSES``.
STATUS_ALIASES = {"exploring": "validating", "parked": "paused", "killed": "closed"}
REASON_REQUIRED = {"paused", "go", "closed"}
OLD_DIR = "!old"
SYSTEM_DIR = "99 - System"
OVERVIEW_NAME = "_overview.md"
PROJECT_GROUP_FOR_PROMOTE = "Capital · Business"
_WRITE_LOCK = threading.Lock()
SKIP_DIRS = {"!old", "99 - System", "Others"}
_SKIP_FILE_DIRS = {"!old", "Data", "__pycache__"}
_FOLDER_RE = re.compile(r"^(\d+)\s+-\s+(.+)$")
_STATUS_LINE_RE = re.compile(r"^\s*\*\*Status:?\*\*:?\s*(.+)$", re.IGNORECASE)
_FIELD_LINE_RE = re.compile(r"^\s*\*\*(Added|Last reviewed|Updated):?\*\*:?\s*(\d{4}-\d{2}-\d{2})", re.IGNORECASE)
_PROJECT_LINK_RE = re.compile(r"\[\[\s*1 - Projects/(\d+)\s+-\s+([^\]|#/]+)")
_IMAGE_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"}


class IdeasError(ValueError):
    """Invalid request (shown to the user as a 400)."""


# --------------------------------------------------------------------------- #
# Parsing
# --------------------------------------------------------------------------- #
def _split_frontmatter(text: str) -> tuple[dict[str, Any], str]:
    lines = text.splitlines()
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() == "---":
                return load_frontmatter(lines[1:i]), "\n".join(lines[i + 1:])
    return {}, text


def _sections(body: str) -> list[dict[str, str]]:
    """Every ``## `` section in file order (``###`` stays inside); code fences respected."""
    out: list[dict[str, str]] = []
    current: dict[str, Any] | None = None
    in_fence = False
    for line in body.splitlines():
        if line.lstrip().startswith("```"):
            in_fence = not in_fence
        if not in_fence and line.startswith("## "):
            current = {"title": line[3:].strip(), "lines": []}
            out.append(current)
        elif current is not None:
            current["lines"].append(line)
    return [{"title": s["title"], "md": "\n".join(s["lines"]).strip()} for s in out]


def _h1(body: str) -> str | None:
    for line in body.splitlines():
        if line.startswith("# "):
            return re.sub(r"^MASTER\s*[—–-]\s*", "", line[2:].strip()) or None
    return None


def _iso(value: Any) -> str | None:
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    text = str(value).strip() if value is not None else ""
    return text[:10] if re.match(r"^\d{4}-\d{2}-\d{2}", text) else None


def _str(value: Any) -> str | None:
    text = str(value).strip() if value is not None else ""
    return text or None


def status_from_text(text: str | None) -> str:
    """Map a status value or free text (old ``**Status:**`` line) to one of ``STATUSES``.

    Old values are aliased (exploring → validating, parked → paused, killed → closed).
    """
    t = (text or "").strip().lower()
    if not t:
        return "inbox"
    if t in STATUSES:
        return t
    if t in STATUS_ALIASES:
        return STATUS_ALIASES[t]
    if re.search(r"\b(clos|kill|drop)", t):
        return "closed"
    if "pause" in t or "park" in t:
        return "paused"
    if re.search(r"\b(go|pursue|pursued)\b", t):
        return "go"
    if "explor" in t or "validat" in t:
        return "validating"
    return "inbox"


def normalize_idea_group(value: Any) -> str:
    """Canonical name from ``IDEA_GROUPS`` for a frontmatter ``group`` (case and
    separators ignored); ``IDEA_GROUP_OTHER`` when missing or unknown."""
    key = _group_key(str(value)) if value is not None else ""
    for name in IDEA_GROUPS:
        if key and _group_key(name) == key:
            return name
    return IDEA_GROUP_OTHER


def idea_group_index(group: str) -> int:
    """Position of a group block on /ideas (Other last)."""
    return IDEA_GROUPS.index(group) if group in IDEA_GROUPS else len(IDEA_GROUPS)


def _section(sections: list[dict[str, str]], *names: str) -> dict[str, str] | None:
    want = {n.lower() for n in names}
    for s in sections:
        if s["title"].strip().lower() in want:
            return s
    return None


def _first_line(md: str) -> str | None:
    for line in md.splitlines():
        line = re.sub(r"^\s*([-*]|\d+\.)\s+", "", line).strip()
        if line:
            return line
    return None


def project_link(decision_md: str) -> dict[str, str] | None:
    """``[[1 - Projects/<Nr> - Name...]]`` in ``## Decision`` → ``{id, name, to}``."""
    m = _PROJECT_LINK_RE.search(decision_md or "")
    if not m:
        return None
    pid = str(int(m.group(1)))
    return {"id": pid, "name": m.group(2).strip(), "to": f"/projects/{pid}"}


def parse_master(text: str) -> dict[str, Any]:
    """Parse a MASTER.md (new template or old free form). Never raises."""
    meta, body = _split_frontmatter(text or "")
    sections = _sections(body)
    head = body.split("\n## ", 1)[0]  # lines between the H1 and the first section

    status_raw = _str(meta.get("status"))
    if status_raw is None:
        for line in head.splitlines():
            m = _STATUS_LINE_RE.match(line)
            if m:
                status_raw = m.group(1).strip()
                break
    old_dates: dict[str, str] = {}
    for line in head.splitlines():
        m = _FIELD_LINE_RE.match(line)
        if m:
            old_dates[m.group(1).lower()] = m.group(2)

    short = _section(sections, "Short version") or _section(sections, "TL;DR", "TLDR")
    next_sec = _section(sections, "Next step", "Next steps")
    decision = _section(sections, "Decision")
    status = status_from_text(status_raw)
    group = normalize_idea_group(meta.get("group"))
    return {
        "name": _str(meta.get("idea")) or _h1(body),
        "status": status,
        "status_raw": status_raw,
        "group": group,
        "group_raw": _str(meta.get("group")),
        "group_index": idea_group_index(group),
        "one_liner": _str(meta.get("one_liner")),
        "added": _iso(meta.get("added")) or old_dates.get("added"),
        "updated": _iso(meta.get("updated")) or old_dates.get("last reviewed") or old_dates.get("updated"),
        "next_step": _str(meta.get("next_step")) or (_first_line(next_sec["md"]) if next_sec else None),
        "waiting_for": _str(meta.get("waiting_for")),
        "short_version": short["md"] if short else None,
        "sections": sections,
        "decision_md": decision["md"] if decision else None,
        "project_link": project_link(decision["md"]) if decision and status == "go" else None,
        "has_frontmatter": bool(meta),
    }


# --------------------------------------------------------------------------- #
# Folders and files
# --------------------------------------------------------------------------- #
def _vault_rel(p: Path) -> str:
    try:
        return p.relative_to(VAULT_ROOT).as_posix()
    except ValueError:
        return str(p)


def _idea_dirs() -> list[Path]:
    if not IDEAS_ROOT.is_dir():
        return []
    dirs = [
        d for d in IDEAS_ROOT.iterdir()
        if d.is_dir() and d.name not in SKIP_DIRS and not d.name.startswith((".", "_"))
    ]

    def key(d: Path) -> tuple[int, str]:
        m = _FOLDER_RE.match(d.name)
        return (int(m.group(1)) if m else 10**6, d.name.lower())

    return sorted(dirs, key=key)


def _folder_name(folder: Path) -> str:
    m = _FOLDER_RE.match(folder.name)
    return m.group(2) if m else folder.name


def idea_files(folder: Path) -> list[dict[str, Any]]:
    """Files of an idea except MASTER.md and ``_*`` system files (validator state):
    top level + one level of subfolders (not ``!old`` / ``Data``), newest first. Shape matches the knowledge file cards."""
    out: list[dict[str, Any]] = []
    candidates = list(folder.iterdir())
    for sub in [c for c in candidates if c.is_dir() and c.name not in _SKIP_FILE_DIRS and not c.name.startswith(".")]:
        candidates.extend(sub.iterdir())
    for f in candidates:
        if not f.is_file() or f.name == MASTER_NAME or f.name.startswith((".", "~$", "_")):
            continue
        if f.name.lower() in {"desktop.ini", "thumbs.db"} or f.suffix in {".bak", ".tmp"}:
            continue
        rel_folder = f.parent.relative_to(folder).as_posix()
        stat = f.stat()
        out.append({
            "label": f.name,
            "name": f.name,
            "path": _vault_rel(f),
            "url": None,
            "folder": None if rel_folder == "." else rel_folder,
            "exists": True,
            "kind": f.suffix.lstrip(".").lower() or "file",
            "type": f.suffix.lstrip(".").lower() or "file",
            "size": stat.st_size,
            "mtime": datetime.fromtimestamp(stat.st_mtime).isoformat(timespec="seconds"),
        })
    return sorted(out, key=lambda x: x["mtime"], reverse=True)


def _read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        return ""
    except (OSError, UnicodeDecodeError):
        logger.warning("could not read %s", path, exc_info=True)
        return ""


def _idea(folder: Path, full: bool) -> dict[str, Any]:
    master = folder / MASTER_NAME
    text = _read(master)
    parsed = parse_master(text)
    files = idea_files(folder)
    updated = parsed["updated"]
    if updated is None and master.exists():
        updated = date.fromtimestamp(master.stat().st_mtime).isoformat()
    out: dict[str, Any] = {
        "folder": folder.name,
        "name": parsed["name"] or _folder_name(folder),
        "status": parsed["status"],
        "status_raw": parsed["status_raw"],
        "group": parsed["group"],
        "group_index": parsed["group_index"],
        "one_liner": parsed["one_liner"],
        "added": parsed["added"],
        "updated": updated,
        "next_step": parsed["next_step"],
        "waiting_for": parsed["waiting_for"],
        "short_version": parsed["short_version"],
        "sections": [{"title": s["title"]} for s in parsed["sections"]],
        "project_link": parsed["project_link"],
        "has_master": master.exists(),
        "has_frontmatter": parsed["has_frontmatter"],
        "master_path": _vault_rel(master),
        "files": files,
    }
    if full:
        out["content"] = text
        out["body"] = _split_frontmatter(text)[1]
        out["sections"] = parsed["sections"]
    return out


def list_ideas() -> list[dict[str, Any]]:
    """Every idea folder (summary, no MASTER body)."""
    out = []
    for folder in _idea_dirs():
        try:
            out.append(_idea(folder, full=False))
        except Exception:  # one broken idea must not take down the list
            logger.warning("could not read idea %s", folder.name, exc_info=True)
    return out


def idea_dir(folder_name: str) -> Path:
    """Folder of one idea; ``FileNotFoundError`` for unknown or unsafe names."""
    if not folder_name or "/" in folder_name or "\\" in folder_name or ".." in folder_name:
        raise FileNotFoundError(folder_name)
    for d in _idea_dirs():
        if d.name == folder_name:
            return d
    raise FileNotFoundError(folder_name)


def read_idea(folder_name: str) -> dict[str, Any]:
    """One idea with the full MASTER.md (``content``, ``body``, ``sections`` with md)."""
    return _idea(idea_dir(folder_name), full=True)


def idea_file(folder_name: str, rel: str, *, json_only: bool = False) -> Path:
    """A file inside an idea folder (for chart data / images). ``IdeasError`` for unsafe paths."""
    folder = idea_dir(folder_name)
    rel = (rel or "").replace("\\", "/").strip()
    if not rel or rel.startswith("/") or ".." in rel.split("/") or re.match(r"^[a-zA-Z]:", rel):
        raise IdeasError("path must be relative to the idea folder")
    target = (folder / rel).resolve()
    try:
        target.relative_to(folder.resolve())
    except ValueError as exc:
        raise IdeasError("path must stay inside the idea folder") from exc
    if json_only and target.suffix.lower() != ".json":
        raise IdeasError("only .json files")
    if not json_only and target.suffix.lower() not in _IMAGE_EXT:
        raise IdeasError("only image files")
    if not target.is_file():
        raise FileNotFoundError(rel)
    return target


def read_data(folder_name: str, rel: str) -> Any:
    """Parsed JSON (``Data/<x>.chart.json``) from an idea folder; ``ValueError`` when invalid."""
    path = idea_file(folder_name, rel, json_only=True)
    with path.open("r", encoding="utf-8-sig") as fh:
        return json.load(fh)


# --------------------------------------------------------------------------- #
# New idea
# --------------------------------------------------------------------------- #
TEMPLATE = """---
idea: {idea}
status: inbox
group: {group}
one_liner: {one_liner}
added: {today}
updated: {today}
next_step: {next_step}
---
# {name}

## Short version

## Open questions

## Decision
"""


def _yaml_scalar(text: str) -> str:
    """A one-line YAML value (quoted only when needed)."""
    text = " ".join(text.split())
    if not text:
        return '""'
    return json.dumps(text, ensure_ascii=False) if re.search(r"[:#\[\]{},&*!|>'\"%@`]", text) or text[0] in "-?" else text


def create_idea(
    name: str, one_liner: str = "", next_step: str = "", today: date | None = None, group: str | None = None,
) -> dict[str, Any]:
    """Create ``<next Nr> - <Name>/MASTER.md`` from the template (status ``inbox``,
    ``group`` from ``IDEA_GROUPS``; anything else is written as ``Other``)."""
    clean = " ".join((name or "").split())
    clean = re.sub(r'[<>:"/\\|?*]', "", clean).strip(" .")
    if not clean:
        raise IdeasError("Idea name is required.")
    for d in _idea_dirs():
        if _folder_name(d).lower() == clean.lower():
            raise IdeasError(f"An idea called {clean!r} already exists ({d.name}).")
    numbers = [int(m.group(1)) for d in (IDEAS_ROOT.iterdir() if IDEAS_ROOT.is_dir() else [])
               if d.is_dir() and (m := _FOLDER_RE.match(d.name)) and d.name not in SKIP_DIRS]
    nr = max(numbers, default=0) + 1
    folder = IDEAS_ROOT / f"{nr} - {clean}"
    folder.mkdir(parents=True, exist_ok=False)
    text = TEMPLATE.format(
        idea=_yaml_scalar(clean),
        name=clean,
        one_liner=_yaml_scalar(one_liner),
        next_step=_yaml_scalar(next_step),
        group=normalize_idea_group(group),  # fixed list, plain YAML like the existing files
        today=(today or date.today()).isoformat(),
    )
    _atomic_write(folder / MASTER_NAME, text)
    logger.info("new idea created: %s", folder.name)
    return read_idea(folder.name)


# --------------------------------------------------------------------------- #
# Writing helpers
# --------------------------------------------------------------------------- #
def _atomic_write(path: Path, text: str) -> None:
    """Write ``text`` as UTF-8 via a temp file in the same folder + ``os.replace``."""
    fd, tmp = tempfile.mkstemp(prefix=".ideas-", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
            fh.write(text)
        os.replace(tmp, path)
    except Exception:
        Path(tmp).unlink(missing_ok=True)
        raise


def _backup_master(folder: Path, now: datetime | None = None) -> Path:
    """Copy MASTER.md to ``<idea>/!old/MASTER_<YYYYMMDD-HHMM>.md`` (``-2``, … in the same minute)."""
    old = folder / OLD_DIR
    old.mkdir(exist_ok=True)
    stamp = (now or datetime.now()).strftime("%Y%m%d-%H%M")
    target = old / f"MASTER_{stamp}.md"
    n = 2
    while target.exists():
        target = old / f"MASTER_{stamp}-{n}.md"
        n += 1
    shutil.copy2(folder / MASTER_NAME, target)
    return target


def _read_raw(path: Path) -> str:
    """File text exactly as stored (BOM dropped, line endings kept)."""
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        return fh.read()


def _frontmatter_bounds(lines: list[str]) -> tuple[int, int] | None:
    """``(start, end)`` line indexes of the opening and closing ``---``, or ``None``."""
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() == "---":
                return 0, i
    return None


def _set_fm_key(lines: list[str], end: int, key: str, value: str, nl: str) -> int:
    """Set ``key: value`` inside the frontmatter (lines ``1..end-1``); insert it before
    the closing ``---`` when missing. Returns the new index of the closing line."""
    pattern = re.compile(rf"^{re.escape(key)}\s*:")
    for i in range(1, end):
        if pattern.match(lines[i]):
            lines[i] = f"{key}: {value}{nl}"
            return end
    lines.insert(end, f"{key}: {value}{nl}")
    return end + 1


def _decision_insert(lines: list[str], new_line: str, nl: str) -> None:
    """Append ``new_line`` at the end of ``## Decision`` (after its last non-blank
    line); add the section at the end of the file when it is missing."""
    in_fence = False
    start = None
    end = len(lines)
    for i, line in enumerate(lines):
        if line.lstrip().startswith("```"):
            in_fence = not in_fence
        if in_fence or not line.startswith("## "):
            continue
        if start is not None:
            end = i
            break
        if line[3:].strip().lower() == "decision":
            start = i
    if lines and not lines[-1].endswith(("\n", "\r")):
        lines[-1] += nl
    if start is None:
        if lines and lines[-1].strip():
            lines.append(nl)
        lines.extend([f"## Decision{nl}", f"{new_line}{nl}"])
        return
    last = start
    for i in range(start + 1, end):
        if lines[i].strip():
            last = i
    lines.insert(last + 1, f"{new_line}{nl}")


def _rewrite_master(
    folder: Path,
    *,
    status: str | None = None,
    updated: date | None = None,
    decision_line: str | None = None,
    now: datetime | None = None,
) -> None:
    """Re-read MASTER.md, back it up to ``!old/``, change only the given frontmatter
    keys (+ one ``## Decision`` line) and replace the file atomically. A file without
    frontmatter gets one built from its parsed fields."""
    path = folder / MASTER_NAME
    if not path.is_file():
        raise IdeasError(f"{folder.name} has no MASTER.md")
    text = _read_raw(path)
    nl = "\r\n" if "\r\n" in text else "\n"
    lines = text.splitlines(keepends=True)
    bounds = _frontmatter_bounds(lines)
    if bounds is None:
        p = parse_master(text)
        fm = [f"---{nl}"]
        for key, value in (("idea", p["name"] or _folder_name(folder)), ("status", p["status"]),
                           ("group", p["group_raw"]), ("one_liner", p["one_liner"]), ("added", p["added"]),
                           ("updated", p["updated"]), ("next_step", p["next_step"])):
            if value:
                fm.append(f"{key}: {_yaml_scalar(str(value))}{nl}")
        fm.append(f"---{nl}")
        lines = fm + lines
        bounds = (0, len(fm) - 1)
    end = bounds[1]
    if status is not None:
        end = _set_fm_key(lines, end, "status", status, nl)
    if updated is not None:
        end = _set_fm_key(lines, end, "updated", updated.isoformat(), nl)
    if decision_line:
        body = lines[end + 1:]
        _decision_insert(body, decision_line, nl)
        lines = lines[:end + 1] + body
    _backup_master(folder, now)
    _atomic_write(path, "".join(lines))


# --------------------------------------------------------------------------- #
# Status change
# --------------------------------------------------------------------------- #
def set_status(
    folder_name: str, status: str, reason: str | None = None, today: date | None = None, now: datetime | None = None,
) -> dict[str, Any]:
    """Set an idea's ``status`` (+ ``updated``). Paused / Go / Closed need a reason,
    which is appended as ``- YYYY-MM-DD - <Label>: <reason>`` under ``## Decision``."""
    status = (status or "").strip().lower()
    if status not in STATUSES:
        raise IdeasError(f"unknown status {status!r} (use one of: {', '.join(STATUSES)})")
    why = " ".join((reason or "").split())
    if status in REASON_REQUIRED and not why:
        raise IdeasError(f"a reason is required for {STATUS_LABELS[status]}")
    folder = idea_dir(folder_name)
    ref = today or date.today()
    line = f"- {ref.isoformat()} - {STATUS_LABELS[status]}: {why}" if why else None
    with _WRITE_LOCK:
        _rewrite_master(folder, status=status, updated=ref, decision_line=line, now=now)
    logger.info("idea %s set to %s", folder.name, status)
    return _idea(folder, full=False)


# --------------------------------------------------------------------------- #
# Go -> create project
# --------------------------------------------------------------------------- #
PROMOTE_MANUAL_STEPS = [
    "Add the project to 99 - System/Project_Index.md",
    "claude.ai: create a project with the same name and paste _claude_project_instructions.md (below the line)",
    "Fill the remaining {{PLACEHOLDERS}} (goal, subfolders, style) in the new 99 - System files",
    "Add the first to-dos with the new project folder name",
]
_PLACEHOLDER_RE = re.compile(r"\{\{[^}]*\}\}")
_TEMPLATE_COMMENT_RE = re.compile(r"<!-- Template\..*?-->\r?\n?", re.DOTALL)


class PromoteConflict(Exception):
    """The project folder already exists (shown as a 409)."""


def _templates_dir() -> Path:
    return VAULT_ROOT / SYSTEM_DIR / "Templates" / "Project"


def _fill_template(text: str, values: dict[str, str]) -> str:
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", value)
    # The "Template. Replace every {{PLACEHOLDER}}" comment goes once nothing is left to fill.
    without_comment = _TEMPLATE_COMMENT_RE.sub("", text, count=1)
    return without_comment if not _PLACEHOLDER_RE.search(without_comment) else text


def promote(folder_name: str, today: date | None = None, now: datetime | None = None) -> dict[str, Any]:
    """Create ``1 - Projects/<next Nr> - <Name>/99 - System/`` from the project templates
    (Cross_Project_Protocol "Set up a new project" steps 1-2) for a ``go`` idea and link
    it under the idea's ``## Decision``. Never overwrites (``PromoteConflict``)."""
    folder = idea_dir(folder_name)
    parsed = parse_master(_read(folder / MASTER_NAME))
    if parsed["status"] != "go":
        raise IdeasError("only ideas with status Go can become a project")
    if parsed["project_link"]:
        raise PromoteConflict(f"this idea already links project {parsed['project_link']['name']}")
    name = re.sub(r'[<>:"/\\|?*]', "", " ".join((parsed["name"] or _folder_name(folder)).split())).strip(" .")
    templates = _templates_dir()
    if not templates.is_dir():
        raise IdeasError(f"project templates not found ({_vault_rel(templates)})")
    projects_root = IDEAS_ROOT.parent
    numbers: list[int] = []
    for d in projects_root.iterdir():
        m = _FOLDER_RE.match(d.name)
        if d.is_dir() and m:
            numbers.append(int(m.group(1)))
            if m.group(2).strip().lower() == name.lower():
                raise PromoteConflict(f"a project called {name!r} already exists ({d.name})")
    nr = max(numbers, default=0) + 1
    project_folder = f"{nr} - {name}"
    target = projects_root / project_folder
    ref = today or date.today()
    values = {
        "PROJECT_NAME": name,
        "FOLDER": project_folder,
        "DATE": ref.isoformat(),
        "DESCRIPTION": parsed["one_liner"] or "",
        "CREATED": f"created from the idea `8 - Ideas/{folder.name}` (Go)",
        "SETUP – 3 to 6 lines from _overview.md": (
            f"- Created from the idea `8 - Ideas/{folder.name}` (status Go) on {ref.isoformat()}.\n"
            "- Background, decision and files: the idea's MASTER.md."),
    }
    with _WRITE_LOCK:
        try:
            target.mkdir(exist_ok=False)
        except FileExistsError as exc:
            raise PromoteConflict(f"{project_folder} already exists") from exc
        (target / SYSTEM_DIR).mkdir()
        for tpl in sorted(templates.glob("*.template.md")):
            text = _fill_template(_read_raw(tpl), values)
            if tpl.name == "_overview.template.md":
                text = re.sub(r"^(status:.*)$", rf"\1\ngroup: {PROJECT_GROUP_FOR_PROMOTE}", text, count=1, flags=re.M)
                text = text.replace("**DD.MM.**", f"**{ref.strftime('%d.%m.')}**")
            _atomic_write(target / SYSTEM_DIR / tpl.name.replace(".template", ""), text)
        link = f"[[1 - Projects/{project_folder}/{SYSTEM_DIR}/_overview|{project_folder}]]"
        _rewrite_master(folder, updated=ref, decision_line=f"- {ref.isoformat()} - Project: {link}", now=now)
    logger.info("idea %s promoted to project %s", folder.name, project_folder)
    return {
        "id": str(nr),
        "folder": project_folder,
        "to": f"/projects/{nr}",
        "path": _vault_rel(target),
        "manual_steps": PROMOTE_MANUAL_STEPS,
        "idea": _idea(folder, full=False),
    }


# --------------------------------------------------------------------------- #
# Pipeline overview (8 - Ideas/99 - System/_overview.md)
# --------------------------------------------------------------------------- #
def read_overview() -> dict[str, Any]:
    """``{updated, next_action, status_md}`` of the Ideas project overview
    (``99 - System/_overview.md``, top level as fallback). Never raises."""
    empty: dict[str, Any] = {"updated": None, "next_action": None, "status_md": None}
    try:
        path = IDEAS_ROOT / SYSTEM_DIR / OVERVIEW_NAME
        if not path.is_file():
            path = IDEAS_ROOT / OVERVIEW_NAME
        text = _read(path)
        if not text:
            return empty
        meta, body = _split_frontmatter(text)
        status = next((s for s in _sections(body) if "status" in s["title"].lower()), None)
        status_md = None
        if status:
            kept: list[str] = []
            for line in status["md"].splitlines():
                if line.strip() == "---":
                    break
                kept.append(line)
            status_md = "\n".join(kept).strip() or None
        return {"updated": _iso(meta.get("updated")), "next_action": _str(meta.get("next_action")),
                "status_md": status_md}
    except Exception:
        logger.warning("could not read the ideas overview", exc_info=True)
        return empty


# --------------------------------------------------------------------------- #
# One-off migration of old status values
# --------------------------------------------------------------------------- #
def migrate_statuses(apply: bool = False, now: datetime | None = None) -> list[dict[str, str]]:
    """Old frontmatter statuses (exploring / parked / killed) → new ones. Dry run by
    default; with ``apply`` each MASTER.md is copied to ``!old/`` and only the
    ``status`` line changes. Returns ``[{folder, old, new}]``."""
    changes: list[dict[str, str]] = []
    for folder in _idea_dirs():
        path = folder / MASTER_NAME
        if not path.is_file():
            continue
        text = _read_raw(path)
        lines = text.splitlines(keepends=True)
        bounds = _frontmatter_bounds(lines)
        if bounds is None:
            continue
        for i in range(1, bounds[1]):
            m = re.match(r"^status\s*:\s*['\"]?([^'\"\r\n]*?)['\"]?\s*$", lines[i].rstrip("\r\n"))
            if m and m.group(1).strip().lower() in STATUS_ALIASES:
                old = m.group(1).strip()
                new = STATUS_ALIASES[old.lower()]
                changes.append({"folder": folder.name, "old": old, "new": new})
                if apply:
                    nl = "\r\n" if lines[i].endswith("\r\n") else "\n"
                    lines[i] = f"status: {new}{nl}"
                    with _WRITE_LOCK:
                        _backup_master(folder, now)
                        _atomic_write(path, "".join(lines))
                break
    return changes
