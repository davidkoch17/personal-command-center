"""Lebensplan API — interactive front for ``Traumleben_Plan.xlsx``.

The Excel holds the base inputs; the playground sends overrides (partial
inputs) and gets the recomputed plan back. Scenarios are saved as overrides
relative to the base; "promote" writes inputs back into the Excel.
"""
from __future__ import annotations

import os
import re
import time
from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, ValidationError

from core.config import (
    LIFEPLAN_PAGES_DIR,
    LIFEPLAN_SCENARIOS,
    LIFEPLAN_V2_FILE,
    LIFEPLAN_XLSX,
    get_logger,
)
from modules.finance import networth_history
from modules.lifeplan import dream as dream_mod
from modules.lifeplan import excel_writer, scenarios, v2_store
from modules.lifeplan.nearterm import CARS
from modules.lifeplan.today import live_today
from modules.lifeplan.v2 import compute_v2
from modules.lifeplan.inputs import (
    LifePlanInputs,
    apply_overrides,
    deep_merge,
    diff,
    effective_inputs,
    read_inputs,
)
from modules.lifeplan.model import compute

logger = get_logger(__name__)

router = APIRouter()


class ComputeRequest(BaseModel):
    overrides: dict[str, Any] = {}


class ScenarioRequest(BaseModel):
    name: str
    inputs: dict[str, Any]          # full input set from the playground
    id: Optional[str] = None        # set → overwrite this scenario
    v2_inputs: Optional[dict[str, Any]] = None   # full v2 input set


class V2ComputeRequest(BaseModel):
    inputs: dict[str, Any] = {}     # v1 overrides (Excel inputs), partial or full
    v2: dict[str, Any] = {}         # v2 inputs, partial or full
    levers: bool = True


class V2InputsRequest(BaseModel):
    v2: dict[str, Any]


class DecisionsRequest(BaseModel):
    decisions: list[dict[str, Any]]


class PromoteRequest(BaseModel):
    inputs: dict[str, Any]


# --------------------------------------------------------------------------- helpers
def live_wealth() -> dict[str, Any] | None:
    """Latest net-worth snapshot (``total`` + date), or None."""
    records = [r for r in networth_history._load() if r.get("total") is not None]
    if not records:
        return None
    last = max(records, key=lambda r: str(r.get("date") or r.get("month") or ""))
    return {"total": float(last["total"]), "date": last.get("date") or last.get("month"),
            "components": last.get("components")}


def _base() -> LifePlanInputs:
    if not LIFEPLAN_XLSX.exists():
        raise HTTPException(status_code=404, detail=f"Excel nicht gefunden: {LIFEPLAN_XLSX}")
    try:
        return read_inputs(LIFEPLAN_XLSX)
    except PermissionError as exc:
        raise HTTPException(status_code=409, detail="Excel ist gesperrt") from exc


def _run(inputs: LifePlanInputs, live: dict[str, Any] | None) -> dict[str, Any]:
    eff = effective_inputs(inputs, live["total"] if live else None)
    return compute(eff).to_dict()


def _merge(base: LifePlanInputs, overrides: dict[str, Any]) -> LifePlanInputs:
    try:
        return apply_overrides(base, overrides)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=exc.errors(include_url=False)) from exc


def _v2_base() -> dict[str, Any]:
    try:
        return v2_store.load(LIFEPLAN_V2_FILE)
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=500, detail=f"lifeplan_v2.json unreadable: {exc}") from exc


_LIVE_CACHE: dict[str, Any] = {"at": 0.0, "buffer": None, "value": None}
_LIVE_TTL = 30.0


