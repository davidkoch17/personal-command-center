"""Tests for modules.time — the focus timer and time_log.json statistics."""
from __future__ import annotations

import difflib
import json
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest

from modules.projects import overview
from modules.time import stats, store
from modules.time.store import TZ


class Clock:
    """Controllable `store.now()`."""

    def __init__(self, start: datetime):
        self.t = start

    def __call__(self) -> datetime:
        return self.t

    def advance(self, minutes: float) -> None:
        self.t = self.t + timedelta(minutes=minutes)


@pytest.fixture
def setup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    root = tmp_path / "1 - Projects"
    for name in ("4 - Career", "5 - Personal Admin", "9 - K&E Mobility"):
        (root / name).mkdir(parents=True)
    monkeypatch.setattr(overview, "PROJECTS_ROOT", root)
    path = tmp_path / "time_log.json"
    monkeypatch.setattr(store, "TIME_LOG_FILE", path)
    clock = Clock(datetime(2026, 11, 28, 21, 40, tzinfo=TZ))
    monkeypatch.setattr(store, "now", clock)
    return path, clock


def _read(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def test_start_pause_resume_stop_minutes(setup) -> None:
    path, clock = setup
    res = store.start("9")  # project id resolves to the folder; default mode from meta
    assert res["active"]["project"] == "9 - K&E Mobility" and res["active"]["mode"] == "forward"
    clock.advance(20)
    store.pause()
    clock.advance(15)  # paused: does not count
    assert store.active_status()["elapsed_seconds"] == 20 * 60
    store.resume()
    clock.advance(25.4)
    out = store.stop("Finanzamt Speyer reply")
    s = out["session"]
    assert s["minutes"] == 45  # 20 + 25.4, rounded
    assert (s["start"], s["end"]) == ("2026-11-28T21:40:00+01:00", "2026-11-28T22:40:24+01:00")
    assert s["note"] == "Finanzamt Speyer reply" and s["source"] == "timer" and s["mode"] == "forward"
    doc = _read(path)
    assert doc["active"] is None and len(doc["sessions"]) == 1
    assert (path.parent / "time_log.json.bak").exists()


def test_stop_while_paused_and_short_sessions_are_discarded(setup) -> None:
    _, clock = setup
    store.start("4 - Career", "admin")
    clock.advance(10)
    store.pause()
    clock.advance(30)
    assert store.stop()["session"]["minutes"] == 10  # the open pause does not count
    store.start("4 - Career")
    clock.advance(0.4)
    assert store.stop()["session"] is None  # under 1 minute: discarded
    assert len(store.load()["sessions"]) == 1


def test_stop_at_an_earlier_end_time(setup) -> None:
    _, clock = setup
    store.start("9")
    clock.advance(240)  # forgot to stop
    s = store.stop(None, "2026-11-28T22:30")["session"]
    assert s["minutes"] == 50 and s["end"] == "2026-11-28T22:30:00+01:00"
    store.start("9")
    with pytest.raises(store.TimeError):
        store.stop(None, "2026-11-28T20:00")  # before the start


def test_starting_another_project_auto_stops_the_first(setup) -> None:
    path, clock = setup
    store.start("9 - K&E Mobility")
    clock.advance(30)
    res = store.start("4 - Career")
    assert res["stopped"]["project"] == "9 - K&E Mobility" and res["stopped"]["minutes"] == 30
    assert res["active"]["project"] == "4 - Career"
    assert store.start("5")["active"]["mode"] == "admin"  # Personal Admin defaults to admin
    with pytest.raises(store.TimeError):
        store.start("Nope")


def test_manual_session_edit_delete(setup) -> None:
    path, _ = setup
    s = store.add_session({"project": "4", "start": "2026-11-27T09:00", "end": "2026-11-27T10:30", "note": "CV"})
    assert s["minutes"] == 90 and s["source"] == "manual" and s["mode"] == "forward"
    s2 = store.update_session(s["id"], {"mode": "admin", "end": "2026-11-27T10:00"})
    assert s2["mode"] == "admin" and s2["minutes"] == 60
    with pytest.raises(store.TimeError):
        store.update_session(s["id"], {"end": "2026-11-27T08:00"})
    store.delete_session(s["id"])
    assert _read(path)["sessions"] == []
    with pytest.raises(KeyError):
        store.delete_session("nope")


def test_midnight_split(setup) -> None:
    store.add_session({"project": "9", "start": "2026-11-27T23:00", "end": "2026-11-28T01:30"})
    k = stats.kpis(date(2026, 11, 28))
    assert k["today_h"] == 1.5  # only the part after midnight counts for 28.11.
    s = stats.summary("week", date(2026, 11, 28))
    assert s["total_h"] == 2.5
    heat = s["series"]["heatmap"]
    assert heat[4][23] == 1.0  # Friday 23:00
    assert heat[5][0] == 1.0 and heat[5][1] == 0.5  # Saturday 00:00 and 01:00
    assert len(store.load()["sessions"]) == 1  # stored as one entry


def test_summary_math(setup) -> None:
    add = store.add_session
    add({"project": "9", "mode": "forward", "start": "2026-11-23T09:00", "end": "2026-11-23T12:00"})  # Mon 3 h
    add({"project": "4", "mode": "forward", "start": "2026-11-24T10:00", "end": "2026-11-24T11:00"})  # Tue 1 h
    add({"project": "5", "mode": "admin", "start": "2026-11-24T14:00", "end": "2026-11-24T16:00"})  # Tue 2 h
    add({"project": "9", "mode": "admin", "start": "2026-11-17T09:00", "end": "2026-11-17T10:00"})  # previous week 1 h
    s = stats.summary("week", date(2026, 11, 28))
    assert s["total_h"] == 6.0 and s["per_mode"] == {"forward": 4.0, "admin": 2.0}
    assert s["forward_pct"] == pytest.approx(66.7)
    assert s["avg_h_per_active_day"] == 3.0 and s["active_days"] == 2
    assert s["top_project"] == {"project": "9 - K&E Mobility", "hours": 3.0}
    t = {x["project"]: x for x in s["targets"]["items"]}
    assert t["9 - K&E Mobility"]["target_h"] == 5 and t["9 - K&E Mobility"]["actual_h"] == 3.0 and not t["9 - K&E Mobility"]["reached"]
    assert t["4 - Career"]["pct"] == pytest.approx(33.3)
    weeks = s["series"]["weekly_by_project"]
    assert len(weeks) == 12 and weeks[-1]["week_start"] == "2026-11-23" and weeks[-1]["total"] == 6.0
    assert weeks[-2]["projects"] == {"9 - K&E Mobility": 1.0}
    assert s["series"]["forward_pct_weekly"][-2]["forward_pct"] == 0.0
    m = stats.summary("month", date(2026, 11, 28))
    assert m["total_h"] == 7.0
    k = stats.kpis(date(2026, 11, 28))
    assert k["week"]["hours"] == 6.0 and k["prev_week"]["hours"] == 1.0 and k["month"]["hours"] == 7.0
    assert k["prev_month"]["hours"] == 0.0 and k["prev_month"]["top_project"] is None
    assert stats.hours_by_project(date(2026, 11, 28))["9 - K&E Mobility"] == {"week_h": 3.0, "month_h": 4.0}


def test_paused_session_spreads_minutes_proportionally(setup) -> None:
    _, clock = setup
    store.start("9")
    clock.advance(30)
    store.pause()
    clock.advance(30)
    store.resume()
    clock.advance(30)
    store.stop()  # 60 minutes over a 90-minute span
    assert stats.summary("week", date(2026, 11, 28))["total_h"] == 1.0


def test_one_write_changes_only_the_intended_entries(setup) -> None:
    path, clock = setup
    store.add_session({"project": "9", "start": "2026-11-27T09:00", "end": "2026-11-27T10:00", "note": "a"})
    s = store.add_session({"project": "4", "start": "2026-11-27T11:00", "end": "2026-11-27T12:00", "note": "b"})
    doc = _read(path)
    doc["custom_field"] = {"kept": True}
    doc["sessions"][0]["extra"] = "kept"
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    before = path.read_text(encoding="utf-8")
    store.update_session(s["id"], {"note": "CV update"})
    after = path.read_text(encoding="utf-8")
    changed = [
        line for line in difflib.unified_diff(before.splitlines(), after.splitlines(), lineterm="", n=0)
        if line[:1] in "+-" and not line.startswith(("+++", "---"))
    ]
    assert changed == ['-      "note": "b",', '+      "note": "CV update",']  # `updated` was already today
    assert _read(path)["custom_field"] == {"kept": True} and _read(path)["sessions"][0]["extra"] == "kept"


def test_settings_and_meta_defaults(setup) -> None:
    meta = store.settings()["project_meta"]
    assert meta["5 - Personal Admin"]["color"] == store.ADMIN_GREY
    assert meta["9 - K&E Mobility"]["weekly_target_h"] == 5
    out = store.update_settings({"idle_prompt_minutes": 120, "project_meta": {"4": {"weekly_target_h": 4, "color": "#123456", "default_mode": "admin"}}})
    assert out["idle_prompt_minutes"] == 120
    career = out["project_meta"]["4 - Career"]
    assert {k: career[k] for k in ("default_mode", "weekly_target_h", "color")} == {"default_mode": "admin", "weekly_target_h": 4, "color": "#123456"}
    with pytest.raises(store.TimeError):
        store.update_settings({"project_meta": {"4": {"default_mode": "deep"}}})


def test_monthly_goal_auto_override_and_reset(setup) -> None:
    path, _ = setup
    meta = store.settings()["project_meta"]["9 - K&E Mobility"]
    assert meta["monthly_auto"] is True and meta["monthly_goal_h"] == 21.5  # 5 h × 4.3
    out = store.update_settings({"project_meta": {"9": {"monthly_target_h": 30}}})
    k = out["project_meta"]["9 - K&E Mobility"]
    assert (k["monthly_auto"], k["monthly_goal_h"], k["monthly_target_h"]) == (False, 30.0, 30)
    out = store.update_settings({"project_meta": {"9": {"weekly_target_h": 6.3}}})  # 0.5 h steps
    assert out["project_meta"]["9 - K&E Mobility"]["weekly_target_h"] == 6.5
    assert out["project_meta"]["9 - K&E Mobility"]["monthly_goal_h"] == 30.0  # fixed stays fixed
    out = store.update_settings({"project_meta": {"9": {"monthly_target_h": "auto"}}})
    k = out["project_meta"]["9 - K&E Mobility"]
    assert k["monthly_auto"] is True and k["monthly_goal_h"] == 28.0  # 6.5 × 4.3 = 27.95
    stored = _read(path)["settings"]["project_meta"]["9 - K&E Mobility"]
    assert stored["monthly_target_h"] is None and "monthly_goal_h" not in stored  # derived, never stored
    with pytest.raises(store.TimeError):
        store.update_settings({"project_meta": {"9": {"monthly_target_h": -1}}})


def test_overall_goals_auto_and_fixed(setup) -> None:
    g = store.settings()["goals"]
    # Default meta sums: weekly 5 + 3 + 3 + 1 + 2 = 14 h, monthly 14 × 4.3 (per project, rounded).
    assert g["weekly_auto"] and g["weekly_total_effective_h"] == 14
    assert g["monthly_auto"] and g["monthly_total_effective_h"] == 60.2
    assert g["forward_pct_target"] == 70
    g = store.update_settings({"goals": {"weekly_total_h": 20, "forward_pct_target": 80}})["goals"]
    assert (g["weekly_auto"], g["weekly_total_effective_h"], g["forward_pct_target"]) == (False, 20.0, 80.0)
    g = store.update_settings({"goals": {"weekly_total_h": "auto"}})["goals"]
    assert g["weekly_auto"] and g["weekly_total_effective_h"] == 14
    with pytest.raises(store.TimeError):
        store.update_settings({"goals": {"forward_pct_target": 120}})


def test_goal_pace_status(setup) -> None:
    # Saturday 2026-11-28 21:40 → 84.3 % of the week (Mon–Sun) has passed.
    store.add_session({"project": "9", "start": "2026-11-23T09:00", "end": "2026-11-23T13:00"})  # 4 h
    store.add_session({"project": "4", "start": "2026-11-24T09:00", "end": "2026-11-24T12:00"})  # 3 h
    store.add_session({"project": "5", "mode": "admin", "start": "2026-11-25T09:00", "end": "2026-11-25T10:00"})
    gp = stats.goals_progress()
    assert abs(gp["week"]["elapsed_share"] - (5 * 24 + 21 + 40 / 60) / 168) < 1e-3
    items = {i["project"]: i for i in gp["week"]["items"]}
    assert items["9 - K&E Mobility"]["status"] == "behind"  # 4 h < 5 h × 0.843
    assert items["4 - Career"]["status"] == "reached"
    assert items["5 - Personal Admin"]["status"] == "none"  # goal 0 = no goal
    assert items["9 - K&E Mobility"]["behind_h"] == pytest.approx(0.22, abs=0.01)
    store.add_session({"project": "9", "start": "2026-11-26T09:00", "end": "2026-11-26T09:30"})
    items = {i["project"]: i for i in stats.goals_progress()["week"]["items"]}
    assert items["9 - K&E Mobility"]["status"] == "on_track"  # 4.5 h ≥ 4.22 h expected
    month = {i["project"]: i for i in stats.goals_progress()["month"]["items"]}
    assert month["9 - K&E Mobility"]["target_h"] == 21.5 and month["9 - K&E Mobility"]["status"] == "behind"
    assert stats.elapsed_share(date(2026, 11, 1), date(2026, 11, 30), datetime(2026, 12, 1, tzinfo=TZ)) == 1.0
    assert stats.elapsed_share(date(2026, 12, 1), date(2026, 12, 31)) == 0.0


def test_migrate_goals_adds_fields_with_backup(setup) -> None:
    path, _ = setup
    old = {"version": 1, "updated": "2026-11-28", "active": None, "custom": "keep",
           "settings": {"idle_prompt_minutes": 180, "week_starts": "monday",
                        "project_meta": {"9 - K&E Mobility": {"default_mode": "forward", "weekly_target_h": 5}}},
           "sessions": []}
    path.write_text(json.dumps(old, indent=2) + "\n", encoding="utf-8")
    assert store.migrate_goals() is True
    doc = _read(path)
    assert doc["settings"]["goals"] == {"weekly_total_h": None, "monthly_total_h": None, "forward_pct_target": 70}
    assert doc["settings"]["project_meta"]["9 - K&E Mobility"]["monthly_target_h"] is None
    assert doc["custom"] == "keep"
    assert list(path.parent.glob("time_log.json.bak-*"))
    assert store.migrate_goals() is False  # nothing left to do


def test_api_round_trip(setup) -> None:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from backend.api import time as time_api

    _, clock = setup
    app = FastAPI()
    app.include_router(time_api.router, prefix="/api/time")
    c = TestClient(app)
    assert c.get("/api/time/active").json()["active"] is None
    assert c.post("/api/time/start", json={"project": "9"}).status_code == 200
    clock.advance(42)
    assert c.get("/api/time/active").json()["active"]["elapsed_seconds"] == 42 * 60
    s = c.post("/api/time/stop", json={"note": "x"}).json()["session"]
    assert s["minutes"] == 42
    assert len(c.get("/api/time/sessions", params={"from": "2026-11-28", "project": "9"}).json()["sessions"]) == 1
    assert c.get("/api/time/summary", params={"range": "month", "ref": "2026-11-28"}).json()["total_h"] == 0.7
    assert c.get("/api/time/summary", params={"range": "decade"}).status_code == 400
    assert c.post("/api/time/pause").status_code == 400  # nothing running
    assert c.patch("/api/time/settings", json={"project_meta": {"9": {"monthly_target_h": 25}}}).status_code == 200
    gp = c.get("/api/time/goals").json()
    assert [i for i in gp["month"]["items"] if i["project"] == "9 - K&E Mobility"][0]["target_h"] == 25
    assert c.patch("/api/time/settings", json={"project_meta": {"9": {"monthly_target_h": "auto"}}}).json()["project_meta"]["9 - K&E Mobility"]["monthly_auto"] is True
    assert c.delete(f"/api/time/sessions/{s['id']}").status_code == 200
