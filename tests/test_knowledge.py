"""Tests for modules.knowledge.store — the read-only knowledge base (Datenvertrag D).

Fixtures live in ``tests/fixtures/knowledge/`` and are copied into a temp vault
for every test; the real vault is never touched.
"""
from __future__ import annotations

import shutil
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from modules.knowledge import store
from modules.projects import overview as ov

FIXTURES = Path(__file__).parent / "fixtures" / "knowledge"


@pytest.fixture()
def vault(tmp_path, monkeypatch):
    root = tmp_path / "vault"
    shutil.copytree(FIXTURES, root)
    (root / "1 - Projects" / "5 - Personal Admin").mkdir(exist_ok=True)
    monkeypatch.setattr(ov, "PROJECTS_ROOT", root / "1 - Projects")
    monkeypatch.setattr(ov, "VAULT_ROOT", root)
    monkeypatch.setattr(store, "WATCHLIST_PROVIDER", lambda: ["NVDA", "VST"])
    store.clear_cache()
    yield root
    store.clear_cache()


def _er(vault):
    return store.read_knowledge("2")


def _topic(data, title):
    return next(t for t in data["topics"] if t["title"] == title)


# --- parsing ---------------------------------------------------------------------
def test_topic_parsing(vault):
    d = _er(vault)
    assert d["exists"] is True
    assert d["area"] == "equity-research"
    t = _topic(d, "AI infrastructure buildout")
    assert t["takeaway"] == "The limits moved from chips to power."
    assert t["key_points"][0] == "Capex about $650-725bn in 2026"
    assert t["key_points"][1] == "Delays were large before politics (continued line)"
    assert t["open_questions"] == ["20 GW or 50 GW?"]
    assert t["my_view_md"] == "I think power wins."
    assert t["my_view_empty"] is False
    assert t["key_visual"] == "Visuals/chart.png" and t["key_visual_exists"] is True
    assert [s["exists"] for s in t["sources"]] == [True, False]
    assert t["sources"][0]["name"] == "Report.pdf"


def test_my_view_not_written_counts_as_empty(vault):
    t = _topic(_er(vault), "Power and grid")
    assert t["my_view_empty"] is True and t["my_view_md"] == ""


def test_hypothesis_parsing(vault):
    h = _er(vault)["hypotheses"][0]
    assert h["id"] == "ER-H1"
    assert h["status"] == "proposed" and h["proposed"] is True and h["origin"] == "claude-proposed"
    assert h["evidence_for"] == ["Pauses hit new approvals only", "Long transformer lead times"]
    assert h["evidence_against"] == ["Projects may move states"]
    assert "Permitted sites" in h["statement_md"]
    assert [r["title"] for r in h["link_refs"]] == ["Power and grid", "AI infrastructure buildout"]


def test_hub_sub_detection_and_children(vault):
    d = _er(vault)
    assert _topic(d, "AI infrastructure buildout")["role"] == "hub"
    assert _topic(d, "Power and grid")["role"] == "sub"
    assert [c["title"] for c in _topic(d, "AI infrastructure buildout")["children"]] == ["Power and grid"]
    assert [h["id"] for h in _topic(d, "Power and grid")["hypothesis_refs"]] == ["ER-H1"]


def test_broken_note_becomes_warning(vault):
    d = _er(vault)
    assert not any(t["file"] == "Broken note.md" for t in d["topics"])
    assert any("Broken note.md" in w for w in d["warnings"])
    assert len(d["topics"]) == 4  # the rest still loads


def test_unresolved_links_are_warnings(vault):
    w = _er(vault)["warnings"]
    assert any("[[Nonexistent topic]]" in x for x in w)
    assert any("[[Another missing note]]" in x for x in w)


# --- graph -----------------------------------------------------------------------
def test_graph_edges(vault):
    g = _er(vault)["graph"]
    ids = {n["id"]: n for n in g["nodes"]}
    edges = {(e["source"], e["target"], e["kind"]) for e in g["edges"]}
    assert ("root", "t:AI infrastructure buildout", "tree") in edges
    assert ("t:AI infrastructure buildout", "t:Power and grid", "tree") in edges
    assert ("h:Permitted power is the scarce asset", "t:Power and grid", "hypothesis") in edges
    assert ("t:Power and grid", "k:VST", "ticker") in edges
    # related links are deduplicated (A↔B listed in both notes → one edge)
    pair = [e for e in g["edges"] if {e["source"], e["target"]} == {"t:AI infrastructure buildout", "t:Power and grid"}]
    assert len(pair) == 1
    # archived: grey node, linked only through related links, no tree edge
    assert ids["t:Old hypotheses from May 2026"]["role"] == "archived"
    assert not any(e["target"] == "t:Old hypotheses from May 2026" and e["kind"] == "tree" for e in g["edges"])
    assert ("t:Old hypotheses from May 2026", "t:Macro and valuation", "archive") in edges
    assert "k:BABA" not in ids  # archived tickers are not drawn


