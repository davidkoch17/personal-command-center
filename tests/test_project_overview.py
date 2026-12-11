"""Tests for modules.projects.overview — parser + the two surgical writers."""
from __future__ import annotations

import difflib
import os
import time
from datetime import date, datetime
from pathlib import Path

import pytest

from modules.projects import overview as ov

TODAY = date(2026, 11, 15)

SAMPLE = r"""---
project: Beispielprojekt
status: active
updated: 2026-11-01
next_action: Mit Anna telefonieren
review_by: 2026-11-10
---

# Beispielprojekt – Overview
↩ [[Home]]

> Intro-Text
> zweite Zeile

## 🧭 Status
**Was gerade läuft:** Vertrag wird geprüft.

**Nächste Aktion:** Anna anrufen.

## ✅ Offen
**🔴 Dringend**
- [ ] Vertrag unterschreiben
- [x] Angebot einholen

**Warten** (Detail: irgendwo)
- [ ] ⏳ Antwort von Bob
- [ ] **Fett:** mit Formatierung

## 🕒 Letzte Aktivität
- **15.11.** Angebot eingeholt
- **03.–04.10.** Zwei Tage gearbeitet
- **Juni** Start
- **20.12.** Letztes Jahr

## 📝 Notizen & Entscheidungen
- **Entscheidung:** kein Widerruf.

## 📂 Wo liegt was
| Ordner | Inhalt |
|---|---|
| `1 - Admin` | Verträge |
| `fehlt` | gibt es nicht |
| Reisen | [[Trips\|Trips]] (alt) |

## 💬 Updates
<!-- Schreib hier rein. -->

---
<sub>Footer</sub>
"""


