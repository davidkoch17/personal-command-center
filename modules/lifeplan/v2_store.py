"""``lifeplan_v2.json``: v2 inputs that have no Excel cell, plus decision points.

Schema (version 1)::

    {"version": 1, "updated": "YYYY-MM-DD",
     "inputs": {...see DEFAULT_INPUTS...},
     "decisions": [{"id", "when", "check", "if_yes", "if_no", "status"}]}

Every write reads the file fresh, changes only its part, saves a ``.bak``
copy, sets ``updated`` and replaces the file atomically. Unknown keys are kept.
"""
from __future__ import annotations

import copy
import json
import os
import shutil
import tempfile
from datetime import date
from pathlib import Path
from typing import Any

from core.config import get_logger
from modules.lifeplan.levers import LEVER_DEFAULTS
from modules.lifeplan.nearterm import M3_DEFAULTS
from modules.lifeplan.partner import PARTNER_DEFAULTS
from modules.lifeplan.timeline import PURCHASE_KEYS, TIMELINE_DEFAULTS

logger = get_logger(__name__)

SCHEMA_VERSION = 1
DECISION_STATUSES = ("open", "yes", "no", "done")

DEFAULT_INPUTS: dict[str, Any] = {
    "live": True,
    # used when live is off (and as fallback when the ledger has no data)
    "today": {"net_worth": 8566, "spending_year": 41000, "cash": 885, "etf": 7680,
              "net_salary_month": 4226.5},
    "money": {k: v for k, v in M3_DEFAULTS.items()
              if k not in ("cash0", "etf0", "car", "car_price", "car_month", "car_run")},
    "car": {"on": False, "car_id": "a3", "price": 25000, "month": 8, "run": 445, "mode": "cash",
            "km": 10000, "fuel_price": 1.75, "kwh": 0.45, "park": 150, "loan_rate": 6.5,
            "loan_months": 48, "net": 4400, "bonus_in_saving": False, "use_depot": False},
    "dream": {"preset": "mine", "loc": "capetown", "sh": 1_086_957, "rentyr": 0, "stein": True,
              "steinp": 175000, "car1": True, "car2": True, "car3": True, "kids": 2, "school": "intl"},
    "plan": {
        "cut": 0, "creep": 15, "ret": 4, "end_age": 55,
        # dream purchases on the timeline; per item "auto" or a fixed age (David's age)
        "purchases": True,
        "purchase_ages": {k: "auto" for k in PURCHASE_KEYS},
        "career": copy.deepcopy(TIMELINE_DEFAULTS["career"]),
        "side": copy.deepcopy(TIMELINE_DEFAULTS["side"]),
        "buy": copy.deepcopy(TIMELINE_DEFAULTS["buy"]),
        # partner income; stop_age None = same as end_age
        "partner": copy.deepcopy(PARTNER_DEFAULTS),
        # v3: stop working when the goal level is reached, not before min_age
        # (rule "fixed" = after end_age, the v2 behaviour)
        "stop": {"rule": "goal", "goal": "free", "min_age": 45},
        # v3: auto rule for every item except the house (house = house test):
        # "free" = buy only once free, "affordable" = buy when affordable
        "auto_rule": "free",
        # v3: per item {on, price, financing (cash|mortgage), own_pct, rate, repay,
        # running, depr}; ages stay in purchase_ages
        "purchase_edits": {},
        # v3: custom purchases [{key, label, price, financing, own_pct, rate, repay, running, depr, on}]
        "custom_purchases": [],
    },
    # v3 "Your targets": main goal and age (saved with the base)
    "targets": {"goal": "free", "age": 40},
    # v3 confidence tags per input key: known | estimate | guess (missing = default)
    "confidence": {},
    "paths": {"creep": 30, "london_extra": 18000, "carry_tax": 28.5, "stops": {}},
    "founder": {"creep": 30, "exit_tax": 28.5, "after_salary": 150000, "ib_top": "dir",
                "stop_when_free": False, "routes": None},
    "levers": dict(LEVER_DEFAULTS),
}

