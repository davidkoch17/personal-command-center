""""Update knowledge" button: find new source files and run a knowledge push.

A knowledge push (CLAUDE.md, Datenvertrag D section 4) brings the topic notes of
``<project>/3 - Knowledge/`` up to date with new source files in the project.
This module

- lists the **pending** sources: files in the project folder (outside
  ``3 - Knowledge``, ``!old``, ``99 - System`` …) modified after the last
  knowledge push (newest dated line of ``_changelog.md``),
- builds the fixed push prompt for ``claude -p``,
- guards one run per project with a lock file in ``99 - System``,
- starts the run through the background runner, or, when ``claude`` is not
  available, queues a to-do in ``todos.json`` instead.

The run itself (:func:`run_update`) executes inside the detached background
process. Claude writes vault files with Python I/O only (vault I/O rules), so
the run is allowed Read/Glob/Grep and ``python`` via Bash, not Edit/Write.
"""
from __future__ import annotations

import json
import logging
import os
import re
import shutil
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable

from modules.knowledge import store
from modules.projects import overview

logger = logging.getLogger(__name__)

SYSTEM_DIR = "99 - System"
LOCK_NAME = ".knowledge_update.lock"
LOCK_MAX_AGE = timedelta(hours=3)
RUN_TIMEOUT_S = 3600

# Folders (any depth) never counted as sources.
EXCLUDED_DIRS = {store.KNOWLEDGE_DIR_NAME, "!old", SYSTEM_DIR, "_to_delete", ".obsidian", ".trash"}
SOURCE_EXTS = {".md", ".pdf", ".txt", ".docx", ".html", ".htm", ".csv", ".xlsx", ".pptx"}
MAX_PENDING = 200

ALLOWED_TOOLS = ["Read", "Glob", "Grep", "Bash(python:*)", "Bash(py:*)"]

_DATED_LINE_RE = re.compile(r"^\s*[-*]\s+(\d{4}-\d{2}-\d{2})\b")

# Patched in tests: is the ``claude`` CLI available for a background run?
CLAUDE_AVAILABLE: Callable[[], bool] = lambda: shutil.which("claude") is not None  # noqa: E731


class UpdateLocked(RuntimeError):
    """A knowledge update is already running for this project."""


# --------------------------------------------------------------------------- #
# Pending sources
# --------------------------------------------------------------------------- #
def last_update(kdir: Path) -> date | None:
    """Newest date on a ``- YYYY-MM-DD…`` line of ``_changelog.md`` (None if none)."""
    path = kdir / store.CHANGELOG_FILE
    if not path.is_file():
        return None
    dates = []
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        m = _DATED_LINE_RE.match(line)
        if m:
            try:
                dates.append(date.fromisoformat(m.group(1)))
            except ValueError:
                continue
    return max(dates) if dates else None


def cutoff(kdir: Path) -> datetime | None:
    """Sources modified after this moment are new.

    The changelog only carries a date. If the changelog file itself was written
    on that date, its mtime is the moment of the push (files added later that
    day still count); otherwise the whole day counts as covered.
    """
    day = last_update(kdir)
    if day is None:
        return None
    end_of_day = datetime.combine(day + timedelta(days=1), datetime.min.time())
    cl = kdir / store.CHANGELOG_FILE
    try:
        cl_mtime = datetime.fromtimestamp(cl.stat().st_mtime)
    except OSError:
        return end_of_day
    return cl_mtime if cl_mtime.date() == day else end_of_day


def _is_excluded(rel: Path) -> bool:
    for part in rel.parts[:-1]:
        if part in EXCLUDED_DIRS or part.startswith("."):
            return True
    name = rel.name
    return name.startswith(("~$", ".")) or name.startswith("_") and name.endswith(".md")


