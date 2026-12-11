"""Lebensplan API — interactive front for ``Traumleben_Plan.xlsx``.

The Excel holds the base inputs; the playground sends overrides (partial
inputs) and gets the recomputed plan back. Scenarios are saved as overrides
relative to the base; "promote" writes inputs back into the Excel.
"""
from __future__ import annotations

import os
import re
import time
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, ValidationError

from datetime import date

from core.config import (
    LIFEPLAN_CHECK_HISTORY,
    LIFEPLAN_PAGES_DIR,
    LIFEPLAN_SCENARIOS,
    LIFEPLAN_TARGETS_FILE,
    LIFEPLAN_TARGETS_HISTORY,
    LIFEPLAN_V2_FILE,
    LIFEPLAN_XLSX,
    get_logger,
)
from modules.finance import cashflow, networth_history
from modules.lifeplan import dream as dream_mod
from modules.lifeplan import excel_writer, ontrack, plan_v3, scenarios, solve, timeline, v2_store
from modules.lifeplan import integration
from modules.lifeplan import targets as targets_mod
from modules.lifeplan.nearterm import CARS
from modules.lifeplan.today import ledger_months, live_today, networth_series
from modules.lifeplan.v2 import compute_v2, prepare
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


class SolveRequest(BaseModel):
    inputs: dict[str, Any] = {}     # v1 overrides (Excel inputs)
    v2: dict[str, Any] = {}         # v2 inputs (sandbox)
    goal: str = "free"              # safety | free | home | dream
    age: int = 40


class Next3Request(BaseModel):
    state: dict[str, Any]


class OverrideRequest(BaseModel):
    kind: str                        # saving | reserve
    override: bool
    value: Optional[float] = None


class ImpactRequest(BaseModel):
    kind: str = "purchase"           # purchase | income | spending
    amount: float                    # purchase price, or change per month (net)
    month: Optional[str] = None      # YYYY-MM of the purchase / start of the change
    label: str = "Decision"


# --------------------------------------------------------------------------- helpers
def live_wealth() -> dict[str, Any] | None:
    """Latest net-worth snapshot (``total`` + date), or None."""
    records = [r for r in networth_history._load() if r.get("total") is not None]
    if not records:
        return None
    last = max(records, key=lambda r: str(r.get("date") or r.get("month") or ""))
    return {"total": float(last["total"]), "date": last.get("date") or last.get("month"),
            "components": last.get("components")}


_BASE_CACHE: dict[str, Any] = {}


def _base() -> LifePlanInputs:
    """Excel inputs, cached by file path + mtime + size (the read takes ~2-3 s)."""
    if not LIFEPLAN_XLSX.exists():
        raise HTTPException(status_code=404, detail=f"Excel nicht gefunden: {LIFEPLAN_XLSX}")
    st = LIFEPLAN_XLSX.stat()
    key = (str(LIFEPLAN_XLSX), st.st_mtime_ns, st.st_size)
    if _BASE_CACHE.get("key") == key:
        return _BASE_CACHE["inputs"].model_copy(deep=True)
    try:
        inputs = read_inputs(LIFEPLAN_XLSX)
    except PermissionError as exc:
        raise HTTPException(status_code=409, detail="Excel ist gesperrt") from exc
    _BASE_CACHE.update(key=key, inputs=inputs)
    return inputs.model_copy(deep=True)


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


