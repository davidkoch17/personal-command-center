"""Tests for the "Update knowledge" button (modules/knowledge/update.py).

Builds a small temp vault per test; never touches the real vault, never runs claude.
"""
from __future__ import annotations

import json
import os
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from modules.knowledge import store as kstore
from modules.knowledge import update
from modules.projects import overview as ov
from modules.todos import store as todos


def _touch(path, when: str, text: str = "x"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    ts = datetime.fromisoformat(when).timestamp()
    os.utime(path, (ts, ts))


@pytest.fixture()
def vault(tmp_path, monkeypatch):
    root = tmp_path / "vault"
    projects = root / "1 - Projects"
    er = projects / "2 - Equity Research"
    (projects / "5 - Personal Admin").mkdir(parents=True)
    (projects / "6 - No Knowledge").mkdir(parents=True)
    k = er / "3 - Knowledge"
    _touch(k / "_changelog.md", "2026-12-05T18:00:00",
           "# Knowledge changelog\n\n- 2026-12-05: push\n- 2026-11-20 (evening): older\n")
    _touch(k / "Topics" / "AI chips.md", "2026-12-10T10:00:00")  # inside 3 - Knowledge: excluded
    _touch(er / "2 - Market Research" / "old.pdf", "2026-12-04T09:00:00")  # before the push
    _touch(er / "2 - Market Research" / "same_day_before.md", "2026-12-05T12:00:00")  # covered by the push
    _touch(er / "2 - Market Research" / "same_day_after.md", "2026-12-05T20:00:00")  # after the push
    _touch(er / "2 - Market Research" / "Pack" / "new.pdf", "2026-12-08T09:00:00")
    _touch(er / "2 - Market Research" / "!old" / "backup.md", "2026-12-09T09:00:00")
    _touch(er / "99 - System" / "notes.md", "2026-12-09T09:00:00")
    _touch(er / "2 - Market Research" / "image.png", "2026-12-09T09:00:00")  # not a source type
    _touch(er / "2 - Market Research" / "~$lock.docx", "2026-12-09T09:00:00")
    _touch(er / "_overview.md", "2026-12-09T09:00:00")

    monkeypatch.setattr(ov, "PROJECTS_ROOT", projects)
    monkeypatch.setattr(ov, "VAULT_ROOT", root)
    todo_file = tmp_path / "todos.json"
    todo_file.write_text(json.dumps({"version": 1, "updated": "2026-01-01", "tasks": []}), encoding="utf-8")
    monkeypatch.setattr(todos, "TODOS_FILE", todo_file)
    kstore.clear_cache()
    yield root
    kstore.clear_cache()


def _names(result):
    return [f["name"] for f in result["files"]]


def test_pending_uses_changelog_date_and_push_time(vault):
    r = update.pending("2")
    assert r["exists"] is True
    assert r["last_update"] == "2026-12-05"
    # the changelog was written on its newest date → its mtime is the cutoff
    assert r["cutoff"] == "2026-12-05T18:00:00"
    assert _names(r) == ["new.pdf", "same_day_after.md"]  # newest first
    assert r["files"][0]["path"] == "1 - Projects/2 - Equity Research/2 - Market Research/Pack/new.pdf"
    assert r["running"] is None


def test_pending_whole_day_when_changelog_written_later(vault):
    cl = vault / "1 - Projects" / "2 - Equity Research" / "3 - Knowledge" / "_changelog.md"
    ts = datetime.fromisoformat("2026-12-07T08:00:00").timestamp()
    os.utime(cl, (ts, ts))
    assert update.cutoff(cl.parent).isoformat() == "2026-12-06T00:00:00"
    assert _names(update.pending("2")) == ["new.pdf"]


def test_pending_without_changelog_lists_everything(vault):
    (vault / "1 - Projects" / "2 - Equity Research" / "3 - Knowledge" / "_changelog.md").unlink()
    r = update.pending("2")
    assert r["last_update"] is None
    assert set(_names(r)) == {"old.pdf", "same_day_before.md", "same_day_after.md", "new.pdf"}


def test_pending_project_without_knowledge(vault):
    assert update.pending("6")["exists"] is False


def test_lock_one_run_per_project(vault):
    update.acquire_lock("2")
    assert update.read_lock("2") is not None
    with pytest.raises(update.UpdateLocked):
        update.acquire_lock("2")
    with pytest.raises(update.UpdateLocked):
        update.start("2")
    update.release_lock("2")
    assert update.read_lock("2") is None
    update.acquire_lock("2")  # free again
    update.release_lock("2")


def test_stale_lock_is_ignored(vault):
    path = update.lock_path("2")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"started_at": "2026-01-01T00:00:00"}), encoding="utf-8")
    assert update.read_lock("2") is None
    update.acquire_lock("2")  # replaces the stale lock
    update.release_lock("2")


