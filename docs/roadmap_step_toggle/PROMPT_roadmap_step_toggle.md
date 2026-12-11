# Claude Code prompt – Roadmap steps: tick them off on the project page

Read `CLAUDE.md` (section 2b "Datenvertrag A – `_roadmap.json`") and `frontend/src/components/projects/roadmap-swimlane.tsx`, the projects API and `modules/projects/overview.py` first.

Problem: on `/projects/<Nr>` the roadmap step icons (circle / check) look like checkboxes but clicking does nothing, because `_roadmap.json` is read-only for the dashboard. David wants to tick steps off there.

## Build
1. Backend: `PATCH /api/projects/<nr>/roadmap/steps/<step_id>` with body `{status}` (`open | in_progress | done | blocked | skipped`) and optional `status_note`.
   - Read `99 - System/_roadmap.json` fresh, change only that step's `status` (and `status_note` if sent), set top-level `updated` to today, copy the old file to `99 - System/!old/_roadmap_<YYYY-MM-DD_HHMM>.json` first, write atomically (temp + replace), keep all unknown fields and key order.
   - 404 for unknown step id, 400 for a bad status, clear error if the JSON is invalid.
   - If the step has a `todo_id` that exists in `todos.json`: setting the step `done` also sets that to-do to `done` via `modules/todos/store.py` (and reopening the step reopens it). Never the other way round in this change.
2. Frontend: the step icon becomes a button. Click = toggle `open`/`in_progress` ↔ `done`. A small menu (right-click or "…") offers in progress / blocked / skipped. Optimistic update, toast on error, invalidate the overview + todos queries so phase progress and the to-do list refresh.
   - When marking done and the step has no `status_note` starting with "Done", set `status_note` to `Done <DD.MM.YYYY>`.
3. Update the data contract in `CLAUDE.md` 2b: the dashboard may now write `status` / `status_note` / `updated` of single steps; everything else stays chat-Claude's.

## Done when
- Tests for the PATCH (backup written, only that step changed, unknown fields kept, todo sync, bad status → 400) in `tests/test_project_overview.py` or a new test file; `pytest` and `npm run build` pass; dashboard starts via `launch_command_center.vbs`.
- Short changelog line in `docs/ARCHITECTURE.md`.