def _base_targets() -> dict[str, Any]:
    """Targets of the saved base (Excel + lifeplan_v2.json), not the sandbox."""
    doc = _v2_base()
    merged = v2_store.deep_merge(v2_store.DEFAULT_INPUTS, doc["inputs"])
    live = _live(float(merged["money"]["buffer"]))
    pre = prepare(effective_inputs(_base(), None), merged, live)
    tp, excel = pre["tp"], pre["excel"]
    tl = timeline.simulate(tp, excel)
    goal = {**targets_mod.DEFAULT_TARGET, **(merged.get("targets") or {})}
    tg = targets_mod.compute_targets(tp, excel, goal["goal"], int(goal["age"]), pre["start"], merged["money"], tl)
    lad = plan_v3.ladder(tl, tp, pre["totals"], float(pre["start"]["net_worth"]))
    return {**tg, "start": {k: pre["start"][k] for k in ("net_worth", "cash", "etf", "source")},
            "plan": {"ladder": {lv["key"]: lv["age"] for lv in lad},
                     "ladder_need": {lv["key"]: lv["need"] for lv in lad},
                     "free_age": tl["milestones"].get("free"), "dream_age": tl["milestones"].get("dream"),
                     "home_age": tl["milestones"].get("house"), "end_age": tl.get("end_age"),
                     "dream_total": pre["totals"]["total"],
                     "free_line": next(lv["need"] for lv in lad if lv["key"] == "free"),
                     "path": [{"age": r["age"], "year": r["year"], "net_worth": r["net_worth"],
                               "liquid": r["liquid"]} for r in tl["rows"]]},
            "saving_goal": tg["this_year"]["save_month"], "reserve_target": float(merged["money"]["buffer"]),
            "etf_month": merged["money"].get("target"), "base_updated": doc.get("updated")}


def published_targets(create: bool = True) -> dict[str, Any] | None:
    """Published targets; on first use they are computed from the saved base and published."""
    pub = targets_mod.read_published(LIFEPLAN_TARGETS_FILE)
    if pub is None and create:
        try:
            pub = targets_mod.publish(LIFEPLAN_TARGETS_FILE, LIFEPLAN_TARGETS_HISTORY, _base_targets(), "initial")
        except Exception:  # noqa: BLE001 - pages must still work without targets
            logger.exception("lifeplan: publishing initial targets failed")
            return None
    return pub


_LEDGER_CACHE: dict[str, Any] = {}
_LEDGER_TTL = 120.0


def _ledger_months_cached() -> list[dict[str, Any]]:
    """Last 6 ledger months; cached briefly so every slider move doesn't rescan the ledger."""
    now = time.monotonic()
    if _LEDGER_CACHE.get("at") is not None and now - _LEDGER_CACHE["at"] < _LEDGER_TTL:
        return _LEDGER_CACHE["months"]
    months = ledger_months(6)
    _LEDGER_CACHE.update(at=now, months=months)
    return months


def on_track(live: dict[str, Any] | None) -> dict[str, Any] | None:
    """On-track chips: ledger vs the published plan."""
    try:
        months = _ledger_months_cached()
        return ontrack.chips(live, months, published_targets(), date.today().strftime("%Y-%m"),
                             cashflow.get_savings_goal())
    except Exception:  # noqa: BLE001
        logger.exception("lifeplan: on-track check failed")
        return None


def _v2_result(v1: LifePlanInputs, v2: dict[str, Any], levers: bool = True) -> dict[str, Any]:
    merged = v2_store.deep_merge(v2_store.DEFAULT_INPUTS, v2)
    live = _live(float(merged["money"]["buffer"]))
    extras = None
    if levers:
        doc = _v2_base()
        extras = {"decisions": doc.get("decisions", []), "next3": doc.get("next3") or {},
                  "on_track": on_track(live), "today_month": date.today().strftime("%Y-%m")}
    out = compute_v2(effective_inputs(v1, None), merged, live, with_levers=levers, extras=extras)
    if extras:
        out["plan"]["on_track"] = extras["on_track"]
    return out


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
        "actual": _actual(),
        "next3_state": doc.get("next3") or {},
    }


def _actual() -> list[dict[str, Any]]:
    """Month-end net worth from the ledger (dotted "actual" line on the Plan chart)."""
    try:
        return networth_series()
    except Exception:  # noqa: BLE001
        logger.exception("lifeplan: net worth series failed")
        return []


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


