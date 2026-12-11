"""Projects API.

Primary surface (Nov 2026): project overviews fed by each folder's ``_overview.md``
(``modules.projects.overview``) — ``GET ""``, ``GET /{id}``, ``POST /{id}/toggle``,
``POST /{id}/update``.

Legacy surface (kept so Ideas / venture agents / Money-tax picker keep working,
no longer shown on the Projects page): ``GET /legacy`` (Project_Index cards),
``GET /{id}/workspace`` (README workspace), log / next-step / agents / runs.
"""
from __future__ import annotations

import re
from typing import Any
from datetime import date, datetime
from pathlib import Path
from modules.projects.sysfiles import system_file

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from backend.models.schemas import (
    ProjectCard, ProjectLogEntry, ProjectNextStepToggleRequest, ProjectCreateRequest,
    BriefingCard,
)
from core import vault, markdown
from core.config import PROJECT_INDEX_FILE, VAULT_PATH, get_logger
from modules.agents import background
from modules.captures import db as captures_db
from modules.knowledge import store as knowledge_store
from modules.knowledge import update as knowledge_update
from modules.projects import agents, handover, overview, workspace
from modules.todos import store as todo_store
from modules.time import stats as time_stats

router = APIRouter()
logger = get_logger(__name__)

_FLOW_RE = re.compile(r"\*\*Type:\*\*\s*Flow\s*([AB])", re.IGNORECASE)

# The four Projects-pillar cards (spec § e) map to the project-tag labels the
# voice classifier writes onto tasks. Only these projects show a live task count.
PILLAR_TASK_LABELS = {
    "02": "K&E",
    "03": "Ulli/Acebuche",
    "05": "Personal Brand",
    "06": "Immos",
}

BRIEFINGS_DIR = VAULT_PATH / "1 - Projects" / "5 - Personal Admin" / "5 - Routines" / "2 - Briefings"


def _phase(status_text: str) -> str | None:
    """Derive a short phase label from the index ``**Status:**`` line.

    Prefers the parenthetical qualifier (e.g. ``Active (Dossier-Optimierung —
    endphase)`` -> ``Dossier-Optimierung — endphase``); else the clause before
    the first dash; else the trimmed status text. None if there is no status.
    """
    text = (status_text or "").strip()
    if not text:
        return None
    m = re.search(r"\(([^)]+)\)", text)
    if m:
        return m.group(1).strip()
    head = re.split(r"\s+[—-]\s+", text)[0].strip()
    return head or text[:60]


def _parse_flow(readme: str) -> str | None:
    """Read the ``**Type:** Flow A/B`` line a created project's README carries."""
    m = _FLOW_RE.search(readme or "")
    return m.group(1).upper() if m else None

_STATUS_MAP = {
    "ON TRACK": "on_track",
    "NEEDS ATTENTION": "needs_attention",
    "AT RISK": "at_risk",
    "DONE": "done",
}


def _status_key(proj: dict) -> str:
    label, _ = markdown.status_display(proj)
    return _STATUS_MAP.get(label, "unknown")


def _parse_date(s: str | None) -> date | None:
    if not s:
        return None
    try:
        return date.fromisoformat(s.strip())
    except (ValueError, AttributeError):
        return None


def _big_milestone(milestones: list[dict]) -> dict | None:
    """Soonest upcoming dated milestone, else the most recent past, else first."""
    if not milestones:
        return None
    dated = [(m, _parse_date(m.get("date"))) for m in milestones]
    dated = [(m, d) for m, d in dated if d is not None]
    if dated:
        today = date.today()
        upcoming = sorted([(m, d) for m, d in dated if d >= today], key=lambda x: x[1])
        if upcoming:
            return upcoming[0][0]
        return sorted(dated, key=lambda x: x[1])[-1][0]
    return milestones[0]


def _file_info(p: Path) -> dict:
    exists = p.exists()
    return {
        "path": str(p),
        "name": p.name,
        "mtime": datetime.fromtimestamp(p.stat().st_mtime).isoformat() if exists else None,
        "exists": exists,
    }