def test_cross_project_link_resolution(vault):
    d = _er(vault)
    refs = _topic(d, "Power and grid")["related_refs"]
    cross = next(r for r in refs if r["title"] == "Banking technicals")
    assert cross["project_id"] == "7"
    ids = {n["id"]: n for n in d["graph"]["nodes"]}
    assert ids["x:Banking technicals"]["kind"] == "external" and ids["x:Banking technicals"]["project_id"] == "7"
    assert any(e["kind"] == "cross" for e in d["graph"]["edges"])


def test_learning_has_no_ticker_nodes_and_reading_now(vault):
    d = store.read_knowledge("7")
    assert d["area"] == "learning"
    assert not any(n["kind"] == "ticker" for n in d["graph"]["nodes"])
    assert "watchlist_links" not in d
    assert [r["title"] for r in d["reading_now"]] == ["Man's Search for Meaning", "The Art of Thinking Clearly"]
    assert d["reading_now"][0]["author"] == "Viktor E. Frankl"
    assert d["reading_now"][0]["topics"] == ["Mindset"]
    assert d["default_topic"] == "Banking technicals"


# --- where we stand / changelog / latest -------------------------------------------
def test_where_we_stand(vault):
    w = _er(vault)["where_we_stand"]
    assert len(w["paragraphs_md"]) == 2
    assert w["next"][0] == {
        "tag": "Research", "text": "Verify the Thiel utilities bet via 13F", "topic": "Power and grid",
        "topic_ref": {"title": "Power and grid", "kind": "topic", "project_id": "2", "id": None, "archived": False},
    }
    assert w["next"][2]["topic"] is None and w["next"][2]["topic_ref"] is None


def test_changelog_and_changed_count(vault):
    d = _er(vault)
    assert d["last_update"] == "2026-12-04"
    # Macro is older, the archived note never counts as new
    assert sorted(d["changed_titles"]) == [
        "AI infrastructure buildout", "Permitted power is the scarce asset", "Power and grid",
    ]
    assert _topic(d, "Power and grid")["new"] is True
    assert _topic(d, "Old hypotheses from May 2026")["new"] is False


def test_latest_and_default(vault):
    d = _er(vault)
    titles = [l["title"] for l in d["latest"]]
    assert "Old hypotheses from May 2026" not in titles
    assert titles[-1] == "Macro and valuation"  # oldest last
    assert d["archive"][0]["title"] == "Old hypotheses from May 2026"
    assert d["default_topic"] == "AI infrastructure buildout"  # first pinned hub


def test_watchlist_flag(vault):
    links = {w["ticker"]: w for w in _er(vault)["watchlist_links"]}
    assert links["VST"]["on_watchlist"] is True
    assert links["OKLO"]["on_watchlist"] is False
    assert links["VST"]["topics"] == ["Power and grid"]
    assert links["VST"]["hypotheses"] == [{"id": "ER-H1", "title": "Permitted power is the scarce asset"}]
    assert "BABA" not in links
    nodes = {n["id"]: n for n in _er(vault)["graph"]["nodes"]}
    assert nodes["k:NVDA"]["on_watchlist"] is True and nodes["k:MSFT"]["on_watchlist"] is False


def test_reading_now_parse_only_unchecked():
    items = store.parse_reading_now(
        "## Reading now\n\n- [ ] **A** — B\n- [x] **C** — D\n- [ ] **E**\n\n## Done\n- [ ] **F** — G\n"
    )
    assert [(i["title"], i["author"]) for i in items] == [("A", "B"), ("E", None)]


# --- folder handling / visuals ---------------------------------------------------
def test_missing_folder_means_exists_false(vault):
    assert store.read_knowledge("5") == {"exists": False}
    shutil.rmtree(vault / "1 - Projects" / "7 - Learning" / "3 - Knowledge")
    assert store.read_knowledge("7") == {"exists": False}
    # the cross link from equity research is now unresolved, not an error
    assert any("[[Banking technicals]]" in w for w in _er(vault)["warnings"])