# --------------------------------------------------------------------------- v3
@router.post("/v2/solve")
def solve_plan(req: SolveRequest) -> dict[str, Any]:
    """"What does it take?": four single-change answers for reaching ``goal`` by ``age``."""
    if req.goal not in solve.GOALS:
        raise HTTPException(status_code=400, detail=f"goal must be one of {', '.join(solve.GOALS)}")
    if not 26 <= req.age <= 75:
        raise HTTPException(status_code=400, detail="age must be between 26 and 75")
    merged = v2_store.deep_merge(v2_store.DEFAULT_INPUTS, req.v2)
    live = _live(float(merged["money"]["buffer"]))
    pre = prepare(effective_inputs(_merge(_base(), req.inputs), None), merged, live)
    return solve.solve_all(pre["tp"], pre["excel"], req.goal, req.age)


@router.get("/targets")
def get_targets() -> dict[str, Any]:
    """Targets of the saved base plan (published on "Save as base"), not the sandbox."""
    pub = published_targets()
    if pub is None:
        raise HTTPException(status_code=500, detail="Targets could not be computed")
    return pub


@router.post("/targets/publish")
def publish_targets() -> dict[str, Any]:
    """Recompute the targets from the saved base and publish them (+ history line)."""
    try:
        return targets_mod.publish(LIFEPLAN_TARGETS_FILE, LIFEPLAN_TARGETS_HISTORY, _base_targets())
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Could not write the targets: {exc}") from exc


@router.put("/v2/next3")
def put_next3(req: Next3Request) -> dict[str, Any]:
    """Store ticks / edits / custom goals of "Next 3 years"."""
    try:
        return {"next3": v2_store.save_next3(LIFEPLAN_V2_FILE, req.state)}
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Could not write lifeplan_v2.json: {exc}") from exc


# --------------------------------------------------------------------------- v3 part B
def _today_month() -> str:
    return date.today().strftime("%Y-%m")


def _base_live() -> tuple[dict[str, Any], dict[str, Any] | None]:
    doc = _v2_base()
    merged = v2_store.deep_merge(v2_store.DEFAULT_INPUTS, doc["inputs"])
    return merged, _live(float(merged["money"]["buffer"]))


@router.get("/link/today")
def link_today() -> dict[str, Any]:
    """Today page "Life plan" card: on-track chips, free age (+ change since last month),
    next goal on the ladder."""
    pub = published_targets()
    _, live = _base_live()
    hist = integration.read_history(LIFEPLAN_CHECK_HISTORY)
    ot = on_track(live) or {}
    free_age = hist[-1]["free_age"] if hist else (pub or {}).get("free_age")
    return {
        "published": (pub or {}).get("published"),
        "free_age": free_age,
        "free_change": integration.free_age_change(hist),
        "next_goal": integration.next_goal(pub, (live or {}).get("net_worth")),
        "chips": ot.get("chips", []),
    }


@router.get("/link/cashflow")
def link_cashflow(month: Optional[str] = None) -> dict[str, Any]:
    """Cash flow page: plan budget bar, saving goal and reserve target with their source."""
    month = month or _today_month()
    pub = published_targets()
    spent = cashflow.monthly_summary(month)["expenses_total"] if month in cashflow.available_months() else 0.0
    return {
        "budget": integration.budget_bar(pub, month, float(spent)),
        "saving_goal": cashflow.savings_goal_info(),
        "reserve_target": cashflow.reserve_target_info(),
        "bonus_months": integration.bonus_months(pub, int(month[:4])) if pub else [],
        "published": (pub or {}).get("published"),
    }


@router.post("/link/cashflow/override")
def set_cashflow_override(req: OverrideRequest) -> dict[str, Any]:
    """Switch the manual override for the saving goal or the reserve target."""
    if req.kind == "saving":
        info = cashflow.set_savings_override(req.override, req.value)
    elif req.kind == "reserve":
        info = cashflow.set_reserve_override(req.override, req.value)
    else:
        raise HTTPException(status_code=400, detail="kind must be saving or reserve")
    return {"kind": req.kind, "info": info}


@router.get("/link/networth")
def link_networth() -> dict[str, Any]:
    """Net worth page: plan path from the saved base next to the actual, ahead / behind."""
    return integration.networth_vs_plan(published_targets(), _actual()) or {"series": [], "status": None}