def test_dry_run_returns_prompt_and_files(vault):
    r = update.start("2", dry_run=True)
    assert r["mode"] == "dry_run"
    assert len(r["files"]) == 2
    assert "Pack" in r["prompt"] and "new.pdf" in r["prompt"]
    assert "## My view" in r["prompt"] and "!old" in r["prompt"]
    assert not update.lock_path("2").exists()


def test_todo_fallback_without_claude(vault, monkeypatch):
    monkeypatch.setattr(update, "CLAUDE_AVAILABLE", lambda: False)
    r = update.start("2")
    assert r["mode"] == "todo"
    tasks = json.loads(todos.TODOS_FILE.read_text(encoding="utf-8"))["tasks"]
    assert len(tasks) == 1
    t = tasks[0]
    assert t["title"] == "Update knowledge: 2 new sources"
    assert t["project"] == "2 - Equity Research"
    assert "Pack/new.pdf" in t["notes"]
    assert not update.lock_path("2").exists()


def test_launch_failure_falls_back_to_todo_and_frees_lock(vault, monkeypatch):
    from modules.agents import background

    monkeypatch.setattr(update, "CLAUDE_AVAILABLE", lambda: True)

    def boom(**_kw):
        raise OSError("no python")

    monkeypatch.setattr(background, "launch", boom)
    r = update.start("2")
    assert r["mode"] == "todo"
    assert update.read_lock("2") is None


def test_start_launches_background_run(vault, monkeypatch):
    from modules.agents import background

    calls = {}
    monkeypatch.setattr(update, "CLAUDE_AVAILABLE", lambda: True)

    def fake_launch(**kw):
        calls.update(kw)
        return {"run_id": "r1", "pid": os.getpid()}

    monkeypatch.setattr(background, "launch", fake_launch)
    r = update.start("2")
    assert r == {"mode": "run", "run_id": "r1", "files": r["files"]}
    assert calls["callable_name"] == "run_update"
    assert calls["args"][1] == ["2 - Market Research/Pack/new.pdf", "2 - Market Research/same_day_after.md"]
    assert update.read_lock("2")["run_id"] == "r1"
    update.release_lock("2")


def test_run_update_releases_lock_on_failure(vault, monkeypatch):
    from modules.agents import claude_cli

    update.acquire_lock("2")

    def fail(*_a, **_kw):
        raise RuntimeError("claude -p failed")

    monkeypatch.setattr(claude_cli, "run_claude", fail)
    with pytest.raises(RuntimeError):
        update.run_update("2", ["2 - Market Research/Pack/new.pdf"])
    assert update.read_lock("2") is None


def test_api_pending_and_dry_run(vault):
    from backend.main import app

    client = TestClient(app)
    r = client.get("/api/projects/2/knowledge/pending")
    assert r.status_code == 200 and r.json()["total"] == 2
    r = client.post("/api/projects/2/knowledge/update?dry_run=1")
    assert r.status_code == 200 and r.json()["mode"] == "dry_run"
    assert client.post("/api/projects/6/knowledge/update").status_code == 404
    update.acquire_lock("2")
    assert client.post("/api/projects/2/knowledge/update").status_code == 409
    update.release_lock("2")