def _projects() -> list[dict]:
    return markdown.parse_projects(vault.read_md(PROJECT_INDEX_FILE))


class OverviewToggleRequest(BaseModel):
    """Which ✅ item to flip: its index plus its text (guards against concurrent edits)."""
    index: int | None = None
    text: str | None = None


class OverviewUpdateRequest(BaseModel):
    text: str


class RoadmapStepRequest(BaseModel):
    """New status of one ``_roadmap.json`` step; ``status_note`` only if sent ("" clears it)."""
    status: str
    status_note: str | None = None


class ProjectMetaRequest(BaseModel):
    """Frontmatter fields the projects page may change."""
    status: str | None = None
    order: int | None = None


class ProjectReorderItem(BaseModel):
    id: str
    order: int
    status: str | None = None


class HandoverEntryRequest(BaseModel):
    """A note for ``_handover.md``; ``to`` defaults to this project's own name."""
    text: str
    to: str | None = None
    topic: str | None = None
    sender: str = "David"


@router.get("")
def list_project_overviews() -> list[dict]:
    """Project cards from every ``_overview.md`` (review due → active → waiting → paused).

    Each card also carries ``todo_open`` / ``todo_session``: not-done tasks in
    ``todos.json`` with this project, and how many of them are in the session.
    """
    cards = overview.list_projects()
    try:
        counts = todo_store.counts_by_project()
    except Exception:  # a broken todos.json must not take down the projects grid
        logger.warning("could not count to-dos per project", exc_info=True)
        counts = {}
    try:
        time_hours = time_stats.hours_by_project()
    except Exception:  # a broken time_log.json must not take down the projects grid
        logger.warning("could not read time per project", exc_info=True)
        time_hours = {}
    for card in cards:
        c = counts.get(card["folder"], {})
        card["todo_open"] = c.get("open", 0)
        card["todo_session"] = c.get("session", 0)
        card["todo_waiting"] = c.get("waiting", 0)
        card["todo_later"] = c.get("later", 0)
        t = time_hours.get(card["folder"], {})
        card["time_week_h"] = t.get("week_h", 0.0)
        card["time_month_h"] = t.get("month_h", 0.0)
        try:
            card["handover_latest"] = handover.latest(card["id"])
        except Exception:
            logger.warning("could not read handover of %s", card["folder"], exc_info=True)
            card["handover_latest"] = None
    return cards


@router.post("/reorder")
def reorder_projects(items: list[ProjectReorderItem]) -> dict:
    """One drag and drop: new ``order`` (and ``status`` when moved to another section)."""
    try:
        return {"updated": overview.reorder([i.model_dump(exclude_none=True) for i in items])}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except overview.OverviewError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/handovers/inbox")
def handover_inbox(to: str = "Personal Admin", days: int = 14) -> dict:
    """Handover entries from all projects addressed ``→ <to>`` in the last ``days`` days."""
    return {"to": to, "days": days, "entries": handover.inbox(to, days)}