def pending(project_id: str) -> dict[str, Any]:
    """``{exists, last_update, cutoff, files: [{path, name, mtime}], running}``.

    ``path`` is relative to the vault root (for ``POST /api/system/open``),
    newest first. Raises FileNotFoundError for an unknown project.
    """
    folder = overview.project_dir(project_id)
    kdir = folder / store.KNOWLEDGE_DIR_NAME
    if not kdir.is_dir():
        return {"exists": False, "last_update": None, "cutoff": None, "files": [], "running": None}
    since = cutoff(kdir)
    since_ts = since.timestamp() if since else None
    vault = overview.VAULT_ROOT
    files: list[dict[str, Any]] = []
    for root, dirs, names in os.walk(folder):
        root_p = Path(root)
        rel_root = root_p.relative_to(folder)
        dirs[:] = [d for d in dirs if d not in EXCLUDED_DIRS and not d.startswith(".")]
        for name in names:
            rel = rel_root / name
            if Path(name).suffix.lower() not in SOURCE_EXTS or _is_excluded(rel):
                continue
            full = root_p / name
            try:
                mtime = full.stat().st_mtime
            except OSError:
                continue
            if since_ts is not None and mtime <= since_ts:
                continue
            try:
                vpath = full.relative_to(vault).as_posix()
            except ValueError:
                vpath = full.as_posix()
            files.append({
                "path": vpath,
                "rel": rel.as_posix(),
                "name": name,
                "mtime": datetime.fromtimestamp(mtime).isoformat(timespec="seconds"),
            })
    files.sort(key=lambda f: f["mtime"], reverse=True)
    lu = last_update(kdir)
    return {
        "exists": True,
        "last_update": lu.isoformat() if lu else None,
        "cutoff": since.isoformat(timespec="seconds") if since else None,
        "files": files[:MAX_PENDING],
        "total": len(files),
        "running": read_lock(project_id),
    }


# --------------------------------------------------------------------------- #
# Lock (one run per project)
# --------------------------------------------------------------------------- #
def lock_path(project_id: str) -> Path:
    return overview.project_dir(project_id) / SYSTEM_DIR / LOCK_NAME


def _pid_alive(pid: Any) -> bool:
    try:
        import psutil

        return bool(pid) and psutil.pid_exists(int(pid))
    except Exception:  # noqa: BLE001
        return True


def read_lock(project_id: str) -> dict[str, Any] | None:
    """The live lock, or None. A lock older than 3 h or whose process is gone is stale."""
    path = lock_path(project_id)
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        data = {}
    started = data.get("started_at")
    try:
        age = datetime.now() - datetime.fromisoformat(started) if started else timedelta(0)
    except ValueError:
        age = timedelta(0)
    if age > LOCK_MAX_AGE or ("pid" in data and not _pid_alive(data["pid"])):
        return None
    return data