def test_unknown_project_raises():
    with pytest.raises(FileNotFoundError):
        store.read_knowledge("999")


def test_visual_path_ok(vault):
    p = store.visual_path("2", "Visuals/chart.png")
    assert p.name == "chart.png"


@pytest.mark.parametrize(
    "bad",
    ["../../_overview.md", "Visuals/../../x.png", "/etc/passwd.png", "C:/Windows/x.png",
     "..\\x.png", "Visuals/notes.txt", ""],
)
def test_visual_path_traversal_rejected(vault, bad):
    with pytest.raises(store.VisualPathError):
        store.visual_path("2", bad)


def test_visual_missing_file(vault):
    with pytest.raises(FileNotFoundError):
        store.visual_path("2", "Visuals/nope.png")


def test_cache_refreshes_after_change(vault):
    assert len(_er(vault)["hypotheses"]) == 1
    f = vault / "1 - Projects" / "2 - Equity Research" / "3 - Knowledge" / "Hypotheses" / "ER-H2 New.md"
    f.write_text("---\ntype: hypothesis\nid: ER-H2\ntitle: New\nstatus: open\n---\n# New\n", encoding="utf-8")
    assert len(_er(vault)["hypotheses"]) == 2


# --- API -------------------------------------------------------------------------
@pytest.fixture()
def client(vault):
    from backend.api import projects

    app = FastAPI()
    app.include_router(projects.router, prefix="/api/projects")
    return TestClient(app)


def test_api_knowledge(client):
    r = client.get("/api/projects/2/knowledge")
    assert r.status_code == 200 and r.json()["exists"] is True
    assert client.get("/api/projects/5/knowledge").json() == {"exists": False}
    assert client.get("/api/projects/999/knowledge").status_code == 404


def test_api_visual(client):
    r = client.get("/api/projects/2/knowledge/visual", params={"path": "Visuals/chart.png"})
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"
    assert client.get("/api/projects/2/knowledge/visual", params={"path": "../../x.png"}).status_code == 400
    assert client.get("/api/projects/2/knowledge/visual", params={"path": "Visuals/none.png"}).status_code == 404


# --- v2 deep notes ---------------------------------------------------------------
DEEP_FIXTURES = Path(__file__).parent / "fixtures" / "knowledge_deep"


@pytest.fixture()
def deep_vault(vault):
    """The base fixture vault plus a ``format: deep`` topic, chart/scenario specs and a model file."""
    shutil.copytree(DEEP_FIXTURES, vault, dirs_exist_ok=True)
    store.clear_cache()
    return vault


def test_deep_topic_sections_in_file_order(deep_vault):
    t = _topic(_er(deep_vault), "Deep pilot")
    assert t["format"] == "deep"
    assert [s["title"] for s in t["sections"]] == [
        "Short version", "The story", "Does it hold up?", "What-if", "What it comes down to", "My view",
    ]
    assert t["sections"][2]["slug"] == "does-it-hold-up"
    story = t["sections"][1]["md"]
    assert "```chart\nData/pilot.chart.json\n```" in story
    assert "## not a heading inside a fence" in story  # fenced lines are not headings
    assert "| A | ✓ checked |" in t["sections"][2]["md"]
    assert t["read_minutes"] == 12
    assert t["my_view_empty"] is True and t["takeaway"] == "A deep note for tests."


def test_v1_note_has_no_sections(deep_vault):
    t = _topic(_er(deep_vault), "Power and grid")
    assert t["format"] == "v1" and t["sections"] == []
    assert t["models"] == [] and t["reading"] == [] and t["read_minutes"] is None


def test_deep_models_reading_and_url_sources(deep_vault):
    t = _topic(_er(deep_vault), "Deep pilot")
    m = t["models"][0]
    assert m["name"] == "Pilot.xlsx" and m["folder"] == "4 - Models" and m["exists"] is True and m["kind"] == "xlsx"
    assert len(t["reading"]) == 3  # max 3
    r0, r1 = t["reading"][:2]
    assert r0["url"] == "https://example.org/report" and r0["kind"] == "web" and r0["exists"] is True
    assert r0["minutes"] == 20 and r0["why"] == "The evidence" and r0["path"] is None
    assert r1["kind"] == "pdf" and r1["minutes"] == 5 and r1["exists"] is True
    web = t["sources"][1]
    assert web == {
        "path": None, "url": "https://www.example.com/a/b", "label": "Web source", "name": "example.com",
        "folder": None, "exists": True, "kind": "web",
    }


