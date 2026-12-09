"""Tests for the focus header store + API (``focus.json``; never the real vault)."""
from __future__ import annotations

import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api import focus as focus_api
from modules.focus import store


@pytest.fixture
def focus_file(tmp_path, monkeypatch):
    folder = tmp_path / "2 - Life Plan"
    folder.mkdir()
    (folder / "M4_Career_Paths.html").write_text("<html></html>", encoding="utf-8")
    (folder / "M3_Money_Plan.html").write_text("<html></html>", encoding="utf-8")
    path = folder / "focus.json"
    path.write_text(
        json.dumps({
            "updated": "2026-12-01",
            "owner": "chat-claude",
            "focus": [{"id": "career", "title": "Career", "statement": "Be the best.",
                       "link_label": "Career paths", "link": "M4_Career_Paths.html", "extra": 1}],
        }),
        encoding="utf-8",
    )
    monkeypatch.setattr(store, "FOCUS_FILE", path)
    monkeypatch.setattr(store, "VAULT_PATH", tmp_path)
    return path


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(focus_api.router, prefix="/api/focus")
    return TestClient(app)


def test_get_reads_file(focus_file, client):
    data = client.get("/api/focus").json()
    assert data["focus"][0]["statement"] == "Be the best."
    assert data["focus"][0]["open_path"] == "2 - Life Plan/M4_Career_Paths.html"
    assert data["files"] == ["M3_Money_Plan.html", "M4_Career_Paths.html"]
    assert data["max_items"] == 3


def test_get_missing_file_is_empty(tmp_path, monkeypatch, client):
    monkeypatch.setattr(store, "FOCUS_FILE", tmp_path / "nope" / "focus.json")
    data = client.get("/api/focus").json()
    assert data["focus"] == []
    assert data["files"] == []


def test_put_writes_backup_and_keeps_unknown_keys(focus_file, client):
    before = focus_file.read_text(encoding="utf-8")
    res = client.put("/api/focus", json={"focus": [
        {"id": "career", "title": "Career", "statement": "Top career in PE.",
         "link_label": "Career paths", "link": "M4_Career_Paths.html"},
        {"title": "Equity", "statement": "Put capital to work.", "link": "M3_Money_Plan.html"},
    ]})
    assert res.status_code == 200
    doc = json.loads(focus_file.read_text(encoding="utf-8"))
    assert doc["owner"] == "chat-claude"
    assert doc["updated"] != "2026-12-01"
    assert doc["focus"][0]["statement"] == "Top career in PE."
    assert doc["focus"][0]["extra"] == 1
    assert doc["focus"][1]["id"] == "equity"
    assert "open_path" not in doc["focus"][0]  # derived, never stored
    backup = focus_file.with_name("focus.backup.json")
    assert backup.read_text(encoding="utf-8") == before


def test_put_max_three(focus_file, client):
    items = [{"title": f"T{i}", "statement": f"S{i}"} for i in range(4)]
    res = client.put("/api/focus", json={"focus": items})
    assert res.status_code == 400
    assert "3" in res.json()["detail"]
    assert json.loads(focus_file.read_text(encoding="utf-8"))["focus"][0]["id"] == "career"


def test_put_rejects_empty_statement_and_path_links(focus_file, client):
    assert client.put("/api/focus", json={"focus": [{"title": "x", "statement": " "}]}).status_code == 400
    bad = {"title": "x", "statement": "y", "link": "../secret.md"}
    assert client.put("/api/focus", json={"focus": [bad]}).status_code == 400


def test_put_empty_list_ok(focus_file, client):
    assert client.put("/api/focus", json={"focus": []}).status_code == 200
    assert json.loads(focus_file.read_text(encoding="utf-8"))["focus"] == []
