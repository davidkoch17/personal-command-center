"""Tests for the ideas hub (``modules.projects.ideas_hub`` + ``/api/ideas/hub``); never the real vault."""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api import ideas as ideas_api
from modules.projects import ideas_hub as hub

NEW = """---
idea: Padel Accessories
status: exploring
group: products & brands
one_liner: Grips and bags for padel players.
added: 2026-05-30
updated: 2026-12-10
next_step: Ask three shops about margins
---
# Padel Accessories

## Short version
A brand for padel accessories.

## 2026-12-10 - Market size
| Market | Size |
|---|---|
| DE | ✓ big |

```chart
Data/market.chart.json
```

## Open questions
- Who makes the grips?

## Decision
Not yet.
"""

OLD = """# MASTER — Honey Premium Product

**Added:** 2026-05-30
**Status:** Pipeline — parked, not active
**Last reviewed:** 2026-06-05

## TL;DR
Premium honey product.

## Next step
- Lock the positioning.

## Files
- `01_Idea_Brief.md`
"""

GO = """---
idea: Parking
status: go
waiting_for: Interview Prep Book
one_liner: Smart parking.
updated: 2026-12-01
---
# Parking

## Short version
Operate lots.

## Decision
Go on 2026-12-01: [[1 - Projects/11 - Smart Parking/99 - System/_overview|Smart Parking]]
"""