_CONTRIB_CACHE: dict[str, Any] = {}


def _contributions(months: list[str]) -> dict[str, Optional[float]]:
    """Actual Trade Republic contributions per month (``None`` = unknown), cached 10 min."""
    from modules.finance import tr_contributions  # local: heavy import, only this page needs it
    now = time.monotonic()
    out: dict[str, Optional[float]] = {}
    for m in months:
        hit = _CONTRIB_CACHE.get(m)
        if hit and now - hit[0] < 600:
            out[m] = hit[1]
            continue
        try:
            val = tr_contributions.monthly_contribution(m).get("value")
        except Exception:  # noqa: BLE001
            logger.exception("lifeplan: contribution for %s failed", m)
            val = None
        _CONTRIB_CACHE[m] = (now, val)
        out[m] = val
    return out


@router.get("/link/portfolio")
def link_portfolio(year: Optional[int] = None) -> dict[str, Any]:
    """Portfolio page: planned ETF contribution per month vs actual; progress to "Free"."""
    pub = published_targets()
    rows = (pub or {}).get("monthly") or []
    year = year or (int(rows[0]["month"][:4]) if rows and _today_month() < rows[0]["month"] else date.today().year)
    months = [r["month"] for r in rows if r["month"].startswith(str(year)) and r["month"] <= _today_month()]
    _, live = _base_live()
    liquid = None
    if live and (live.get("cash") is not None or live.get("portfolio") is not None):
        liquid = float(live.get("cash") or 0) + float(live.get("portfolio") or 0)
    return {
        "year": year,
        "months": integration.etf_vs_plan(pub, year, _contributions(months)),
        "free": integration.free_progress(pub, liquid),
        "etf_month": (pub or {}).get("etf_month"),
        "published": (pub or {}).get("published"),
    }


# --- monthly check ----------------------------------------------------------
def _backup_todos() -> Optional[str]:
    """Copy todos.json into its !old folder before the auto to-do is written."""
    import shutil
    from core.config import TODOS_FILE
    src = Path(TODOS_FILE)
    if not src.exists():
        return None
    old = src.parent / "!old"
    old.mkdir(exist_ok=True)
    dst = old / f"todos.json.{date.today():%Y%m%d}-plancheck.bak"
    shutil.copy2(src, dst)
    return str(dst)


def _maybe_todo(record: dict[str, Any]) -> Optional[str]:
    """Create the Personal Admin to-do after 3 months over budget (once while it's open)."""
    if record.get("over_budget_months", 0) < integration.OVER_BUDGET_MONTHS:
        return None
    from modules.todos import store as todo_store
    try:
        tasks = todo_store.load().get("tasks", [])
    except Exception:  # noqa: BLE001
        logger.exception("lifeplan check: could not read todos.json")
        return None
    if any(t.get("title") == integration.TODO_TITLE and t.get("status") != "done" for t in tasks):
        return None
    _backup_todos()
    task = todo_store.create_task(integration.todo_fields(record))
    logger.info("lifeplan check: created to-do %s", task["id"])
    return task["id"]


def run_monthly_check(force: bool = False) -> Optional[dict[str, Any]]:
    """The check of this month (run on the 1st, or later if the laptop was off):
    free age, dream age, net worth vs plan; auto to-do if over budget 3 months."""
    month = _today_month()
    hist = integration.read_history(LIFEPLAN_CHECK_HISTORY)
    if not force and any(h["month"] == month for h in hist):
        return None
    pub = published_targets()
    base = _base()
    doc = _v2_base()
    res = _v2_result(base, doc["inputs"], levers=False)
    kpis = (res.get("plan") or {}).get("kpis") or {}
    _, live = _base_live()
    _LEDGER_CACHE.clear()
    months = _ledger_months_cached()
    rec = integration.check_record(month, kpis, pub, (live or {}).get("net_worth"), months)
    rec["todo"] = _maybe_todo(rec)
    integration.append_history(LIFEPLAN_CHECK_HISTORY, rec)
    logger.info("lifeplan check %s: free %s, dream %s, over budget %s months", month,
                rec["free_age"], rec["dream_age"], rec["over_budget_months"])
    return rec


