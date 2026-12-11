"""Tests for setting one roadmap step's status (``PATCH /api/projects/{id}/roadmap/steps/{step}``).

Everything runs on a temp copy of a project folder; never the real vault.
"""
from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api import projects as projects_api
from modules.projects import overview as ov
from modules.todos import store as todo_store

NOW = datetime(2026, 12, 11, 14, 5)

ROADMAP = {
    "version": 1,
    "updated": "2026-12-01",
    "owner_note": "chat-claude field",
    "phases": [{"id": "p0", "title": "Foundation", "timing": "done", "gate": None}],
    "workstreams": [{"id": "company", "title": "Company"}],
    "steps": [
        {
            "id": "s1",
            "phase": "p0",
            "workstream": "company",
            "title": "Found the UG",
            "status": "open",
            "due": None,
            "todo_id": "ug",
            "what": "Set up the company",
            "x_custom": {"keep": True},
        },
        {
            "id": "s2",
            "phase": "p0",
            "workstream": "company",
            "title": "Bank account",
            "status": "in_progress",
            "todo_id": None,
            "status_note": "waiting for bank",
        },
    ],
    "alternative": {"title": "Wind-down", "steps": [{"id": "alt-1", "title": "Close", "status": "open"}]},
}


@pytest.fixture()
def project(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "1 - Projects"
    sysdir = root / "9 - Beispiel" / "99 - System"
    sysdir.mkdir(parents=True)
    (sysdir / "_roadmap.json").write_text(
        json.dumps(ROADMAP, ensure_ascii=False, indent=2), encoding="utf-8", newline=""
    )
    monkeypatch.setattr(ov, "PROJECTS_ROOT", root)
    monkeypatch.setattr(ov, "VAULT_ROOT", tmp_path)
    return sysdir


@pytest.fixture()
def todos(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "todos.json"
    path.write_text(
        json.dumps(
            {"version": 1, "updated": "2026-01-01", "tasks": [
                {"id": "ug", "title": "UG gründen", "status": "open", "priority": 1, "custom": 1},
            ]},
            ensure_ascii=False, indent=2,
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(todo_store, "TODOS_FILE", path)
    return path


@pytest.fixture()
def client(project: Path) -> TestClient:
    app = FastAPI()
    app.include_router(projects_api.router, prefix="/api/projects")
    return TestClient(app)


def _load(sysdir: Path) -> dict:
    return json.loads((sysdir / "_roadmap.json").read_text(encoding="utf-8"))


def _task(path: Path, task_id: str) -> dict:
    return next(t for t in json.loads(path.read_text(encoding="utf-8"))["tasks"] if t["id"] == task_id)


def test_only_that_step_changes_and_unknown_fields_kept(project: Path, todos: Path) -> None:
    before = _load(project)
    ov.set_roadmap_step("9", "s2", "blocked", now=NOW)
    after = _load(project)
    assert after["steps"][1]["status"] == "blocked"
    assert after["steps"][1]["status_note"] == "waiting for bank"  # not sent → untouched
    assert after["updated"] == "2026-12-11"
    # everything else identical, key order kept
    after_cmp = json.loads(json.dumps(after))
    after_cmp["steps"][1]["status"] = "in_progress"
    after_cmp["updated"] = before["updated"]
    assert after_cmp == before
    assert list(after) == list(before)
    assert list(after["steps"][0]) == list(before["steps"][0])
    assert after["owner_note"] == "chat-claude field"
    assert after["steps"][0]["x_custom"] == {"keep": True}


def test_style_kept_minimal_diff(project: Path, todos: Path) -> None:
    raw = (project / "_roadmap.json").read_text(encoding="utf-8")
    ov.set_roadmap_step("9", "s2", "blocked", now=NOW)
    new = (project / "_roadmap.json").read_text(encoding="utf-8")
    changed = [(a, b) for a, b in zip(raw.splitlines(), new.splitlines()) if a != b]
    assert len(raw.splitlines()) == len(new.splitlines())
    assert len(changed) == 2  # updated + status
    assert new.endswith("}")  # no trailing newline added (file had none)


def test_backup_written_to_old_folder(project: Path, todos: Path) -> None:
    raw = (project / "_roadmap.json").read_text(encoding="utf-8")
    res = ov.set_roadmap_step("9", "s2", "done", now=NOW)
    backup = project / "!old" / "_roadmap_2026-12-11_1405.json"
    assert backup.exists() and backup.read_text(encoding="utf-8") == raw
    assert res["backup"] == backup.name
    # a second write in the same minute never overwrites the first backup
    ov.set_roadmap_step("9", "s2", "open", now=NOW)
    assert backup.read_text(encoding="utf-8") == raw
    assert (project / "!old" / "_roadmap_2026-12-11_1405-2.json").exists()
    assert not list(project.glob(".roadmap-*.tmp"))


def test_status_note_set_and_cleared(project: Path, todos: Path) -> None:
    ov.set_roadmap_step("9", "s1", "done", status_note="Done 11.12.2026", now=NOW)
    assert _load(project)["steps"][0]["status_note"] == "Done 11.12.2026"
    ov.set_roadmap_step("9", "s1", "open", status_note="", now=NOW)
    assert _load(project)["steps"][0]["status_note"] is None


def test_alternative_step(project: Path, todos: Path) -> None:
    ov.set_roadmap_step("9", "alt-1", "skipped", now=NOW)
    assert _load(project)["alternative"]["steps"][0]["status"] == "skipped"


def test_todo_sync_done_and_reopen(project: Path, todos: Path) -> None:
    res = ov.set_roadmap_step("9", "s1", "done", now=NOW)
    assert res["todo"] == {"id": "ug", "status": "done"}
    task = _task(todos, "ug")
    assert task["status"] == "done" and task["custom"] == 1
    res = ov.set_roadmap_step("9", "s1", "in_progress", now=NOW)
    assert res["todo"] == {"id": "ug", "status": "open"}
    assert _task(todos, "ug")["status"] == "open"


def test_todo_not_reopened_unless_step_was_done(project: Path, todos: Path) -> None:
    todo_store.update_task("ug", {"status": "done"})
    res = ov.set_roadmap_step("9", "s1", "blocked", now=NOW)  # step was open
    assert res["todo"] is None
    assert _task(todos, "ug")["status"] == "done"


def test_missing_todo_is_ignored(project: Path, todos: Path) -> None:
    path = project / "_roadmap.json"
    doc = _load(project)
    doc["steps"][0]["todo_id"] = "does-not-exist"
    path.write_text(json.dumps(doc, indent=2), encoding="utf-8")
    res = ov.set_roadmap_step("9", "s1", "done", now=NOW)
    assert res["todo"] is None and _load(project)["steps"][0]["status"] == "done"


def test_api_patch_ok(client: TestClient, project: Path, todos: Path) -> None:
    r = client.patch("/api/projects/9/roadmap/steps/s1", json={"status": "done", "status_note": "Done 11.12.2026"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] and body["step"]["status"] == "done" and body["todo"]["status"] == "done"
    assert _load(project)["steps"][0]["status_note"] == "Done 11.12.2026"


def test_api_bad_status_400_and_nothing_written(client: TestClient, project: Path, todos: Path) -> None:
    raw = (project / "_roadmap.json").read_text(encoding="utf-8")
    r = client.patch("/api/projects/9/roadmap/steps/s1", json={"status": "finished"})
    assert r.status_code == 400
    assert "finished" in r.json()["detail"]
    assert (project / "_roadmap.json").read_text(encoding="utf-8") == raw
    assert not (project / "!old").exists()


def test_api_unknown_step_and_project_404(client: TestClient, project: Path, todos: Path) -> None:
    assert client.patch("/api/projects/9/roadmap/steps/nope", json={"status": "done"}).status_code == 404
    assert client.patch("/api/projects/42/roadmap/steps/s1", json={"status": "done"}).status_code == 404
    assert not (project / "!old").exists()


def test_api_invalid_json_400(client: TestClient, project: Path, todos: Path) -> None:
    (project / "_roadmap.json").write_text("{ broken", encoding="utf-8")
    r = client.patch("/api/projects/9/roadmap/steps/s1", json={"status": "done"})
    assert r.status_code == 400
    assert "not valid JSON" in r.json()["detail"]