def _live(buffer_target: float) -> dict[str, Any] | None:
    """Live "Today" values from the ledger, cached for a few seconds."""
    now = time.monotonic()
    if _LIVE_CACHE["value"] is not None and now - _LIVE_CACHE["at"] < _LIVE_TTL \
            and _LIVE_CACHE["buffer"] == buffer_target:
        return _LIVE_CACHE["value"]
    try:
        value = live_today(buffer_target=buffer_target)
    except Exception:  # noqa: BLE001 - the page must still work without the ledger
        logger.exception("lifeplan: live today failed")
        value = None
    _LIVE_CACHE.update(at=now, buffer=buffer_target, value=value)
    return value


def _scenario_view(base: LifePlanInputs, s: dict[str, Any],
                   v2_base: dict[str, Any] | None = None) -> dict[str, Any]:
    merged = deep_merge(base.model_dump(), s.get("overrides") or {})
    out = {**s, "inputs": LifePlanInputs.model_validate(merged).model_dump()}
    if v2_base is not None:
        out["v2_inputs"] = v2_store.deep_merge(v2_base["inputs"], s.get("v2_overrides") or {})
    return out


# --------------------------------------------------------------------------- routes
@router.get("")
def get_lifeplan() -> dict[str, Any]:
    """Base inputs (from Excel) + computed plan + live net worth."""
    base = _base()
    live = live_wealth()
    return {
        "inputs": base.model_dump(),
        "result": _run(base, live),
        "live_wealth": live,
        "excel_path": str(LIFEPLAN_XLSX),
    }


@router.post("/compute")
def compute_plan(req: ComputeRequest) -> dict[str, Any]:
    """Base + overrides → plan. Overrides may be partial or a full input set."""
    inputs = _merge(_base(), req.overrides)
    return {"inputs": inputs.model_dump(), "result": _run(inputs, live_wealth())}


@router.get("/scenarios")
def get_scenarios() -> dict[str, Any]:
    base = _base()
    v2b = _v2_base()
    return {"scenarios": [_scenario_view(base, s, v2b) for s in scenarios.list_scenarios(LIFEPLAN_SCENARIOS)]}


@router.post("/scenarios")
def save_scenario(req: ScenarioRequest) -> dict[str, Any]:
    """Save the playground state as a named scenario (stored as overrides)."""
    base = _base()
    full = _merge(base, req.inputs)
    overrides = diff(base.model_dump(), full.model_dump())
    v2b = _v2_base()
    v2_over = None
    if req.v2_inputs is not None:
        v2_over = v2_store.diff(v2b["inputs"], v2_store.deep_merge(v2b["inputs"], req.v2_inputs))
    try:
        saved = scenarios.save_scenario(LIFEPLAN_SCENARIOS, req.name, overrides, req.id, v2_over)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"Szenario unbekannt: {req.id}") from exc
    return _scenario_view(base, saved, v2b)


@router.delete("/scenarios/{scenario_id}")
def delete_scenario(scenario_id: str) -> dict[str, Any]:
    try:
        scenarios.delete_scenario(LIFEPLAN_SCENARIOS, scenario_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"Szenario unbekannt: {scenario_id}") from exc
    return {"ok": True}


@router.post("/promote")
def promote(req: PromoteRequest) -> dict[str, Any]:
    """Write the playground inputs into the Excel as the new base (with backup)."""
    base = _base()
    live = live_wealth()
    inputs = effective_inputs(_merge(base, req.inputs), live["total"] if live else None)
    try:
        info = excel_writer.write_inputs(LIFEPLAN_XLSX, inputs)
    except excel_writer.ExcelLockedError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    new_base = read_inputs(LIFEPLAN_XLSX)
    return {**info, "inputs": new_base.model_dump(), "result": _run(new_base, live)}


@router.post("/open-excel")
def open_excel() -> dict[str, Any]:
    """Open the workbook in Excel on David's machine."""
    if not LIFEPLAN_XLSX.exists():
        raise HTTPException(status_code=404, detail=f"Excel nicht gefunden: {LIFEPLAN_XLSX}")
    try:
        os.startfile(str(LIFEPLAN_XLSX))  # noqa: S606 - local-only server
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Konnte Excel nicht öffnen: {exc}") from exc
    return {"ok": True, "opened": str(LIFEPLAN_XLSX)}