def test_deep_missing_chart_references_are_warnings(deep_vault):
    warnings = _er(deep_vault)["warnings"]
    assert any("Deep pilot.md: chart Data/missing.chart.json: file not found" in w for w in warnings)
    assert any("chart Data/gone.chart.json: file not found" in w for w in warnings)  # inside the scenario
    assert not any("pilot.chart.json" in w for w in warnings)


def test_block_refs():
    md = "x\n```chart\nData/a.chart.json\n```\n```scenario path=\"Data/b.scenario.json\"\n```\n```python\nx\n```"
    assert store.block_refs(md) == [("chart", "Data/a.chart.json"), ("scenario", "Data/b.scenario.json")]


def test_deep_hypothesis_probability_and_kill_criteria(deep_vault):
    f = deep_vault / "1 - Projects" / "2 - Equity Research" / "3 - Knowledge" / "Hypotheses" / "ER-H9 Deep.md"
    f.write_text(
        "---\ntype: hypothesis\nformat: deep\nid: ER-H9\ntitle: Deep hyp\nstatus: proposed\n"
        "origin: claude-proposed\nprobability: \"~60%\"\nkill_criteria: [\"A fails\", \"B fails\"]\n---\n"
        "# Deep hyp\n\n## Short version\nS\n\n## Statement\nX\n",
        encoding="utf-8",
    )
    h = next(h for h in _er(deep_vault)["hypotheses"] if h["id"] == "ER-H9")
    assert h["format"] == "deep" and [s["title"] for s in h["sections"]] == ["Short version", "Statement"]
    assert h["probability"] == "~60%" and h["kill_criteria"] == ["A fails", "B fails"]
    assert h["proposed"] is True and h["statement_md"] == "X"


def test_data_path_and_read(deep_vault):
    spec = store.read_data("2", "Data/pilot.scenario.json")
    assert spec["default"] == "base" and spec["grid"]["values"] == [[1, 2]]


@pytest.mark.parametrize(
    "bad",
    ["../../_overview.md", "Data/../../x.json", "/etc/x.json", "C:/Windows/x.json", r"..\x.json",
     "Data/../Topics/Deep pilot.md", "Topics/Deep pilot.md", ""],
)
def test_data_path_traversal_rejected(deep_vault, bad):
    with pytest.raises(store.VisualPathError):
        store.data_path("2", bad)


def test_api_data(deep_vault):
    from backend.api import projects

    app = FastAPI()
    app.include_router(projects.router, prefix="/api/projects")
    c = TestClient(app)
    r = c.get("/api/projects/2/knowledge/data", params={"path": "Data/pilot.chart.json"})
    assert r.status_code == 200 and r.json()["title"] == "Pilot chart"
    assert c.get("/api/projects/2/knowledge/data", params={"path": "../../../x.json"}).status_code == 400
    assert c.get("/api/projects/2/knowledge/data", params={"path": "Data/none.json"}).status_code == 404
    bad = deep_vault / "1 - Projects" / "2 - Equity Research" / "3 - Knowledge" / "Data" / "broken.json"
    bad.write_text("{nope", encoding="utf-8")
    assert c.get("/api/projects/2/knowledge/data", params={"path": "Data/broken.json"}).status_code == 422


def test_latest_topics_deep_note_gets_short_version_summary(deep_vault):
    latest = {l["title"]: l for l in _er(deep_vault)["latest"]}
    deep = latest["Deep pilot"]
    assert deep["format"] == "deep" and deep["key_points"] == []
    assert deep["summary"] == "Short **text**, see [[Power and grid]]."
    v1 = latest["Power and grid"]
    assert v1["format"] == "v1" and v1["summary"] is None and v1["key_points"]


def test_short_summary_sentences_and_fallback():
    note = {"sections": [{"title": "Short version", "md": "One. Two is **bold**.\nThree? Four. Five."}],
            "takeaway": "T"}
    assert store.short_summary(note) == "One. Two is **bold**. Three?"
    assert store.short_summary({"sections": [], "takeaway": "Only the takeaway."}) == "Only the takeaway."