@pytest.fixture
def ideas(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "1 - Projects" / "8 - Ideas"
    for name, text in [("3 - Padel Accessories", NEW), ("4 - Honey Premium", OLD), ("2 - Parking", GO)]:
        (root / name).mkdir(parents=True)
        (root / name / "MASTER.md").write_text(text, encoding="utf-8")
    (root / "3 - Padel Accessories" / "Data").mkdir()
    (root / "3 - Padel Accessories" / "Data" / "market.chart.json").write_text(
        json.dumps({"title": "Market", "type": "bar", "x": ["DE"], "series": [{"name": "m", "values": [1]}],
                    "source": "x"}), encoding="utf-8")
    (root / "3 - Padel Accessories" / "01_Idea_Brief.md").write_text("brief", encoding="utf-8")
    (root / "3 - Padel Accessories" / "!old").mkdir()
    (root / "3 - Padel Accessories" / "!old" / "old.md").write_text("x", encoding="utf-8")
    for skip in ("!old", "99 - System", "Others"):
        (root / skip).mkdir()
    monkeypatch.setattr(hub, "IDEAS_ROOT", root)
    monkeypatch.setattr(hub, "VAULT_ROOT", tmp_path)
    return root


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(ideas_api.router, prefix="/api/ideas")
    return TestClient(app)


def test_parse_new_template():
    p = hub.parse_master(NEW)
    assert p["name"] == "Padel Accessories"
    assert p["status"] == "validating"  # old value, read as alias
    assert p["group"] == "Products & Brands" and p["group_index"] == 2
    assert p["one_liner"] == "Grips and bags for padel players."
    assert p["updated"] == "2026-12-10"
    assert p["next_step"] == "Ask three shops about margins"
    assert p["short_version"] == "A brand for padel accessories."
    assert [s["title"] for s in p["sections"]] == [
        "Short version", "2026-12-10 - Market size", "Open questions", "Decision"]
    assert "```chart" in p["sections"][1]["md"]
    assert p["project_link"] is None


def test_parse_old_master_fallbacks():
    p = hub.parse_master(OLD)
    assert p["name"] == "Honey Premium Product"
    assert p["status"] == "paused"
    assert p["group"] == "Other" and p["group_index"] == 4
    assert p["short_version"] == "Premium honey product."
    assert p["added"] == "2026-05-30"
    assert p["updated"] == "2026-06-05"
    assert p["next_step"] == "Lock the positioning."


@pytest.mark.parametrize("raw,want", [
    ("Pipeline — brief locked, ready for validation rails", "validating"),
    ("killed 2026-06", "closed"), ("GO", "go"), ("", "inbox"), ("something", "inbox"),
    ("exploring", "validating"), ("parked", "paused"), ("killed", "closed"),
    ("validating", "validating"), ("Paused", "paused"), ("closed", "closed"),
    ("Pipeline — parked, not active", "paused"), ("on pause until 2027", "paused"),
    ("dropped in June", "closed"), ("Closed: no market", "closed"), ("still exploring", "validating"),
])
def test_status_from_text(raw, want):
    assert hub.status_from_text(raw) == want


def test_go_links_project():
    assert hub.parse_master(GO)["project_link"] == {"id": "11", "name": "Smart Parking", "to": "/projects/11"}


def test_list_skips_system_folders(ideas, client):
    data = client.get("/api/ideas/hub").json()
    assert [i["folder"] for i in data] == ["2 - Parking", "3 - Padel Accessories", "4 - Honey Premium"]
    padel = data[1]
    assert padel["sections"] == [{"title": t} for t in
                                 ["Short version", "2026-12-10 - Market size", "Open questions", "Decision"]]
    assert [f["name"] for f in padel["files"]] == ["01_Idea_Brief.md"]  # not MASTER, !old or Data
    assert padel["files"][0]["path"] == "1 - Projects/8 - Ideas/3 - Padel Accessories/01_Idea_Brief.md"
    assert "content" not in padel


def test_detail_and_data(ideas, client):
    d = client.get("/api/ideas/hub/3 - Padel Accessories").json()
    assert d["content"].startswith("---\nidea: Padel Accessories")
    assert d["body"].lstrip().startswith("# Padel Accessories")
    assert d["sections"][0]["md"] == "A brand for padel accessories."
    chart = client.get("/api/ideas/hub/3 - Padel Accessories/data", params={"path": "Data/market.chart.json"})
    assert chart.status_code == 200 and chart.json()["title"] == "Market"
    assert client.get("/api/ideas/hub/3 - Padel Accessories/data", params={"path": "../x.json"}).status_code == 400
    assert client.get("/api/ideas/hub/3 - Padel Accessories/data", params={"path": "Data/no.json"}).status_code == 404
    assert client.get("/api/ideas/hub/nope").status_code == 404
    assert client.get("/api/ideas/hub/!old").status_code == 404


def test_create_idea(ideas, client):
    res = client.post("/api/ideas/hub", json={"name": "Coffee: Roastery", "one_liner": "Beans, roasted."})
    assert res.status_code == 200, res.text
    assert res.json()["folder"] == "5 - Coffee Roastery"
    text = (ideas / "5 - Coffee Roastery" / "MASTER.md").read_text(encoding="utf-8")
    p = hub.parse_master(text)
    assert p["status"] == "inbox" and p["name"] == "Coffee Roastery" and p["one_liner"] == "Beans, roasted."
    assert p["added"] == date.today().isoformat()
    assert [s["title"] for s in p["sections"]] == ["Short version", "Open questions", "Decision"]
    assert client.post("/api/ideas/hub", json={"name": "coffee roastery"}).status_code == 400
    assert client.post("/api/ideas/hub", json={"name": "  "}).status_code == 400


def _master(ideas: Path, folder: str) -> str:
    return (ideas / folder / "MASTER.md").read_text(encoding="utf-8")


def test_list_has_groups(ideas, client):
    data = {i["folder"]: i for i in client.get("/api/ideas/hub").json()}
    assert data["3 - Padel Accessories"]["group"] == "Products & Brands"
    assert data["3 - Padel Accessories"]["group_index"] == 2
    assert data["4 - Honey Premium"]["group"] == "Other"
    assert data["4 - Honey Premium"]["group_index"] == 4


def test_set_status_changes_only_frontmatter(ideas, client):
    before = _master(ideas, "3 - Padel Accessories")
    res = client.patch("/api/ideas/hub/3 - Padel Accessories/status", json={"status": "inbox"})
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "inbox"
    after = _master(ideas, "3 - Padel Accessories")
    today = date.today().isoformat()
    assert after == before.replace("status: exploring", "status: inbox").replace(
        "updated: 2026-12-10", f"updated: {today}")
    olds = list((ideas / "3 - Padel Accessories" / "!old").glob("MASTER_*.md"))
    assert len(olds) == 1 and olds[0].read_text(encoding="utf-8") == before


def test_set_status_reason_goes_to_decision(ideas, client):
    res = client.patch("/api/ideas/hub/3 - Padel Accessories/status",
                       json={"status": "paused", "reason": "  no time\nuntil spring "})
    assert res.status_code == 200, res.text
    text = _master(ideas, "3 - Padel Accessories")
    today = date.today().isoformat()
    assert "status: paused" in text
    assert text.endswith(f"## Decision\nNot yet.\n- {today} - Paused: no time until spring\n")
    p = hub.parse_master(text)
    assert p["sections"][-1]["md"] == f"Not yet.\n- {today} - Paused: no time until spring"
    assert "```chart\nData/market.chart.json\n```" in text  # body untouched


def test_set_status_errors(ideas, client):
    before = _master(ideas, "3 - Padel Accessories")
    for body in ({"status": "closed"}, {"status": "go", "reason": "  "}, {"status": "paused"},
                 {"status": "parked", "reason": "x"}, {"status": "nonsense"}):
        assert client.patch("/api/ideas/hub/3 - Padel Accessories/status", json=body).status_code == 400, body
    assert _master(ideas, "3 - Padel Accessories") == before
    assert not (ideas / "3 - Padel Accessories" / "!old" / "MASTER_x.md").exists()
    assert client.patch("/api/ideas/hub/nope/status", json={"status": "inbox"}).status_code == 404


def test_set_status_old_master_gets_frontmatter_and_decision(ideas, client):
    res = client.patch("/api/ideas/hub/4 - Honey Premium/status", json={"status": "closed", "reason": "No edge"})
    assert res.status_code == 200, res.text
    text = _master(ideas, "4 - Honey Premium")
    assert text.startswith("---\nidea: Honey Premium Product\nstatus: closed\n")
    today = date.today().isoformat()
    p = hub.parse_master(text)
    assert p["status"] == "closed" and p["updated"] == today and p["added"] == "2026-05-30"
    assert p["short_version"] == "Premium honey product."
    assert text.endswith(f"## Decision\n- {today} - Closed: No edge\n")
    assert "**Status:** Pipeline — parked, not active" in text  # old body kept as is


def test_set_status_keeps_crlf(ideas, client):
    path = ideas / "3 - Padel Accessories" / "MASTER.md"
    path.write_bytes(NEW.replace("\n", "\r\n").encode("utf-8"))
    client.patch("/api/ideas/hub/3 - Padel Accessories/status", json={"status": "go", "reason": "yes"})
    raw = path.read_bytes().decode("utf-8")
    assert "\n" not in raw.replace("\r\n", "")
    assert "status: go\r\n" in raw and raw.endswith("- Go: yes\r\n")


@pytest.fixture
def templates(ideas: Path) -> Path:
    vault = ideas.parent.parent
    tdir = vault / "99 - System" / "Templates" / "Project"
    tdir.mkdir(parents=True)
    comment = "<!-- Template. Replace every {{PLACEHOLDER}} and remove this comment. -->\n"
    (tdir / "_overview.template.md").write_text(
        "---\nproject: {{PROJECT_NAME}}\nstatus: active\nupdated: {{DATE}}\n---\n" + comment
        + "# {{PROJECT_NAME}} – Overview\n> {{DESCRIPTION}} (\"{{FOLDER}}\")\n## 🕒 Recent activity\n"
          "- **DD.MM.** Project set up\n", encoding="utf-8")
    (tdir / "CLAUDE.template.md").write_text(comment + "# {{PROJECT_NAME}}\nGoal: {{GOAL}}\n", encoding="utf-8")
    for name in ("README", "Project_Log", "_handover", "_claude_project_instructions"):
        (tdir / f"{name}.template.md").write_text(comment + "# {{PROJECT_NAME}}\n", encoding="utf-8")
    (ideas.parent / "10 - Personal Brand").mkdir()
    return tdir


def test_promote_creates_project(ideas, templates, client):
    assert client.post("/api/ideas/hub/3 - Padel Accessories/promote").status_code == 400  # not go
    client.patch("/api/ideas/hub/3 - Padel Accessories/status", json={"status": "go", "reason": "test passed"})
    res = client.post("/api/ideas/hub/3 - Padel Accessories/promote")
    assert res.status_code == 200, res.text
    out = res.json()
    assert out["id"] == "11" and out["folder"] == "11 - Padel Accessories" and out["to"] == "/projects/11"
    assert out["manual_steps"]
    sysdir = ideas.parent / "11 - Padel Accessories" / "99 - System"
    assert sorted(f.name for f in sysdir.iterdir()) == sorted(
        ["_overview.md", "CLAUDE.md", "README.md", "Project_Log.md", "_handover.md", "_claude_project_instructions.md"])
    ov = (sysdir / "_overview.md").read_text(encoding="utf-8")
    today = date.today()
    assert ov.startswith(f"---\nproject: Padel Accessories\nstatus: active\ngroup: Capital · Business\n"
                         f"updated: {today.isoformat()}\n---\n# Padel Accessories")
    assert "Grips and bags for padel players. (\"11 - Padel Accessories\")" in ov
    assert f"**{today.strftime('%d.%m.')}** Project set up" in ov and "<!--" not in ov
    assert "{{GOAL}}" in (sysdir / "CLAUDE.md").read_text(encoding="utf-8")  # left for David
    assert "<!--" in (sysdir / "CLAUDE.md").read_text(encoding="utf-8")
    idea = hub.parse_master(_master(ideas, "3 - Padel Accessories"))
    assert idea["project_link"] == {"id": "11", "name": "Padel Accessories", "to": "/projects/11"}
    assert out["idea"]["project_link"]["id"] == "11"
    # second promote: already linked → 409, nothing new created
    assert client.post("/api/ideas/hub/3 - Padel Accessories/promote").status_code == 409
    assert not (ideas.parent / "12 - Padel Accessories").exists()


def test_promote_never_overwrites(ideas, templates, client):
    (ideas.parent / "12 - Parking").mkdir()
    (ideas.parent / "12 - Parking" / "keep.md").write_text("mine", encoding="utf-8")
    # Parking is "go" already but its Decision links project 11 → 409
    assert client.post("/api/ideas/hub/2 - Parking/promote").status_code == 409
    path = ideas / "2 - Parking" / "MASTER.md"
    path.write_text(GO.replace("Go on 2026-12-01: [[1 - Projects/11 - Smart Parking/99 - System/_overview|Smart Parking]]",
                               "Go."), encoding="utf-8")
    assert client.post("/api/ideas/hub/2 - Parking/promote").status_code == 409  # "12 - Parking" exists
    assert (ideas.parent / "12 - Parking" / "keep.md").read_text(encoding="utf-8") == "mine"
    assert not (ideas.parent / "13 - Parking").exists()


OVERVIEW = """---
project: Ideas
status: active
updated: 2026-12-11
next_action: "AI History Channel - ask compliance"
---
# Ideas – Overview

## 🧭 Status
**What is running:** AI History Channel.

**Next action:** ask compliance.

## ✅ Open
- [ ] x
"""


def test_overview_present(ideas, client):
    (ideas / "99 - System" / "_overview.md").write_text(OVERVIEW, encoding="utf-8")
    out = client.get("/api/ideas/overview").json()
    assert out == {"updated": "2026-12-11", "next_action": "AI History Channel - ask compliance",
                   "status_md": "**What is running:** AI History Channel.\n\n**Next action:** ask compliance."}


def test_overview_fallback_and_missing(ideas, client):
    assert client.get("/api/ideas/overview").json() == {"updated": None, "next_action": None, "status_md": None}
    (ideas / "_overview.md").write_text(OVERVIEW.replace("## 🧭 Status", "## Something"), encoding="utf-8")
    out = client.get("/api/ideas/overview").json()
    assert out["next_action"] == "AI History Channel - ask compliance" and out["status_md"] is None


def test_create_idea_with_group(ideas, client):
    res = client.post("/api/ideas/hub", json={"name": "Podcast", "group": "content & media"})
    assert res.status_code == 200 and res.json()["group"] == "Content & Media"
    assert "group: Content & Media\n" in _master(ideas, "5 - Podcast")
    res = client.post("/api/ideas/hub", json={"name": "Misc"})
    assert res.json()["group"] == "Other"


def test_migrate_statuses(ideas):
    assert hub.migrate_statuses() == [{"folder": "3 - Padel Accessories", "old": "exploring", "new": "validating"}]
    assert "status: exploring" in _master(ideas, "3 - Padel Accessories")  # dry run
    before = _master(ideas, "3 - Padel Accessories")
    hub.migrate_statuses(apply=True)
    after = _master(ideas, "3 - Padel Accessories")
    assert after == before.replace("status: exploring", "status: validating")
    assert len(list((ideas / "3 - Padel Accessories" / "!old").glob("MASTER_*.md"))) == 1
    assert hub.migrate_statuses() == []


def test_waiting_for(ideas, client):
    assert hub.parse_master(GO)["waiting_for"] == "Interview Prep Book"
    assert hub.parse_master(NEW)["waiting_for"] is None
    data = {i["folder"]: i for i in client.get("/api/ideas/hub").json()}
    assert data["2 - Parking"]["waiting_for"] == "Interview Prep Book"
    assert data["3 - Padel Accessories"]["waiting_for"] is None
    assert client.get("/api/ideas/hub/2 - Parking").json()["waiting_for"] == "Interview Prep Book"