@router.get("/legacy")
def list_projects() -> list[ProjectCard]:
    """Project cards with status, big milestone, next step, and pillar enrichment.

    Pillar enrichment (Phase E): a short phase label, the count + newest of the
    project's open captures-DB tasks, and the project's last-activity timestamp.
    """
    tasks_by_project = captures_db.open_tasks_by_project()
    cards: list[ProjectCard] = []
    for proj in _projects():
        pid = proj["id"]
        try:
            root = workspace.project_root(pid)
            readme = vault.read_md(system_file(root, "README.md"))
        except FileNotFoundError:
            readme = ""
        milestones = workspace.parse_milestones(readme)
        steps = workspace.parse_next_steps(readme)
        open_steps = [s for s in steps if not s["checked"]]
        big = _big_milestone(milestones)
        label = PILLAR_TASK_LABELS.get(pid)
        open_tasks = tasks_by_project.get(label, []) if label else []
        try:
            activity = workspace.last_activity(pid) if _root_ok(pid) else None
        except OSError:
            activity = None
        cards.append(ProjectCard(
            id=pid,
            name=proj["name"].replace("_", " "),
            status=_status_key(proj),
            status_emoji=proj.get("status_emoji") or "",
            status_text=proj.get("status_text") or "",
            big_milestone=big["text"] if big else None,
            big_milestone_date=_parse_date(big.get("date")) if big else None,
            next_step=(open_steps[0]["text"] if open_steps else proj.get("next_step") or None),
            folder=proj.get("folder", ""),
            flow=_parse_flow(readme),
            has_agents=agents.manifest_path(pid).exists() if _root_ok(pid) else False,
            phase=_phase(proj.get("status_text") or ""),
            open_task_count=len(open_tasks),
            top_task=open_tasks[0] if open_tasks else None,
            last_activity=activity,
        ))
    return cards


@router.get("/briefing")
def latest_briefing() -> BriefingCard:
    """Latest weekly briefing (99_System/Briefings/) for the pillar's small card."""
    files = sorted(BRIEFINGS_DIR.glob("*_briefing.md")) if BRIEFINGS_DIR.exists() else []
    if not files:
        return BriefingCard(title="No briefings yet", count=0)
    latest = files[-1]
    text = vault.read_md(latest)
    # Date prefix "YYYY-MM-DD_briefing.md".
    date_str = latest.name.split("_", 1)[0]
    parsed = _parse_date(date_str)
    # Title = first H1/H2 if present, else the filename stem.
    title = latest.stem.replace("_", " ")
    body_lines: list[str] = []
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("#"):
            heading = s.lstrip("#").strip()
            if heading and title == latest.stem.replace("_", " "):
                title = heading
            continue
        if s:
            body_lines.append(s)
    excerpt = " ".join(body_lines)[:280]
    return BriefingCard(
        date=parsed.isoformat() if parsed else date_str,
        title=title,
        path=str(latest),
        excerpt=excerpt,
        count=len(files),
    )


def _root_ok(project_id: str) -> bool:
    try:
        workspace.project_root(project_id)
        return True
    except FileNotFoundError:
        return False


@router.get("/{project_id}")
def project_overview(project_id: str) -> dict:
    """All parsed ``_overview.md`` sections plus the folder's recently changed files."""
    try:
        data = overview.read_overview(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    data["recent_files"] = overview.recent_files(project_id, limit=15)
    return data


@router.patch("/{project_id}")
def patch_project(project_id: str, req: ProjectMetaRequest) -> dict:
    """Change ``status`` / ``order`` in the frontmatter of ``_overview.md`` (body untouched)."""
    try:
        return overview.set_meta(project_id, status=req.status, order=req.order)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except overview.OverviewError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch("/{project_id}/roadmap/steps/{step_id}")
def patch_roadmap_step(project_id: str, step_id: str, req: RoadmapStepRequest) -> dict:
    """Set one roadmap step's ``status`` (+ ``status_note``) in ``_roadmap.json``.

    Backup to ``!old/`` first, atomic replace, unknown fields kept. A linked
    ``todo_id`` follows: step done → to-do done, step reopened → to-do open.
    """
    kwargs: dict[str, Any] = {}
    if "status_note" in req.model_fields_set:
        kwargs["status_note"] = req.status_note
    try:
        res = overview.set_roadmap_step(project_id, step_id, req.status, **kwargs)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except KeyError:
        raise HTTPException(status_code=404, detail=f"unknown roadmap step {step_id!r}")
    except overview.OverviewError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True, **res}


@router.post("/{project_id}/toggle")
def toggle_overview_item(project_id: str, req: OverviewToggleRequest) -> dict:
    """Flip one checkbox under ✅ in ``_overview.md`` (one line + ``updated``)."""
    if req.index is None and not req.text:
        raise HTTPException(status_code=400, detail="index or text required")
    try:
        item = req.index if req.index is not None else req.text
        res = overview.toggle_item(project_id, item, req.text)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except overview.OverviewError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    return {"ok": True, **res}