DEFAULT_DECISIONS: list[dict[str, Any]] = [
    {"id": "spring-2027", "when": "Spring 2027",
     "check": "Buffer EUR 4-5k full, EUR 2.000 a month into MSCI World running?",
     "if_yes": "Keep going; decide the car after the July bonus",
     "if_no": "Find the leak in spending first (M0 categories)"},
    {"id": "jul-2027", "when": "Jul 2027", "check": "Bonus as expected (EUR 35-45k gross)?",
     "if_yes": "Save it; car only if 2028 still clears the EUR 2.000",
     "if_no": "No car; check performance feedback and market"},
    {"id": "end-2027", "when": "End 2027",
     "check": "Side business: one small test run, first customer or first revenue?",
     "if_yes": "Give it 2025-style structure (own company, adviser) and more hours",
     "if_no": "Next idea from the list, or pause"},
    {"id": "age-27", "when": "2028 (age 27)",
     "check": "Analyst 3: PE / London / Zurich headhunter conversations - do the numbers beat staying (levers)?",
     "if_yes": "Move around the associate step (29)", "if_no": "Take the associate promotion at Evercore"},
    {"id": "every-year", "when": "Every year", "check": "Spending grew by less than 15% of your raise?",
     "if_yes": "On track for free at about 37-38", "if_no": "Each 10 points more creep costs about 1-2 years"},
    {"id": "age-32-34", "when": "Age 32-34", "check": "VP and on track for Director?",
     "if_yes": "Stay, the hours fall and pay rises",
     "if_no": "Move: PE, corporate M&A, another bank, or another country"},
    {"id": "age-37-39", "when": "Age 37-39", "check": "Free at today's spending?",
     "if_yes": "Option to buy a company or invest in businesses with the upside only",
     "if_no": "Keep the job, push the company plan by 2-3 years"},
]


def deep_merge(base: dict[str, Any], over: dict[str, Any] | None) -> dict[str, Any]:
    """``base`` with ``over`` merged in (dicts recurse, everything else replaces)."""
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = copy.deepcopy(v)
    return out


def _defaults_doc() -> dict[str, Any]:
    decisions = [{**d, "status": "open"} for d in DEFAULT_DECISIONS]
    return {"version": SCHEMA_VERSION, "updated": None, "inputs": {}, "decisions": decisions}


def _read_raw(path: Path) -> dict[str, Any]:
    if not path.exists():
        return _defaults_doc()
    data = json.loads(path.read_text(encoding="utf-8"))
    data.setdefault("version", SCHEMA_VERSION)
    data.setdefault("inputs", {})
    data.setdefault("decisions", _defaults_doc()["decisions"])
    return data


def load(path: Path) -> dict[str, Any]:
    """Stored document with ``inputs`` completed by the defaults."""
    raw = _read_raw(path)
    return {**raw, "inputs": deep_merge(DEFAULT_INPUTS, raw.get("inputs"))}


def _write(path: Path, data: dict[str, Any]) -> None:
    """``.bak`` copy, ``updated`` stamp, atomic replace."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        shutil.copy2(path, path.with_name(path.name + ".bak"))
    data["updated"] = date.today().isoformat()
    fd, tmp = tempfile.mkstemp(prefix=".lifeplan_v2-", suffix=".json", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        os.replace(tmp, path)
    except Exception:
        Path(tmp).unlink(missing_ok=True)
        raise


def save_inputs(path: Path, inputs: dict[str, Any]) -> dict[str, Any]:
    """Store ``inputs`` (merged over the stored ones, unknown keys kept)."""
    raw = _read_raw(path)
    raw["inputs"] = deep_merge(raw.get("inputs") or {}, inputs)
    _write(path, raw)
    logger.info("lifeplan v2 inputs saved")
    return load(path)


def _clean_decision(d: dict[str, Any], old: dict[str, Any] | None) -> dict[str, Any]:
    out = dict(old or {})
    out.update(d)
    for key in ("when", "check", "if_yes", "if_no"):
        out[key] = str(out.get(key) or "").strip()
    if out.get("status") not in DECISION_STATUSES:
        raise ValueError(f"status must be one of {', '.join(DECISION_STATUSES)}")
    if not out.get("id"):
        raise ValueError("decision needs an id")
    return out


def save_decisions(path: Path, decisions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Replace the decision list (unknown fields of existing rows are kept)."""
    raw = _read_raw(path)
    old = {d.get("id"): d for d in raw.get("decisions") or []}
    raw["decisions"] = [_clean_decision(d, old.get(d.get("id"))) for d in decisions]
    _write(path, raw)
    logger.info("lifeplan v2 decisions saved (%d)", len(raw["decisions"]))
    return raw["decisions"]


def save_next3(path: Path, state: dict[str, Any]) -> dict[str, Any]:
    """Store the "Next 3 years" goal state ``{goal id: {text?, done?, hidden?}}`` plus
    ``custom`` goals (merged over the stored state, unknown keys kept)."""
    raw = _read_raw(path)
    raw["next3"] = deep_merge(raw.get("next3") or {}, state)
    _write(path, raw)
    logger.info("lifeplan v2 next-3-years state saved")
    return raw["next3"]


def diff(base: dict[str, Any], full: dict[str, Any]) -> dict[str, Any]:
    """Minimal overrides so that ``deep_merge(base, result) == full``."""
    out: dict[str, Any] = {}
    for k, v in full.items():
        if k not in base:
            out[k] = copy.deepcopy(v)
        elif isinstance(v, dict) and isinstance(base[k], dict):
            sub = diff(base[k], v)
            if sub:
                out[k] = sub
        elif v != base[k]:
            out[k] = copy.deepcopy(v)
    return out
