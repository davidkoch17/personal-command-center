"""Tests for modules.todos.store — the shared todos.json read/write layer."""
from __future__ import annotations

import json

import pytest

from modules.todos import store


@pytest.fixture(autouse=True)
def project_folders(tmp_path, monkeypatch):
    """A fake ``1 - Projects`` with two project folders (``project`` validation)."""
    from modules.projects import overview

    root = tmp_path / "1 - Projects"
    for name in ("5 - Personal Admin", "9 - K&E Mobility", "Claude outputs"):
        (root / name).mkdir(parents=True)
    monkeypatch.setattr(overview, "PROJECTS_ROOT", root)
    return root


@pytest.fixture
def todos_file(tmp_path, monkeypatch):
    path = tmp_path / "todos.json"
    path.write_text(
        json.dumps(
            {
                "version": 1,
                "updated": "2026-01-01",
                "owner_note": "keep me",
                "tasks": [
                    {
                        "id": "konto",
                        "title": "Konto kündigen",
                        "area": "Banking",
                        "priority": 1,
                        "status": "open",
                        "due": None,
                        "notes": "",
                        "custom": "chat-claude field",
                        "subtasks": [{"title": "Brief", "done": False, "priority": 1, "x": 1}],
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(store, "TODOS_FILE", path)
    return path


def _read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def test_update_preserves_unknown_fields_and_backs_up(todos_file):
    store.update_task("konto", {"status": "in_progress"})
    doc = _read(todos_file)
    assert doc["owner_note"] == "keep me"
    assert doc["updated"] != "2026-01-01"
    task = doc["tasks"][0]
    assert task["status"] == "in_progress"
    assert task["custom"] == "chat-claude field"
    backup = _read(todos_file.with_name("todos.backup.json"))
    assert backup["tasks"][0]["status"] == "open"


def test_write_rereads_file_first(todos_file):
    # Simulate chat-Claude adding a task between dashboard load and write.
    doc = _read(todos_file)
    doc["tasks"].append({"id": "extern", "title": "Extern", "status": "open", "priority": 2})
    todos_file.write_text(json.dumps(doc), encoding="utf-8")
    store.update_task("konto", {"notes": "hi"})
    ids = [t["id"] for t in _read(todos_file)["tasks"]]
    assert ids == ["konto", "extern"]


def test_create_generates_unique_slug(todos_file):
    a = store.create_task({"title": "Konto kündigen"})
    assert a["id"] == "konto-kuendigen"
    b = store.create_task({"title": "Konto kündigen"})
    assert b["id"] == "konto-kuendigen-2"


def test_subtask_merge_keeps_unknown_keys(todos_file):
    store.update_task(
        "konto",
        {"subtasks": [{"title": "Brief", "done": True}, {"title": "Anruf", "done": False}]},
    )
    subs = _read(todos_file)["tasks"][0]["subtasks"]
    assert subs[0] == {"title": "Brief", "done": True, "priority": 1, "x": 1}
    assert subs[1]["title"] == "Anruf"


def test_toggle_subtask(todos_file):
    store.set_subtask_done("konto", 0, True)
    assert _read(todos_file)["tasks"][0]["subtasks"][0]["done"] is True


def test_rejects_card_number_and_bad_values(todos_file):
    with pytest.raises(store.TodoError):
        store.update_task("konto", {"notes": "Karte 4111 1111 1111 1111"})
    with pytest.raises(store.TodoError):
        store.update_task("konto", {"status": "nope"})
    with pytest.raises(store.TodoError):
        store.update_task("konto", {"due": "morgen"})
    # Phone numbers and payee IBANs are fine.
    store.update_task("konto", {"notes": "Hotline +49 170 1234567"})
    store.update_task("konto", {"notes": "IBAN DE89 3704 0044 0532 0130 00"})


def test_priority_must_be_1_to_3(todos_file):
    for bad in (0, 4, "x"):
        with pytest.raises(store.TodoError):
            store.update_task("konto", {"priority": bad})
    with pytest.raises(store.TodoError):
        store.update_task("konto", {"subtasks": [{"title": "Brief", "priority": 5}]})
    store.update_task("konto", {"priority": 3})
    assert _read(todos_file)["tasks"][0]["priority"] == 3


def test_area_must_be_in_fixed_list(todos_file):
    for bad in ("Versicherungen", "", "banking"):
        with pytest.raises(store.TodoError):
            store.update_task("konto", {"area": bad})
    with pytest.raises(store.TodoError):
        store.create_task({"title": "X", "area": "Steuern"})
    store.update_task("konto", {"area": "Rechnungen"})
    assert _read(todos_file)["tasks"][0]["area"] == "Rechnungen"


def test_create_defaults_area_to_other(todos_file):
    assert store.create_task({"title": "Ohne Bereich"})["area"] == "Other"


def test_existing_invalid_values_dont_block_unrelated_edits(todos_file):
    # Legacy data (e.g. hand-edited by chat-Claude) only fails on the field
    # being changed, so a status toggle still works.
    doc = _read(todos_file)
    doc["tasks"][0]["area"] = "Steuern"
    doc["tasks"][0]["priority"] = 7
    todos_file.write_text(json.dumps(doc), encoding="utf-8")
    store.update_task("konto", {"status": "done"})
    assert _read(todos_file)["tasks"][0]["status"] == "done"


def test_unknown_id_raises_keyerror(todos_file):
    with pytest.raises(KeyError):
        store.update_task("missing", {"status": "done"})


def test_delete(todos_file):
    store.delete_task("konto")
    assert _read(todos_file)["tasks"] == []


# --- Working session, batch create ----------------------------------------------
def test_session_flag_set_and_cleared(todos_file):
    store.update_task("konto", {"session": True})
    assert _read(todos_file)["tasks"][0]["session"] is True
    store.update_task("konto", {"session": False})
    assert _read(todos_file)["tasks"][0]["session"] is False  # existing key kept
    store.create_task({"title": "Neu"})
    store.update_task("neu", {"session": False})
    assert "session" not in _read(todos_file)["tasks"][-1]  # never added


def test_start_date_set_cleared_and_later_rule(todos_file):
    from datetime import date

    store.update_task("konto", {"start": "2027-01-04"})
    assert _read(todos_file)["tasks"][0]["start"] == "2027-01-04"
    t = _read(todos_file)["tasks"][0]
    today = date(2026, 11, 29)
    assert store.is_later(t, today) is True
    assert store.is_later({**t, "due": "2026-12-05"}, today) is False  # due within 7 days → active
    assert store.is_later({**t, "due": "2026-12-07"}, today) is True
    assert store.is_later({**t, "start": "2026-11-29"}, today) is False  # start reached
    assert store.is_later({"title": "x"}, today) is False  # no start: as before
    store.update_task("konto", {"start": None})
    assert _read(todos_file)["tasks"][0]["start"] is None  # existing key kept as null
    store.create_task({"title": "Neu"})
    store.update_task("neu", {"start": ""})
    assert "start" not in _read(todos_file)["tasks"][-1]  # never added when cleared
    with pytest.raises(store.TodoError):
        store.update_task("konto", {"start": "04.01.2027"})


def test_waiting_on_stored_and_counts_skip_later(todos_file):
    from datetime import date

    store.update_task("konto", {"status": "waiting", "waiting_on": "  TK cancellation confirmation "})
    t = _read(todos_file)["tasks"][0]
    assert (t["status"], t["waiting_on"]) == ("waiting", "TK cancellation confirmation")
    store.update_task("konto", {"status": "open"})
    assert _read(todos_file)["tasks"][0]["waiting_on"] == "TK cancellation confirmation"  # kept, hidden
    store.create_task({"title": "Q4 VAT", "start": "2027-01-04", "session": True})
    c = store.counts_by_project(date(2026, 11, 29))["5 - Personal Admin"]
    assert c == {"open": 1, "session": 0, "waiting": 0, "later": 1}


def test_create_tasks_batch_is_all_or_nothing(todos_file):
    created = store.create_tasks([{"title": "A"}, {"title": "B", "session": True}])
    assert [t["id"] for t in created] == ["a", "b"]
    assert _read(todos_file)["tasks"][-1]["session"] is True
    with pytest.raises(store.TodoError):
        store.create_tasks([{"title": "C"}, {"title": "D", "area": "Nope"}])
    assert [t["id"] for t in _read(todos_file)["tasks"]] == ["konto", "a", "b"]


# --- Reminders digest --------------------------------------------------------------
def test_digest_groups_and_formats():
    from datetime import date
    from modules.todos import reminders
    today = date(2026, 11, 14)
    tasks = [
        {"title": "Late", "status": "open", "due": "2026-11-10"},
        {"title": "Now", "status": "open", "due": "2026-11-14"},
        {"title": "Tmrw", "status": "waiting", "due": "2026-11-15"},
        {"title": "Week", "status": "open", "due": "2026-11-20"},
        {"title": "Far", "status": "open", "due": "2026-12-30"},
        {"title": "Done", "status": "done", "due": "2026-11-14"},
        {"title": "Undated", "status": "open", "due": None},
    ]
    g = reminders.build_digest(tasks, today)
    assert [i["title"] for i in g["overdue"]] == ["Late"]
    assert [i["title"] for i in g["today"]] == ["Now"]
    assert [i["title"] for i in g["tomorrow"]] == ["Tmrw"]
    assert [i["title"] for i in g["soon"]] == ["Week"]
    title, body = reminders.format_digest(g)
    assert "3 dringend" in title and "• Late (4d)" in body and "• Week (20.11.)" in body
    assert reminders.format_digest(reminders.build_digest([], today)) is None


# --- Screenshot import parsing ------------------------------------------------------
def test_screenshot_answer_parsing_and_cleaning():
    from modules.todos import screenshot
    answer = 'Here you go:\n```json\n[{"title": "Lampen kaufen", "area": "Wohnung", "priority": 5, ' \
             '"due": "2026-11-20", "subtasks": ["IKEA"], "done": false}, ' \
             '{"title": "", "area": "X"}, {"title": "Steuer", "area": "Steuern", "due": "morgen"}]\n```'
    items = [p for p in map(screenshot._clean, screenshot._parse_json_array(answer)) if p]
    assert items[0] == {"title": "Lampen kaufen", "area": "Wohnung", "priority": 3, "due": "2026-11-20",
                        "subtasks": [{"title": "IKEA", "done": False}], "done_in_image": False}
    assert items[1]["area"] == "Other" and items[1]["due"] is None and len(items) == 2
    with pytest.raises(store.TodoError):
        screenshot._parse_json_array("sorry, I can't read that")
    with pytest.raises(store.TodoError):
        screenshot.extract_todos("not-base64!!", "image/png")


# --- project / order (Nov 2026) --------------------------------------------------
SAMPLE = {
    "version": 1,
    "updated": "2026-11-01",
    "tasks": [
        {"id": "a", "title": "A", "area": "Banking", "priority": 1, "status": "open",
         "due": None, "notes": "Zeile 1\nZeile 2", "subtasks": [{"title": "s", "done": False}],
         "project": "5 - Personal Admin", "order": 10, "session": True, "x_extra": {"k": [1, 2]}},
        {"id": "b", "title": "B", "area": "Business", "priority": 1, "status": "open",
         "due": "2026-12-01", "notes": "", "subtasks": [],
         "project": "9 - K&E Mobility", "order": 20, "session": True},
        {"id": "c", "title": "C", "area": "Other", "priority": 2, "status": "waiting",
         "due": None, "notes": "", "subtasks": [], "project": "5 - Personal Admin", "order": 30},
        {"id": "legacy", "title": "Alt", "area": "Other", "priority": 3, "status": "open",
         "due": None, "notes": "", "subtasks": []},
    ],
}


@pytest.fixture
def sample_file(tmp_path, monkeypatch):
    """Sample todos.json in the real file's style (indent 2, no trailing newline)."""
    path = tmp_path / "sample" / "todos.json"
    path.parent.mkdir()
    path.write_text(json.dumps(SAMPLE, ensure_ascii=False, indent=2), encoding="utf-8")
    monkeypatch.setattr(store, "TODOS_FILE", path)
    return path


@pytest.fixture
def client(sample_file):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from backend.api import todos as todos_api

    app = FastAPI()
    app.include_router(todos_api.router, prefix="/api/todos")
    return TestClient(app)


def _changed_lines(before: str, after: str) -> list[str]:
    """Lines removed/added between two versions of the file."""
    import difflib

    return [
        line
        for line in difflib.unified_diff(before.splitlines(), after.splitlines(), lineterm="", n=0)
        if line[:1] in "+-" and not line.startswith(("+++", "---"))
    ]


def test_missing_project_and_order_get_display_defaults(sample_file):
    tasks = {t["id"]: t for t in store.with_defaults(store.load()["tasks"])}
    assert tasks["legacy"]["project"] == store.DEFAULT_PROJECT
    assert tasks["legacy"]["project_missing"] is True
    assert tasks["legacy"]["order"] > 30  # sorts after every ordered task
    assert "project_missing" not in tasks["a"]
    raw = _read(sample_file)["tasks"][3]  # display defaults are never written back
    assert "project" not in raw and "order" not in raw


def test_get_filters_by_session_project_and_done(client):
    r = client.get("/api/todos", params={"session": "true", "include_done": "false"})
    assert [t["id"] for t in r.json()["tasks"]] == ["a", "b"]
    r = client.get("/api/todos", params={"project": "9"})
    assert [t["id"] for t in r.json()["tasks"]] == ["b"]
    body = client.get("/api/todos").json()
    assert body["projects"] == ["5 - Personal Admin", "9 - K&E Mobility"]  # "Claude outputs" isn't one


def test_patch_round_trip_changes_only_that_line(client, sample_file):
    before = sample_file.read_text(encoding="utf-8")
    r = client.patch("/api/todos/b", json={"priority": 2})
    assert r.status_code == 200
    after = sample_file.read_text(encoding="utf-8")
    today = store.date.today().isoformat()
    assert sorted(_changed_lines(before, after)) == sorted([
        '-  "updated": "2026-11-01",',
        f'+  "updated": "{today}",',
        '-      "priority": 1,',
        '+      "priority": 2,',
    ])
    assert not after.endswith("\n")  # the file's own style is kept
    assert sample_file.with_name("todos.backup.json").read_text(encoding="utf-8") == before


def test_patch_validates_priority_and_project(client):
    r = client.patch("/api/todos/a", json={"priority": 4})
    assert r.status_code == 400 and "priority" in r.json()["detail"]
    r = client.patch("/api/todos/a", json={"project": "Gibt es nicht"})
    assert r.status_code == 400 and "project folder" in r.json()["detail"]
    r = client.patch("/api/todos/a", json={"project": "9"})  # an id resolves to its folder
    assert r.json()["project"] == "9 - K&E Mobility"


def test_reorder_moves_block_in_one_write(client, sample_file):
    before = sample_file.read_text(encoding="utf-8")
    # Drag "c" (P2) to the top of the P1 block: c gets priority 1, block renumbered.
    r = client.post("/api/todos/reorder", json=[
        {"id": "c", "order": 10, "priority": 1},
        {"id": "a", "order": 20},
        {"id": "b", "order": 30},
    ])
    assert r.status_code == 200
    after = sample_file.read_text(encoding="utf-8")
    changed = [line for line in _changed_lines(before, after) if '"updated"' not in line]
    assert sorted(changed) == sorted([
        '-      "priority": 2,', '+      "priority": 1,',
        '-      "order": 10,', '+      "order": 20,',
        '-      "order": 20,', '+      "order": 30,',
        '-      "order": 30', '+      "order": 10',
    ])
    doc = _read(sample_file)
    assert doc["tasks"][0]["x_extra"] == {"k": [1, 2]}  # unknown fields untouched
    assert [t["id"] for t in doc["tasks"]] == ["a", "b", "c", "legacy"]  # file order kept


def test_reorder_project_move_and_validation(client, sample_file):
    r = client.post("/api/todos/reorder", json=[{"id": "a", "order": 10, "project": "9 - K&E Mobility"}])
    assert r.status_code == 200
    assert _read(sample_file)["tasks"][0]["project"] == "9 - K&E Mobility"
    before = sample_file.read_text(encoding="utf-8")
    r = client.post("/api/todos/reorder", json=[{"id": "a", "order": 10}, {"id": "b", "order": 20, "priority": 7}])
    assert r.status_code == 400
    assert sample_file.read_text(encoding="utf-8") == before  # all-or-nothing
    assert client.post("/api/todos/reorder", json=[{"id": "nope", "order": 10}]).status_code == 404


def test_reorder_reapplies_on_concurrent_change(sample_file, monkeypatch):
    """If chat-Claude saves between our read and write, re-apply instead of overwriting."""
    real_parse = store._parse
    calls = {"n": 0}

    def parse_then_external_edit(raw, path):
        doc = real_parse(raw, path)
        calls["n"] += 1
        if calls["n"] == 1:  # someone else edits the file right after our read
            ext = json.loads(sample_file.read_text(encoding="utf-8"))
            ext["tasks"].append({"id": "chat", "title": "von Chat-Claude", "status": "open"})
            sample_file.write_text(json.dumps(ext, ensure_ascii=False, indent=2), encoding="utf-8")
        return doc

    monkeypatch.setattr(store, "_parse", parse_then_external_edit)
    store.reorder([{"id": "b", "order": 5}])
    doc = _read(sample_file)
    assert calls["n"] == 2
    assert doc["tasks"][-1]["id"] == "chat"  # the external edit survived
    assert doc["tasks"][1]["order"] == 5  # and ours was applied on top


def test_create_defaults_project_and_order(client):
    task = client.post("/api/todos", json={"title": "Neu", "project": "9"}).json()
    assert task["project"] == "9 - K&E Mobility"
    assert task["order"] == 40  # end: max order 30 + 10
    task = client.post("/api/todos", json={"title": "Ohne"}).json()
    assert task["project"] == store.DEFAULT_PROJECT
