# Claude Code prompt – To-dos: repeating tasks + completion date

Read `CLAUDE.md` (section "To-do-Tracker") and `modules/todos/store.py` first. Keep schema v1 backward-compatible: old tasks without the new fields must load and display exactly as today. `todos.json` lives in OneDrive (`1 - Projects/5 - Personal Admin/5 - Routines/todos.json`) and is also edited by chat-Claude, so never rewrite fields you don't touch and keep the existing write path (`_mutate`, backups).

## 1. Completion date (`completed`)

Problem: 60 done tasks have no completion date, so there is no "done this week" view.

- In `_apply_fields`: when `status` changes from anything to `"done"`, set `task["completed"] = date.today().isoformat()` unless the caller passed `completed`. When it changes from `"done"` back to open, remove `completed` (or set null).
- Accept `completed` as an optional editable field (ISO date, validated with `_clean_due(..., "completed")`).
- `with_defaults`: do NOT invent dates for old done tasks; leave them without `completed`.
- API: expose `completed` in the task payload (frontend type already has `completed_at?` in `lib/types.ts` – align the name: use `completed`).
- UI: on the Today/Personal Admin page add a small collapsible "Done this week (N)" box listing tasks with `completed` in the current ISO week (Mon–Sun), newest first, with project chip. Reuse the existing `WeekStatsDropdown` style.
- Tests: status open→done sets today; done→open clears it; explicit `completed` is respected; old tasks without the field still load.

## 2. Repeating tasks (`repeat`)

Problem: weekly/monthly routines (e.g. `chess-weekly` every Sunday, `wg-miete-abgleich-monatlich` on the 5th) need their due date moved by hand.

- New optional field `repeat`: one of `"weekly"`, `"monthly"`, or null. Optional `repeat_day`: for weekly 1–7 (Mon–Sun), for monthly 1–28; default = weekday/day of the current `due`.
- When a task with `repeat` is set to `"done"`:
  - do NOT keep it done. Instead: set `last_done` = today, compute the next `due` (weekly: next `repeat_day` strictly after today; monthly: `repeat_day` of next month if today ≥ this month's date, else this month), reset `status` to `"open"`, untick all subtasks, keep notes/order/project.
  - The "Done this week" box from part 1 should still show it (use `last_done`).
- Validation in `_apply_fields` (`_clean_repeat`), with a clear `TodoError` for bad values.
- UI: in the task edit dialog add a "Repeat" select (none / weekly / monthly) and show a small ↻ icon on repeating tasks in all lists.
- After the change, set these two existing tasks via the normal store functions (not by hand-editing JSON): `chess-weekly` → weekly, Sunday; `wg-miete-abgleich-monatlich` → monthly, day 5.
- Tests: weekly rollover across month end, monthly rollover in December→January, subtasks reset, non-repeating tasks unchanged.

## Already exists – do not rebuild
- Cross-project `[[links]]` in the knowledge map already resolve (Learning → Equity Research).
- Overview `review_by` → `review_due` flag already exists in `modules/projects/overview.py` and the projects pages.

## New areas
`AREAS` in `store.py` was extended on 06.12.2026 with `"Admin", "Reisen", "Lifestyle"` (chat-Claude edit). Keep them, add them to any frontend colour map for area chips, and add a test that they validate.

## Done when
- All tests pass (`pytest`), frontend builds (`npm run build`), the dashboard starts via `launch_command_center.vbs`.
- Short changelog entry in `docs/ARCHITECTURE.md` (to-do schema: `completed`, `repeat`, `repeat_day`, `last_done`) and in `CLAUDE.md` "To-do-Tracker".