@router.post("/{project_id}/update")
def append_overview_update(project_id: str, req: OverviewUpdateRequest) -> dict:
    """Append ``- DD.MM. HH:MM – text`` under 💬 Updates in ``_overview.md``."""
    try:
        res = overview.append_update(project_id, req.text)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except overview.OverviewError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True, **res}


@router.get("/{project_id}/bp-tables")
def project_bp_tables(project_id: str) -> dict:
    """``bp_model_tables.json`` (every Excel sheet as a table) — loaded lazily by the
    business plan panel's "All model sheets" drop-down (≈ 240 KB, so not in the overview)."""
    try:
        data, err = overview.read_bp_tables(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    if err:
        raise HTTPException(status_code=422, detail=err)
    if data is None:
        raise HTTPException(status_code=404, detail="no bp_model_tables.json next to bp_summary.json")
    return data


@router.get("/{project_id}/knowledge")
def project_knowledge(project_id: str) -> dict:
    """Knowledge base of the project (``3 - Knowledge/``, Datenvertrag D): where we
    stand, topics, hypotheses, the map graph, latest topics, watchlist links or
    reading now, and ``warnings``. ``{exists: false}`` when the folder is missing.
    Read-only; content problems become warnings, never a 500."""
    try:
        return knowledge_store.read_knowledge(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/{project_id}/knowledge/pending")
def project_knowledge_pending(project_id: str) -> dict:
    """Source files in the project newer than the last knowledge push
    (``_changelog.md``): ``{exists, last_update, cutoff, files, total, running}``."""
    try:
        return knowledge_update.pending(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/{project_id}/knowledge/update")
def project_knowledge_update(project_id: str, dry_run: bool = False) -> dict:
    """Start a knowledge push for the pending sources (background ``claude -p``).

    ``?dry_run=1`` returns the prompt and file list without starting anything.
    Without the claude CLI the push is queued as a to-do (``mode: "todo"``).
    409 while a run is active for this project, 400 when nothing is new.
    """
    try:
        return knowledge_update.start(project_id, dry_run=dry_run)
    except knowledge_update.UpdateLocked as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/{project_id}/knowledge/visual")
def project_knowledge_visual(project_id: str, path: str) -> FileResponse:
    """A key-visual image from ``3 - Knowledge/`` (relative path, images only)."""
    try:
        target = knowledge_store.visual_path(project_id, path)
    except knowledge_store.VisualPathError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return FileResponse(target, headers={"Cache-Control": "max-age=300"})


@router.get("/{project_id}/knowledge/data")
def project_knowledge_data(project_id: str, path: str) -> Any:
    """A chart / scenario spec from ``3 - Knowledge/`` (relative path, ``.json`` only),
    parsed. 400 for a bad path, 404 if missing, 422 for invalid JSON."""
    try:
        return knowledge_store.read_data(project_id, path)
    except knowledge_store.VisualPathError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@router.get("/{project_id}/handover")
def project_handover(project_id: str, limit: int | None = None) -> dict:
    """Parsed ``_handover.md`` entries (newest first, as written in the file)."""
    try:
        return handover.read_handover(project_id, limit)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/{project_id}/handover")
def add_project_handover(project_id: str, req: HandoverEntryRequest) -> dict:
    """Insert one entry on top of ``_handover.md`` (re-read, insert only, .bak, atomic)."""
    try:
        entry = handover.add_entry(project_id, req.text, to=req.to, sender=req.sender, topic=req.topic)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except handover.HandoverError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True, **entry}


@router.get("/{project_id}/workspace")
def project_workspace(project_id: str) -> dict:
    """Full workspace state: milestones, next steps, key files, subfolders, drafts, README.

    ``project_id`` may be the numeric id (``"03"``) or the full folder name
    (``"03_Project_Ulli_Acebuche"``) that Jarvis navigation URLs use — the latter
    is matched back to its project by the numeric prefix.
    """
    by_id = {p["id"]: p for p in _projects()}
    proj = by_id.get(project_id)
    if proj is None:
        # Full folder name like "03_Project_Ulli_Acebuche" → match by prefix.
        prefix = re.split(r"[_ ]", project_id, 1)[0]
        proj = by_id.get(prefix)
    if proj is None:
        raise HTTPException(status_code=404, detail=f"Unknown project id: {project_id}")
    try:
        root = workspace.project_root(proj["id"])
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    pid = proj["id"]
    readme = vault.read_md(system_file(root, "README.md"))
    return {
        "id": pid,
        "name": proj["name"].replace("_", " "),
        "status": _status_key(proj),
        "status_text": proj.get("status_text") or "",
        "folder": proj.get("folder", ""),
        "milestones": workspace.parse_milestones(readme),
        "next_steps": workspace.parse_next_steps(readme),
        "key_files": [_file_info(p) for p in workspace.parse_key_files(readme, root)],
        "subfolders": [d.name for d in workspace.list_subfolders(pid)],
        "drafts": [
            {**d, "modified": d["modified"].isoformat() if hasattr(d.get("modified"), "isoformat") else d.get("modified")}
            for d in workspace.list_drafts(pid)
        ],
        "readme_md": readme,
    }


@router.post("/{project_id}/log")
def append_log(project_id: str, entry: ProjectLogEntry) -> dict:
    """Append a session note to the project's Project_Log.md."""
    try:
        path = workspace.append_project_log(project_id, entry.note)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return {"ok": True, "path": str(path)}


@router.post("/{project_id}/next-step/toggle")
def toggle_next_step(project_id: str, req: ProjectNextStepToggleRequest) -> dict:
    """Toggle a next-step checkbox in the project README by line index."""
    try:
        new_state = workspace.toggle_next_step(project_id, req.line_index)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    if new_state is None:
        raise HTTPException(status_code=400, detail="Line is not a toggleable next step.")
    return {"ok": True, "new_state": new_state}


@router.post("")
def create_project(req: ProjectCreateRequest) -> dict:
    """Create a new project folder (Flow A or B) with a seeded README."""
    path = workspace.create_project(req.name, req.flow, req.seed)
    return {"ok": True, "path": str(path), "folder": path.name}


# --- Venture agent roster (Page 4, Layer B — config-driven manifests) --------
@router.get("/{project_id}/agents")
def venture_agents(project_id: str) -> dict:
    """The venture's agent roster (from ``_agents.json``) with last-run health."""
    try:
        return agents.list_agents(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/{project_id}/agents/{agent_key}/run")
def run_venture_agent(project_id: str, agent_key: str) -> dict:
    """Launch a venture agent on the background runner; returns its run_id.

    The agent is defined entirely in the venture's manifest — no code change is
    needed to add or edit one. The run is labelled ``venture_<id>_<key>`` so the
    venture's run history can find it.
    """
    try:
        manifest = agents.read_manifest(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    if manifest is None:
        raise HTTPException(status_code=404, detail=f"No agent roster for {project_id}.")
    if not any(a.get("key") == agent_key for a in manifest.get("agents", [])):
        raise HTTPException(status_code=404, detail=f"No agent '{agent_key}' in this venture.")
    info = background.launch(
        module_path="modules.projects.agents", callable_name="run_agent",
        args=[project_id, agent_key], label=agents.run_label(project_id, agent_key),
    )
    return {"ok": True, "run_id": info["run_id"], "agent_key": agent_key}


@router.get("/{project_id}/runs")
def venture_runs(project_id: str, limit: int = 30) -> dict:
    """Run history for this venture's agents (newest first)."""
    return {"runs": agents.run_history(project_id, limit=limit)}
