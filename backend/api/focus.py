"""Focus API — the focus statements on top of /today (``modules.focus.store``)."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict

from modules.focus import store

router = APIRouter()


class FocusLink(BaseModel):
    model_config = ConfigDict(extra="ignore")
    label: str = ""
    to: str = ""


class FocusItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: Optional[str] = None
    title: str = ""
    statement: str = ""
    link_label: str = ""
    link: str = ""
    # Absent = keep what is stored; null / "" = remove.
    links: Optional[list[FocusLink]] = None
    links_auto_group: Optional[str] = None


class FocusIn(BaseModel):
    focus: list[FocusItem]


@router.get("")
def get_focus() -> dict:
    """The focus list (empty if the file is missing) + linkable life-plan files."""
    return store.load()


@router.put("")
def put_focus(body: FocusIn) -> dict:
    """Save the whole list (max 3 items)."""
    try:
        return store.save([i.model_dump(exclude_unset=True) for i in body.focus])
    except store.FocusError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
