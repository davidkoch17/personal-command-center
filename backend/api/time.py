"""Time tracking API — wraps modules.time (the shared ``time_log.json``)."""
from __future__ import annotations

from datetime import date
from typing import Any, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from core.config import TIME_LOG_FILE, get_logger
from modules.time import stats, store

logger = get_logger(__name__)

router = APIRouter()


class StartBody(BaseModel):
    project: str
    mode: Optional[str] = None


class StopBody(BaseModel):
    note: Optional[str] = None
    end: Optional[str] = None  # "Stop at …": the real end time (ISO)


class SessionBody(BaseModel):
    project: Optional[str] = None
    mode: Optional[str] = None
    start: Optional[str] = None
    end: Optional[str] = None
    note: Optional[str] = None
    minutes: Optional[int] = None


class SettingsBody(BaseModel):
    idle_prompt_minutes: Optional[int] = None
    project_meta: Optional[dict[str, dict[str, Any]]] = None
    # weekly_total_h / monthly_total_h ("auto" = sum of projects), forward_pct_target
    goals: Optional[dict[str, Any]] = None


def _run(fn, *args):
    try:
        return fn(*args)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"session not found: {exc.args[0]}") from exc
    except (store.TimeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OSError as exc:
        logger.warning("time_log.json write failed: %s", exc)
        raise HTTPException(status_code=503, detail=f"could not write time_log.json: {exc}") from exc


def _ref(ref: Optional[str]) -> Optional[date]:
    if not ref:
        return None
    try:
        return date.fromisoformat(ref)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"invalid ref date: {ref!r}") from exc


@router.get("/active")
def get_active() -> dict:
    """The running timer (with live ``elapsed_seconds``) and the idle-prompt setting."""
    doc = _run(store.load)
    return {
        "active": store.active_status(doc),
        "idle_prompt_minutes": store.settings(doc)["idle_prompt_minutes"],
        "path": str(TIME_LOG_FILE),
    }


@router.post("/start")
def start(body: StartBody) -> dict:
    return _run(store.start, body.project, body.mode)


@router.post("/pause")
def pause() -> dict:
    return _run(store.pause)


@router.post("/resume")
def resume() -> dict:
    return _run(store.resume)


@router.post("/stop")
def stop(body: StopBody) -> dict:
    return _run(store.stop, body.note, body.end)


@router.get("/sessions")
def sessions(
    frm: Optional[str] = Query(None, alias="from"),
    to: Optional[str] = None,
    project: Optional[str] = None,
) -> dict:
    """Sessions newest first, optionally overlapping [from, to] (YYYY-MM-DD) and one project."""
    return {"sessions": _run(store.list_sessions, frm, to, project)}


@router.post("/sessions")
def add_session(body: SessionBody) -> dict:
    return _run(store.add_session, body.model_dump(exclude_none=True))


@router.patch("/sessions/{session_id}")
def update_session(session_id: str, body: SessionBody) -> dict:
    return _run(store.update_session, session_id, body.model_dump(exclude_unset=True))


@router.delete("/sessions/{session_id}")
def delete_session(session_id: str) -> dict:
    _run(store.delete_session, session_id)
    return {"deleted": session_id}


@router.get("/summary")
def summary(range: str = "week", ref: Optional[str] = None) -> dict:  # noqa: A002 - API name
    return _run(stats.summary, range, _ref(ref))


@router.get("/kpis")
def kpis(ref: Optional[str] = None) -> dict:
    return _run(stats.kpis, _ref(ref))


@router.get("/goals")
def goals(ref: Optional[str] = None) -> dict:
    """Goal vs. actual (with pace) for this week and this month."""
    return _run(stats.goals_progress, _ref(ref))


@router.get("/settings")
def get_settings() -> dict:
    return _run(store.settings)


@router.patch("/settings")
def patch_settings(body: SettingsBody) -> dict:
    return _run(store.update_settings, body.model_dump(exclude_none=True))