# --------------------------------------------------------------------------- v2
PAGE_NAME = re.compile(r"^[A-Za-z0-9_\- .]+\.(html|md|pdf)$")
MODULE_PAGES = re.compile(r"^(M\d)_.+\.html$")


def _pages() -> dict[str, str]:
    """Module key (M0..M6, index) -> file name of the matching HTML page."""
    out: dict[str, str] = {}
    if LIFEPLAN_PAGES_DIR.is_dir():
        for f in sorted(LIFEPLAN_PAGES_DIR.iterdir()):
            m = MODULE_PAGES.match(f.name)
            if m:
                out[m.group(1)] = f.name
        if (LIFEPLAN_PAGES_DIR / "index.html").exists():
            out["index"] = "index.html"
    return out


def _v2_result(v1: LifePlanInputs, v2: dict[str, Any], levers: bool = True) -> dict[str, Any]:
    merged = v2_store.deep_merge(v2_store.DEFAULT_INPUTS, v2)
    live = _live(float(merged["money"]["buffer"]))
    return compute_v2(effective_inputs(v1, None), merged, live, with_levers=levers)


@router.get("/v2")
def get_v2() -> dict[str, Any]:
    """All v2 inputs, decision points, live "today", catalogues and the computed plan."""
    base = _base()
    doc = _v2_base()
    return {
        "v2": doc["inputs"],
        "decisions": doc.get("decisions", []),
        "updated": doc.get("updated"),
        "result": _v2_result(base, doc["inputs"]),
        "catalog": {
            "cars": CARS,
            "second_homes": dream_mod.SECOND_HOMES,
            "presets": {k: {**dream_mod.preset_split(k), "label": v["label"]} for k, v in dream_mod.PRESETS.items()},
        },
        "pages": _pages(),
        "file": str(LIFEPLAN_V2_FILE),
    }


@router.post("/v2/compute")
def compute_v2_plan(req: V2ComputeRequest) -> dict[str, Any]:
    """Excel overrides + v2 inputs -> v1 plan and every v2 section in one request."""
    inputs = _merge(_base(), req.inputs)
    live = live_wealth()
    return {
        "inputs": inputs.model_dump(),
        "result": _run(inputs, live),
        "v2": _v2_result(inputs, req.v2, req.levers),
    }


@router.put("/v2/inputs")
def put_v2_inputs(req: V2InputsRequest) -> dict[str, Any]:
    """Store v2 inputs as the new v2 base (``lifeplan_v2.json``)."""
    try:
        doc = v2_store.save_inputs(LIFEPLAN_V2_FILE, req.v2)
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Could not write lifeplan_v2.json: {exc}") from exc
    return {"v2": doc["inputs"], "updated": doc.get("updated")}


@router.put("/v2/decisions")
def put_v2_decisions(req: DecisionsRequest) -> dict[str, Any]:
    """Replace the decision points (when / check / if yes / if no / status)."""
    try:
        decisions = v2_store.save_decisions(LIFEPLAN_V2_FILE, req.decisions)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"decisions": decisions}


@router.get("/v2/pages/{name}")
def get_v2_page(name: str) -> FileResponse:
    """Serve an M-page (or another page file) from the Life Plan folder."""
    if not PAGE_NAME.match(name) or "/" in name or "\\" in name or ".." in name:
        raise HTTPException(status_code=400, detail="Invalid page name")
    path = (LIFEPLAN_PAGES_DIR / name).resolve()
    if path.parent != LIFEPLAN_PAGES_DIR.resolve() or not path.is_file():
        raise HTTPException(status_code=404, detail=f"Page not found: {name}")
    media = {".html": "text/html; charset=utf-8", ".md": "text/markdown; charset=utf-8",
             ".pdf": "application/pdf"}[path.suffix.lower()]
    return FileResponse(path, media_type=media)