async def check_scheduler_loop() -> None:
    """Backend-internal cron: the monthly plan check once per month (from the 1st)."""
    import asyncio
    logger.info("lifeplan monthly check scheduler started")
    await asyncio.sleep(60)  # let the server come up first
    while True:
        try:
            await asyncio.to_thread(run_monthly_check)
        except Exception:  # noqa: BLE001 - scheduler must survive any failure
            logger.warning("lifeplan monthly check failed", exc_info=True)
        await asyncio.sleep(3600)


@router.get("/check/history")
def check_history() -> dict[str, Any]:
    """Monthly-check records (free-age trend on the Plan screen)."""
    return {"history": integration.read_history(LIFEPLAN_CHECK_HISTORY)}


@router.post("/check/run")
def check_run() -> dict[str, Any]:
    """Run this month's check now (replaces this month's record)."""
    return {"record": run_monthly_check(force=True)}


# --- decision journal: plan impact ------------------------------------------
@router.post("/impact")
def plan_impact(req: ImpactRequest) -> dict[str, Any]:
    """Run one decision through the saved base: a one-off purchase, or a change of
    income / spending per month. Returns the change of the free and dream ages."""
    if req.kind not in ("purchase", "income", "spending"):
        raise HTTPException(status_code=400, detail="kind must be purchase, income or spending")
    if req.amount <= 0:
        raise HTTPException(status_code=400, detail="amount must be positive")
    merged, live = _base_live()
    v1 = effective_inputs(_base(), None)
    pre = prepare(v1, merged, live)
    tl0 = timeline.simulate(pre["tp"], pre["excel"])
    month = req.month or _today_month()
    try:
        year = int(month[:4])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="month must be YYYY-MM") from exc
    age = max(timeline.START_AGE, min(75, year - timeline.BIRTH_YEAR))
    if req.kind == "purchase":
        import copy
        v2b = copy.deepcopy(merged)
        plan = v2b["plan"]
        plan["custom_purchases"] = [*(plan.get("custom_purchases") or []),
                                    {"key": "decision_impact", "label": req.label, "price": req.amount,
                                     "financing": "cash", "running": 0, "on": True}]
        plan["purchase_ages"] = {**(plan.get("purchase_ages") or {}), "decision_impact": age}
        pre1 = prepare(v1, v2b, live)
        tl1 = timeline.simulate(solve.freeze_purchases(pre1["tp"], tl0), pre1["excel"])
    else:
        sign = 1 if req.kind == "income" else -1
        tl1 = solve.run(solve.freeze_purchases(pre["tp"], tl0), pre["excel"], solve.save_change(sign * req.amount))
    out: dict[str, Any] = {"kind": req.kind, "amount": req.amount, "age": age, "year": year, "label": req.label}
    for goal in ("free", "dream", "home"):
        a0, a1 = solve.goal_age(tl0, goal), solve.goal_age(tl1, goal)
        out[goal] = {"before": a0, "after": a1, **plan_v3.years_delta(a1, a0)}
    # the other purchases stay where the plan has them, so only this decision moves
    def _liquid(res: dict[str, Any]) -> Optional[float]:
        return next((r["liquid"] for r in res["rows"] if r["age"] == age), None)
    l0, l1 = _liquid(tl0), _liquid(tl1)
    out["liquid_year"] = {"year": year, "diff": (l1 - l0) if l0 is not None and l1 is not None else None}
    pub = published_targets(create=False)
    if pub and req.kind == "purchase":
        dec_plan = integration.plan_net_worth(pub, f"{year}-12") if pub.get("monthly") else None
        in_plan = any(r["month"].startswith(str(year)) for r in pub.get("monthly") or [])
        out["target_note"] = (f"{year} net worth target (Dec {integration._k(dec_plan)}) missed by "
                              f"{integration._k(req.amount)}") if in_plan and dec_plan else None
    return out