@pytest.fixture()
def project(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "1 - Projects"
    folder = root / "9 - Beispiel"
    (folder / "1 - Admin").mkdir(parents=True)
    (root / "Claude outputs").mkdir()
    (folder / "_overview.md").write_text(SAMPLE, encoding="utf-8", newline="")
    monkeypatch.setattr(ov, "PROJECTS_ROOT", root)
    monkeypatch.setattr(ov, "VAULT_ROOT", tmp_path)
    return folder


def _read(p: Path) -> str:
    with p.open("r", encoding="utf-8", newline="") as fh:
        return fh.read()


def _changed_lines(before: str, after: str) -> list[str]:
    return [
        l for l in difflib.unified_diff(before.splitlines(), after.splitlines(), lineterm="", n=0)
        if l[:1] in "+-" and not l.startswith(("+++", "---"))
    ]


# --- parser ------------------------------------------------------------------
def test_parse_frontmatter_and_sections(project: Path) -> None:
    data = ov.read_overview("9", today=TODAY)
    assert data["id"] == "9"
    assert data["name"] == "Beispielprojekt"
    assert data["status"] == "active"
    assert data["updated"] == "2026-11-01"
    assert data["review_by"] == "2026-11-10"
    assert data["status_section"]["current"] == "Vertrag wird geprüft."
    assert data["status_section"]["next_action"] == "Anna anrufen."
    assert "kein Widerruf" in data["notes_md"]
    assert data["updates"] == []
    assert data["intro"] == {"quote": ["Intro-Text", "zweite Zeile"], "nav": ["↩ [[Home]]"]}


def test_parse_open_items_groups_and_waiting(project: Path) -> None:
    items = ov.read_overview("9", today=TODAY)["open"]
    assert [i["text"] for i in items] == [
        "Vertrag unterschreiben", "Angebot einholen", "⏳ Antwort von Bob", "**Fett:** mit Formatierung",
    ]
    assert [i["checked"] for i in items] == [False, True, False, False]
    assert items[0]["group"] == "🔴 Dringend"
    assert items[2]["group"] == "Warten" and items[2]["group_note"] == "(Detail: irgendwo)"
    assert items[2]["waiting"] and not items[0]["waiting"]


def test_parse_activity_dates(project: Path) -> None:
    act = ov.read_overview("9", today=TODAY)["activity"]
    assert act[0] == {"date_raw": "15.11.", "date": "2026-11-15", "text": "Angebot eingeholt"}
    assert act[1]["date"] == "2026-10-04"  # range -> last day
    assert act[2]["date"] is None and act[2]["text"] == "Start"
    assert act[3]["date"] == "2025-12-20"  # future day/month -> previous year


def test_parse_files_table(project: Path) -> None:
    table = ov.read_overview("9", today=TODAY)["files_table"]
    assert table["headers"] == ["Ordner", "Inhalt"]
    assert table["rows"][0]["is_dir"] and table["rows"][0]["vault_path"] == "1 - Projects/9 - Beispiel/1 - Admin"
    assert table["rows"][1]["path"] is None
    assert table["rows"][2]["cells"] == ["Reisen", "[[Trips|Trips]] (alt)"]  # escaped pipe kept in cell


def test_parse_is_robust_to_garbage() -> None:
    for text in ["", "no frontmatter at all", "---\n: : bad yaml [\n---\n## ✅\n- [ ] x", "## random\ntext"]:
        data = ov.parse_overview(text, None, TODAY)
        assert isinstance(data["open"], list)
    assert ov.parse_overview("---\n: : bad yaml [\n---\n## ✅ Offen\n- [ ] x", None, TODAY)["open"][0]["text"] == "x"


def test_missing_overview_file(project: Path) -> None:
    (project.parent / "10 - Leer").mkdir()
    data = ov.read_overview("10", today=TODAY)
    assert data["exists"] is False and data["open"] == [] and data["name"] == "Leer"
    assert any(c["id"] == "10" for c in ov.list_projects(TODAY))


def test_project_id_resolution(project: Path) -> None:
    for pid in ("9", "09", "9 - Beispiel", "09_Beispiel"):
        assert ov.project_dir(pid) == project
    with pytest.raises(FileNotFoundError):
        ov.project_dir("42")


def test_cards_flags_and_sorting(project: Path) -> None:
    other = project.parent / "2 - Pausiert"
    other.mkdir()
    (other / "_overview.md").write_text(
        "---\nstatus: paused\nreview_by: 2026-12-31\n---\n## 🕒 Aktivität\n- **14.11.** x\n", encoding="utf-8"
    )
    cards = ov.list_projects(TODAY)
    assert [c["id"] for c in cards] == ["9", "2"]  # review due first
    c9 = cards[0]
    assert c9["review_due"] is True
    assert c9["open_count"] == 2 and c9["waiting_count"] == 1
    assert c9["last_activity"]["date_raw"] == "15.11."
    assert c9["stale"] is False
    assert all(c["id"] != "Claude outputs" for c in cards)


def test_stale_when_activity_and_files_old(project: Path) -> None:
    text = SAMPLE.replace("- **15.11.** Angebot eingeholt\n", "")
    (project / "_overview.md").write_text(text, encoding="utf-8")
    old = time.mktime(datetime(2026, 9, 1).timetuple())
    f = project / "1 - Admin" / "vertrag.pdf"
    f.write_text("x")
    os.utime(f, (old, old))
    card = next(c for c in ov.list_projects(TODAY) if c["id"] == "9")
    assert card["last_touch"] == "2026-10-04"
    assert card["stale"] is True


# --- recent files ------------------------------------------------------------
def test_recent_files_excludes(project: Path) -> None:
    keep = project / "1 - Admin" / "vertrag.pdf"
    keep.write_text("abc")
    for rel in ["!old/alt.md", ".obsidian/x.json", "a.md.bak", "b.bak-2026", "_bootstrap.py",
                ".status.json", "CacheClip/c.bin", "DaVinci Resolve Project Backups/p.drp", "x.status.json"]:
        p = project / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("x")
    files = ov.recent_files("9")
    assert [f["rel_path"] for f in files] == ["1 - Admin/vertrag.pdf"]
    assert files[0]["size"] == 3
    assert ov.recent_files("9", limit=0) == []


# --- writers -------------------------------------------------------------------
def test_toggle_roundtrip_changes_only_that_line(project: Path) -> None:
    path = project / "_overview.md"
    before = _read(path)
    res = ov.toggle_item("9", 0, "Vertrag unterschreiben", today=TODAY)
    assert res["checked"] is True
    after = _read(path)
    assert sorted(_changed_lines(before, after)) == sorted([
        "-updated: 2026-11-01", "-- [ ] Vertrag unterschreiben",
        "+updated: 2026-11-15", "+- [x] Vertrag unterschreiben",
    ])
    assert (project / "_overview.md.bak").exists()
    assert _read(project / "_overview.md.bak") == before
    ov.toggle_item("9", "Vertrag unterschreiben", today=TODAY)
    assert _read(path) == before.replace("updated: 2026-11-01", "updated: 2026-11-15")


def test_toggle_by_text_with_formatting_and_index_mismatch(project: Path) -> None:
    # Stale index (as if Claude inserted a line meanwhile) -> falls back to the text.
    res = ov.toggle_item("9", 0, "**Fett:** mit Formatierung", today=TODAY)
    assert res["index"] == 3 and res["checked"] is True
    with pytest.raises(ov.OverviewError):
        ov.toggle_item("9", 0, "gibt es nicht", today=TODAY)


def test_append_update_inserts_one_line(project: Path) -> None:
    path = project / "_overview.md"
    before = _read(path)
    ov.append_update("9", "Payroll angerufen,\n warte auf Rückmeldung", now=datetime(2026, 11, 16, 9, 5))
    after = _read(path)
    assert _changed_lines(before, after) == [
        "-updated: 2026-11-01",
        "+updated: 2026-11-16",
        "+- 16.11. 09:05 – Payroll angerufen, warte auf Rückmeldung",
    ]
    lines = after.splitlines()
    assert lines[lines.index("<!-- Schreib hier rein. -->") + 1].startswith("- 16.11. 09:05")
    ov.append_update("9", "zweites", now=datetime(2026, 11, 16, 10, 0))
    data = ov.read_overview("9", today=TODAY)
    assert data["updates"] == [
        "- 16.11. 09:05 – Payroll angerufen, warte auf Rückmeldung", "- 16.11. 10:00 – zweites",
    ]
    assert "<sub>Footer</sub>" in _read(path).splitlines()[-1]
    with pytest.raises(ov.OverviewError):
        ov.append_update("9", "   ")


def test_writes_preserve_crlf(project: Path) -> None:
    path = project / "_overview.md"
    path.write_bytes(SAMPLE.replace("\n", "\r\n").encode("utf-8"))
    before = path.read_bytes()
    ov.toggle_item("9", 0, "Vertrag unterschreiben", today=TODAY)
    ov.toggle_item("9", 0, "Vertrag unterschreiben", today=TODAY)
    ov.append_update("9", "x", now=datetime(2026, 11, 1, 8, 0))
    after = path.read_bytes()
    assert b"\n" not in after.replace(b"\r\n", b"")
    assert after.replace("- 01.11. 08:00 – x\r\n".encode(), b"") == before


# --- status / order frontmatter writes (projects page) ------------------------
def test_set_meta_changes_only_frontmatter_lines(project: Path) -> None:
    path = project / "_overview.md"
    before = _read(path)
    res = ov.set_meta("9", status="paused", order=20, today=TODAY)
    assert (res["status"], res["order"], res["changed"]) == ("paused", 20, True)
    after = _read(path)
    assert sorted(_changed_lines(before, after)) == sorted([
        "-status: active", "+status: paused",
        "-updated: 2026-11-01", "+updated: 2026-11-15",
        "+order: 20",  # missing key is inserted before the closing ---
    ])
    assert after.split("\n---\n", 1)[1] == before.split("\n---\n", 1)[1]  # body untouched
    assert _read(project / "_overview.md.bak") == before
    # Changing order again rewrites only that line; same values write nothing.
    ov.set_meta("9", order=30, today=TODAY)
    assert _changed_lines(after, _read(path)) == ["-order: 20", "+order: 30"]
    assert ov.set_meta("9", status="paused", order=30, today=TODAY)["changed"] is False
    assert ov.read_overview("9")["order"] == 30


def test_set_meta_validates(project: Path) -> None:
    with pytest.raises(ov.OverviewError):
        ov.set_meta("9", status="someday")
    with pytest.raises(ov.OverviewError):
        ov.set_meta("9", order="x")  # type: ignore[arg-type]
    with pytest.raises(ov.OverviewError):
        ov.set_meta("9")


def test_reorder_endpoint(project: Path) -> None:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from backend.api import projects as projects_api

    other = project.parent / "3 - Zweites"
    other.mkdir()
    (other / "_overview.md").write_text(SAMPLE.replace("Beispielprojekt", "Zweites"), encoding="utf-8", newline="")
    app = FastAPI()
    app.include_router(projects_api.router, prefix="/api/projects")
    client = TestClient(app)

    r = client.post("/api/projects/reorder", json=[{"id": "9", "order": 10}, {"id": "3", "order": 20, "status": "waiting"}])
    assert r.status_code == 200
    assert ov.read_overview("9")["order"] == 10 and ov.read_overview("9")["status"] == "active"
    assert (ov.read_overview("3")["order"], ov.read_overview("3")["status"]) == (20, "waiting")

    before = _read(project / "_overview.md")
    bad = client.post("/api/projects/reorder", json=[{"id": "9", "order": 50}, {"id": "3", "order": 60, "status": "nope"}])
    assert bad.status_code == 400
    assert _read(project / "_overview.md") == before  # validated before any write
    assert client.post("/api/projects/reorder", json=[{"id": "42", "order": 10}]).status_code == 404

    r = client.patch("/api/projects/9", json={"status": "done"})
    assert r.status_code == 200 and ov.read_overview("9")["status"] == "done"
    assert client.patch("/api/projects/9", json={"status": "later"}).status_code == 400


# --- decision / cash frontmatter, _roadmap.json, bp_summary.json --------------
FIXTURES = Path(__file__).parent / "fixtures" / "project_side_files"


def test_decision_and_cash_frontmatter(project: Path) -> None:
    path = project / "_overview.md"
    text = _read(path).replace(
        "review_by: 2026-11-10\n",
        "review_by: 2026-11-10\ndecision: January test or wind-down\ndecision_due: 2026-12-06\n"
        "cash_balance: 1164.06\ncash_as_of: 2026-11-28\ncash_source: Finom business account\n",
    )
    path.write_text(text, encoding="utf-8", newline="")
    ov_ = ov.read_overview("9")
    assert ov_["decision"] == "January test or wind-down"
    assert ov_["decision_due"] == "2026-12-06"
    assert ov_["cash_balance"] == pytest.approx(1164.06)
    assert (ov_["cash_as_of"], ov_["cash_source"]) == ("2026-11-28", "Finom business account")
    # German-format string also works; missing keys are None.
    assert ov._float_or_none("1.164,06 €") == pytest.approx(1164.06)
    path.write_text(SAMPLE, encoding="utf-8", newline="")
    ov_ = ov.read_overview("9")
    assert ov_["decision"] is None and ov_["cash_balance"] is None


def test_roadmap_json_valid_invalid_missing(project: Path) -> None:
    data = ov.read_overview("9")
    assert data["roadmap"] is None and data["roadmap_error"] is None  # missing

    (project / "_roadmap.json").write_text((FIXTURES / "_roadmap.json").read_text(encoding="utf-8"), encoding="utf-8")
    rm = ov.read_overview("9")["roadmap"]
    assert [p["id"] for p in rm["phases"]] == ["P0", "P1", "P2"]
    assert rm["phases"][1]["gate"] == "Go / no-go" and rm["phases"][0]["gate"] is None
    assert [w["id"] for w in rm["workstreams"]] == ["company", "finance", "vehicle"]
    assert rm["workstreams"][0]["doc"] == "09_Roadmap/01_Company.md"
    assert len(rm["steps"]) == 8  # the step without a title is dropped
    step = next(s for s in rm["steps"] if s["id"] == "fin-02")
    assert (step["what"], step["why"], step["status_note"]) == ("Answer the Speyer letter.", "Avoid an estimate.", "Letter not found yet.")
    assert step["doc"] == "09_Roadmap/02_Finance.md#Reply to tax office"
    assert next(s for s in rm["steps"] if s["id"] == "fin-03")["status"] == "open"  # unknown status -> open
    assert rm["alternative"]["title"] == "Wind-down (if no-go)" and len(rm["alternative"]["steps"]) == 2

    (project / "_roadmap.json").write_text("{ not json", encoding="utf-8")
    data = ov.read_overview("9")
    assert data["roadmap"] is None and data["roadmap_error"].startswith("_roadmap.json")

    (project / "_roadmap.json").write_text('{"version": 1}', encoding="utf-8")
    data = ov.read_overview("9")
    assert data["roadmap"] is None and "phases" in data["roadmap_error"]


def test_bp_summary_json(project: Path) -> None:
    data = ov.read_overview("9")
    assert data["bp_summary"] is None and data["bp_summary_error"] is None
    target = project / "08_Strategie_Konzept"
    target.mkdir()
    (target / "bp_summary.json").write_text((FIXTURES / "bp_summary.json").read_text(encoding="utf-8"), encoding="utf-8")
    data = ov.read_overview("9")
    bp = data["bp_summary"]
    assert bp["status"] == "draft" and bp["currency"] == "EUR"
    assert bp["kpis"][0]["values"] == {"worst": 150, "base": 620, "best": 980}
    assert bp["criteria"][1]["op"] == "<="
    assert data["bp_model_path"].endswith("KE_Business_Plan_Model.xlsx") and data["bp_model_exists"] is False
    (target / "bp_summary.json").write_text("[]", encoding="utf-8")
    data = ov.read_overview("9")
    assert data["bp_summary"] is None and "kpis" in data["bp_summary_error"]


def test_roadmap_derived_phase_states(project: Path) -> None:
    """Phase state comes from the steps: done (all done/skipped), current (first not done), future."""
    (project / "_roadmap.json").write_text((FIXTURES / "_roadmap.json").read_text(encoding="utf-8"), encoding="utf-8")
    rm = ov.read_overview("9")["roadmap"]
    assert [(p["id"], p["state"], p["done"], p["total"]) for p in rm["phases"]] == [
        ("P0", "done", 2, 2),  # done + skipped
        ("P1", "current", 0, 3),
        ("P2", "future", 0, 3),
    ]
    assert rm["current_phase"] == "P1"
    assert rm["progress"] == {"phases_done": 1, "phases": 3, "steps_done": 2, "steps": 8}
    # All steps done -> every phase done, no current phase; an empty phase is never "done".
    data, err = ov.parse_roadmap({
        "phases": [{"id": "A"}, {"id": "B"}],
        "steps": [{"title": "x", "phase": "A", "status": "done"}],
    })
    assert err is None
    assert [p["state"] for p in data["phases"]] == ["done", "current"]
    data, _ = ov.parse_roadmap({"phases": [{"id": "A"}], "steps": [{"title": "x", "phase": "A", "status": "skipped"}]})
    assert data["current_phase"] is None and data["progress"]["phases_done"] == 1


# --- business plan contract B v2 + contract C (model tables) -----------------
def _bp_folder(project: Path) -> Path:
    target = project / "6 - Strategie und Business Plan" / "1 - Business Plan"
    target.mkdir(parents=True)
    return target


def test_bp_summary_v2_passes_through_unchanged(project: Path) -> None:
    import json

    raw = json.loads((FIXTURES / "bp_summary_v2.json").read_text(encoding="utf-8"))
    raw["future_field"] = {"kept": True}  # unknown keys must survive
    target = _bp_folder(project)
    (target / "bp_summary.json").write_text(json.dumps(raw), encoding="utf-8")
    data = ov.read_overview("9")
    assert data["bp_summary_error"] is None
    assert data["bp_summary"] == raw  # nothing dropped or changed
    assert data["bp_summary"]["setups"][3]["results"]["best"]["payback"] == 6
    assert data["bp_vault_dir"] == "1 - Projects/9 - Beispiel/6 - Strategie und Business Plan/1 - Business Plan"
    assert data["bp_tables_available"] is False


def test_bp_model_tables(project: Path) -> None:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from backend.api import projects as projects_api

    target = _bp_folder(project)
    (target / "bp_summary.json").write_text((FIXTURES / "bp_summary_v2.json").read_text(encoding="utf-8"), encoding="utf-8")
    app = FastAPI()
    app.include_router(projects_api.router, prefix="/api/projects")
    client = TestClient(app)
    assert client.get("/api/projects/9/bp-tables").status_code == 404  # summary but no tables yet

    (target / "bp_model_tables.json").write_text((FIXTURES / "bp_model_tables.json").read_text(encoding="utf-8"), encoding="utf-8")
    assert ov.read_overview("9")["bp_tables_available"] is True
    body = client.get("/api/projects/9/bp-tables").json()
    names = [s["name"] for s in body["sheets"]]
    assert names == ["Cover", "Outputs", "Scenarios", "Inputs", "Setups", "Unit_Economics", "Setup_Funding", "Monthly", "Annual"]
    ue = next(s for s in body["sheets"] if s["name"] == "Unit_Economics")
    row = next(r for r in ue["rows"] if r["cells"].get("D", {}).get("d") == "Trips per car per month")
    assert row["how"].startswith("[Online hours per car per month]") and "[Inputs: Trips per online hour]" in row["how"]
    assert row["cells"]["I"]["d"] == "199"  # Excel's formatted value, passed through

    (target / "bp_model_tables.json").write_text('{"sheets": 3}', encoding="utf-8")
    assert client.get("/api/projects/9/bp-tables").status_code == 422


# --- project groups ----------------------------------------------------------
def _add_project(root: Path, folder: str, front: str) -> None:
    d = root / folder / "99 - System"
    d.mkdir(parents=True)
    (d / "_overview.md").write_text(f"---\n{front}\n---\n# x\n", encoding="utf-8")


def test_group_parsing_and_normalising() -> None:
    assert ov.parse_overview("---\ngroup: Capital · Business\n---\n")["group"] == "Capital · Business"
    assert ov.parse_overview("---\ngroup: capital - investments\n---\n")["group"] == "Capital · Investments"
    assert ov.parse_overview("---\ngroup: Hobby\n---\n")["group"] is None
    assert ov.parse_overview("---\nstatus: active\n---\n")["group"] is None


def test_invalid_yaml_frontmatter_falls_back_to_flat_keys() -> None:
    text = "---\nstatus: active\ngroup: Career\nnext_action: a · next: b\norder: 40\n---\n"
    data = ov.parse_overview(text)
    assert data["status"] == "active"
    assert data["group"] == "Career"
    assert data["order"] == 40
    assert data["next_action"] == "a · next: b"


def test_group_blocks_order(project: Path) -> None:
    root = project.parent
    _add_project(root, "1 - Alpha", "status: paused\ngroup: Life\norder: 10")
    _add_project(root, "2 - Beta", "status: active\ngroup: Career\norder: 20")
    _add_project(root, "3 - Gamma", "status: active\ngroup: Career\norder: 10")
    _add_project(root, "4 - Delta", "status: done\ngroup: Career\norder: 5")
    _add_project(root, "5 - Eps", "status: active\ngroup: Capital · Business")
    cards = ov.list_projects(TODAY)
    by_id = {c["id"]: c for c in cards}
    assert by_id["2"]["group"] == "Career" and by_id["2"]["group_index"] == 0
    assert by_id["9"]["group"] == "Other" and by_id["9"]["group_index"] == 4
    blocks = ov.group_blocks(cards)
    assert [b["group"] for b in blocks] == ["Career", "Capital · Business", "Life", "Other"]
    assert [c["id"] for c in blocks[0]["cards"]] == ["3", "2", "4"]  # status, then order


def test_projects_in_group(project: Path) -> None:
    root = project.parent
    _add_project(root, "3 - Gamma", "project: Gamma GmbH\ngroup: Capital · Business")
    _add_project(root, "5 - Eps", "group: Capital · Business")
    _add_project(root, "6 - Zeta", "group: Life")
    got = ov.projects_in_group("capital · business")
    assert [(p["id"], p["name"]) for p in got] == [("3", "Gamma GmbH"), ("5", "Eps")]
    assert ov.projects_in_group("nope") == []


def test_is_ideas_flag(project: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert ov.read_overview("9", today=TODAY)["is_ideas"] is False
    monkeypatch.setattr(ov, "IDEAS_ROOT", project)
    assert ov.read_overview("9", today=TODAY)["is_ideas"] is True
