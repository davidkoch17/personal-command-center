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


# --- several links per focus ---------------------------------------------------
@pytest.fixture
def groups(monkeypatch):
    from modules.projects import overview
    monkeypatch.setattr(overview, "projects_in_group", lambda g: [
        {"id": "3", "folder": "3 - Ulli", "name": "Ulli"},
        {"id": "8", "folder": store.IDEAS_PATH.name, "name": "Ideas"},
        {"id": "9", "folder": "9 - K&E Mobility", "name": "K&E Mobility"},
    ] if g == "Capital · Business" else [])


def test_links_and_auto_group(focus_file, client, groups):
    doc = json.loads(focus_file.read_text(encoding="utf-8"))
    doc["focus"][0]["links"] = [
        {"label": "Portfolio", "to": "/portfolio"},
        {"label": "K&E", "to": "/projects/9"},
        {"label": "Money plan", "to": "M3_Money_Plan.html"},
    ]
    doc["focus"][0]["links_auto_group"] = "Capital · Business"
    focus_file.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
    links = client.get("/api/focus").json()["focus"][0]["resolved_links"]
    assert [(l["label"], l["to"], l["kind"]) for l in links] == [
        ("Portfolio", "/portfolio", "route"),
        ("K&E", "/projects/9", "route"),
        ("Money plan", "M3_Money_Plan.html", "file"),
        ("Ulli", "/projects/3", "route"),  # ideas folder and already-linked K&E left out
    ]
    assert links[2]["open_path"] == "2 - Life Plan/M3_Money_Plan.html"


def test_legacy_single_link_is_fallback(focus_file, client):
    links = client.get("/api/focus").json()["focus"][0]["resolved_links"]
    assert [(l["label"], l["to"], l["kind"]) for l in links] == [("Career paths", "M4_Career_Paths.html", "file")]


def test_put_keeps_links_when_absent_and_saves_them_when_sent(focus_file, client):
    doc = json.loads(focus_file.read_text(encoding="utf-8"))
    doc["focus"][0]["links"] = [{"label": "Career", "to": "/projects/4", "x": 1}]
    doc["focus"][0]["links_auto_group"] = "Career"
    focus_file.write_text(json.dumps(doc), encoding="utf-8")
    # an old client without links: stored links stay
    client.put("/api/focus", json={"focus": [{"id": "career", "title": "Career", "statement": "S"}]})
    item = json.loads(focus_file.read_text(encoding="utf-8"))["focus"][0]
    assert item["links"] == [{"label": "Career", "to": "/projects/4", "x": 1}]
    assert item["links_auto_group"] == "Career"
    assert "resolved_links" not in item
    # the editor sends links (empty target rows dropped) and clears the auto group
    res = client.put("/api/focus", json={"focus": [{"id": "career", "title": "Career", "statement": "S",
        "links": [{"label": "Life plan", "to": "/workspace/lebensplan"}, {"label": "x", "to": ""}],
        "links_auto_group": ""}]})
    assert res.status_code == 200
    item = json.loads(focus_file.read_text(encoding="utf-8"))["focus"][0]
    assert item["links"] == [{"label": "Life plan", "to": "/workspace/lebensplan"}]
    assert "links_auto_group" not in item


def test_put_rejects_path_link_targets(focus_file, client):
    bad = {"title": "x", "statement": "y", "links": [{"label": "a", "to": "../x.md"}]}
    assert client.put("/api/focus", json={"focus": [bad]}).status_code == 400