def acquire_lock(project_id: str) -> Path:
    """Create the lock file atomically; raise :class:`UpdateLocked` if a live one exists."""
    path = lock_path(project_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        if read_lock(project_id) is not None:
            raise UpdateLocked("a knowledge update is already running for this project")
        path.unlink(missing_ok=True)  # stale
    try:
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError as exc:
        raise UpdateLocked("a knowledge update is already running for this project") from exc
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump({"started_at": datetime.now().isoformat(timespec="seconds")}, fh)
    return path


def annotate_lock(project_id: str, **fields: Any) -> None:
    """Add run_id / pid to the lock once the background process is launched."""
    path = lock_path(project_id)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        data = {}
    data.update(fields)
    path.write_text(json.dumps(data), encoding="utf-8")


def release_lock(project_id: str) -> None:
    try:
        lock_path(project_id).unlink(missing_ok=True)
    except OSError:
        logger.warning("could not remove the knowledge-update lock for %s", project_id, exc_info=True)


# --------------------------------------------------------------------------- #
# Prompt
# --------------------------------------------------------------------------- #
def build_prompt(project_id: str, files: list[dict[str, Any]], today: date | None = None) -> str:
    """Fixed knowledge-push prompt (CLAUDE.md, Datenvertrag D section 4)."""
    folder = overview.project_dir(project_id)
    kdir = folder / store.KNOWLEDGE_DIR_NAME
    day = (today or date.today()).isoformat()
    stamp = day.replace("-", "")
    listing = "\n".join(f"- {folder / f['rel']}  (modified {f['mtime']})" for f in files) or "- (none)"
    return f"""You are doing a knowledge push ("update knowledge") for the project folder
{folder}
Its knowledge base is {kdir}.

# New source files since the last push ({len(files)})
{listing}

# What to do
1. Read every new source file above (PDFs too). Skip files that turn out to be
   irrelevant for the knowledge base and say so in your final summary.
2. Read `_where_we_stand.md`, `_changelog.md` and the existing notes in `Topics/`
   (and `Hypotheses/` if present) to find where each new fact belongs.
3. Update the matching topic pages, or create a new topic page when nothing fits.
   Use the deep format (`format: deep` in the frontmatter, `## ` sections such as
   `Short version`, `What it comes down to`, `My view` last). New topics need the
   full frontmatter: type: topic, area, title (= file name), parent, takeaway,
   pinned, status: active, updated: {day}, related, tickers, sources (path relative
   to `1 - Home`).
4. Set `updated: {day}` on every note you change.
5. Rewrite `_where_we_stand.md` ("# Where we stand" + "# What to do next" with
   `- [Tag] text · [[Topic]]` lines; tags Research, Portfolio, Understand, Watch,
   Decide, Learn, Read, Listen). No to-dos there.
6. Add ONE line on top of the list in `_changelog.md`:
   `- {day}: <what changed, which pages, which sources>`.

# Hard rules
- Before changing any existing file, copy it into the `!old` folder next to it
  (for topics: `Topics/!old/<name>_bak-{stamp}.md`; create `!old` if missing).
- Write files ONLY with Python file I/O (`python -c ...` or a small script in the
  system temp folder), UTF-8, keeping the existing line endings. Never use an
  edit/write tool on these files (OneDrive sync corrupts them).
- Never change a `## My view` section: it holds only David's own words.
- Hypotheses you propose get `origin: claude-proposed` and `status: proposed`.
- Keep every frontmatter block valid YAML (quote values containing `: `).
- Link sources, do not copy them into notes. No emojis. No IBANs, account or ID numbers.
- Work only inside {folder}.

When done, reply with a short summary: pages changed, pages created, files skipped.
"""


# --------------------------------------------------------------------------- #
# Start / run
# --------------------------------------------------------------------------- #
def _project_folder_name(project_id: str) -> str:
    return overview.project_dir(project_id).name


def queue_todo(project_id: str, files: list[dict[str, Any]]) -> dict[str, Any]:
    """Fallback without ``claude``: one to-do in todos.json with the file list."""
    from modules.todos import store as todos

    n = len(files)
    notes = "Say 'update knowledge' in chat. New sources:\n" + "\n".join(f"- {f['path']}" for f in files)
    return todos.create_task({
        "title": f"Update knowledge: {n} new {'source' if n == 1 else 'sources'}",
        "project": _project_folder_name(project_id),
        "priority": 2,
        "notes": notes,
    })


def start(project_id: str, dry_run: bool = False) -> dict[str, Any]:
    """Start a knowledge push for the project.

    Returns ``{mode: "dry_run", prompt, files}``, ``{mode: "run", run_id, files}``
    or ``{mode: "todo", todo, files}``. Raises FileNotFoundError (unknown project
    or no knowledge folder), ValueError (nothing new) or UpdateLocked.
    """
    info = pending(project_id)
    if not info["exists"]:
        raise FileNotFoundError("this project has no 3 - Knowledge folder")
    files = info["files"]
    if dry_run:
        return {"mode": "dry_run", "prompt": build_prompt(project_id, files), "files": files}
    if not files:
        raise ValueError("no new sources since the last knowledge update")
    if read_lock(project_id) is not None:
        raise UpdateLocked("a knowledge update is already running for this project")

    if not CLAUDE_AVAILABLE():
        logger.warning("knowledge update %s: claude CLI not found, queued as a to-do", project_id)
        return {"mode": "todo", "todo": queue_todo(project_id, files), "files": files}

    acquire_lock(project_id)
    try:
        from modules.agents import background

        run = background.launch(
            module_path="modules.knowledge.update",
            callable_name="run_update",
            args=[project_id, [f["rel"] for f in files]],
            label=f"Knowledge update {_project_folder_name(project_id)}",
        )
    except Exception:  # noqa: BLE001 — never fail silently: fall back to a to-do
        release_lock(project_id)
        logger.exception("knowledge update %s: background launch failed, queued as a to-do", project_id)
        return {"mode": "todo", "todo": queue_todo(project_id, files), "files": files}
    annotate_lock(project_id, run_id=run["run_id"], pid=run["pid"])
    return {"mode": "run", "run_id": run["run_id"], "files": files}


def run_update(project_id: str, rel_paths: list[str]) -> str:
    """Background entry point: run the push with ``claude -p``; always releases the lock."""
    from modules.agents.claude_cli import run_claude

    try:
        folder = overview.project_dir(project_id)
        files = []
        for rel in rel_paths:
            p = folder / rel
            mtime = datetime.fromtimestamp(p.stat().st_mtime).isoformat(timespec="seconds") if p.exists() else "?"
            files.append({"rel": rel, "mtime": mtime})
        prompt = build_prompt(project_id, files)
        out = run_claude(
            prompt,
            timeout=RUN_TIMEOUT_S,
            allowed_tools=ALLOWED_TOOLS,
            add_dirs=[str(folder)],
            cwd=str(folder),
        )
        store.clear_cache()
        return out.strip()[:2000]
    finally:
        release_lock(project_id)
