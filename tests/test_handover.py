"""Tests for modules.projects.handover — the cross-project ``_handover.md`` log."""
from __future__ import annotations

from datetime import date
from pathlib import Path

import pytest

from modules.projects import handover as ho
from modules.projects import overview as ov

SAMPLE = """# K&E Mobility – Handover log
Messages between projects. Newest entry on top.

---

## 2026-11-28 – Personal Admin → K&E Mobility (project kick-off)

**Done today:**
- folder moved

---

## 2026-11-20 – K&E Mobility → Personal Admin (payment due)

Pay the IHK fee from the private account.

## 2026-10-01 – Setup
Old entry without arrow.
"""


@pytest.fixture()
def projects(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "1 - Projects"
    ke = root / "9 - K&E Mobility"
    ke.mkdir(parents=True)
    (root / "5 - Personal Admin").mkdir()
    (ke / "_handover.md").write_text(SAMPLE, encoding="utf-8", newline="")
    monkeypatch.setattr(ov, "PROJECTS_ROOT", root)
    monkeypatch.setattr(ov, "VAULT_ROOT", tmp_path)
    return root


def test_parse_entries(projects: Path) -> None:
    data = ho.read_handover("9")
    assert data["intro"] == "Messages between projects. Newest entry on top."
    first, second, third = data["entries"]
    assert (first["date"], first["from"], first["to"], first["topic"]) == (
        "2026-11-28", "Personal Admin", "K&E Mobility", "project kick-off",
    )
    assert first["body"] == "**Done today:**\n- folder moved"  # trailing --- separator dropped
    assert second["to"] == "Personal Admin" and second["topic"] == "payment due"
    assert (third["date"], third["from"], third["to"]) == ("2026-10-01", "Setup", None)
    assert ho.latest("9")["date"] == "2026-11-28"


def test_missing_file_is_empty(projects: Path) -> None:
    data = ho.read_handover("5")
    assert data["entries"] == [] and data["exists"] is False
    assert ho.latest("5") is None


def test_add_entry_inserts_on_top_only(projects: Path) -> None:
    path = projects / "9 - K&E Mobility" / "_handover.md"
    before = path.read_text(encoding="utf-8")
    ho.add_entry("9", "Call Marc\nabout January.", to="Personal Admin", topic="note", today=date(2026, 11, 29))
    after = path.read_text(encoding="utf-8")
    heading = "## 2026-11-29 – David → Personal Admin (note)\n\nCall Marc\nabout January.\n\n"
    i = before.index("## 2026-11-28")
    assert after == before[:i] + heading + before[i:]  # nothing else changed
    assert (path.parent / "_handover.md.bak").read_text(encoding="utf-8") == before
    assert ho.read_handover("9")["entries"][0]["to"] == "Personal Admin"


def test_add_entry_creates_file_and_defaults_to_own_project(projects: Path) -> None:
    ho.add_entry("5", "First note", today=date(2026, 11, 29))
    entries = ho.read_handover("5")["entries"]
    assert len(entries) == 1
    assert (entries[0]["from"], entries[0]["to"]) == ("David", "Personal Admin")


def test_add_entry_keeps_crlf(projects: Path) -> None:
    path = projects / "9 - K&E Mobility" / "_handover.md"
    path.write_text(SAMPLE.replace("\n", "\r\n"), encoding="utf-8", newline="")
    ho.add_entry("9", "x", today=date(2026, 11, 29))
    raw = path.read_bytes()
    assert b"\r\n" in raw and b"\n" not in raw.replace(b"\r\n", b"")


def test_add_entry_rejects_empty_and_iban(projects: Path) -> None:
    with pytest.raises(ho.HandoverError):
        ho.add_entry("9", "   ")
    with pytest.raises(ho.HandoverError):
        ho.add_entry("9", "pay to DE89 3704 0044 0532 0130 00")


def test_inbox_filters_by_recipient_and_age(projects: Path) -> None:
    hits = ho.inbox("Personal Admin", days=14, today=date(2026, 11, 28))
    assert [(h["date"], h["project_name"]) for h in hits] == [("2026-11-20", "K&E Mobility")]
    assert ho.inbox("Personal Admin", days=5, today=date(2026, 11, 28)) == []


def test_api_routes(projects: Path) -> None:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from backend.api import projects as projects_api

    app = FastAPI()
    app.include_router(projects_api.router, prefix="/api/projects")
    client = TestClient(app)
    r = client.get("/api/projects/9/handover", params={"limit": 2})
    assert r.status_code == 200 and len(r.json()["entries"]) == 2
    r = client.post("/api/projects/9/handover", json={"text": "hello", "to": "Personal Admin"})
    assert r.status_code == 200 and r.json()["to"] == "Personal Admin"
    assert client.post("/api/projects/9/handover", json={"text": ""}).status_code == 400
    assert client.get("/api/projects/42/handover").status_code == 404
    inbox = client.get("/api/projects/handovers/inbox").json()["entries"]
    assert inbox[0]["heading"].endswith("David → Personal Admin")
