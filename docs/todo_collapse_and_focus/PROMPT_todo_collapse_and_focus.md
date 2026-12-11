# Claude Code prompt – To-do cards: collapsible notes + expand/collapse all, and a Focus header on Today

Read `CLAUDE.md` (sections "To-do-Tracker" and the life plan section) and these files first:
`frontend/src/components/todos/todo-card.tsx`, `todo-group-view.tsx`, `project-todos.tsx`, `pages/todos.tsx`, `pages/today.tsx`.
Do not touch the `todos.json` schema. This is a UI change plus one small new data file.

## 1. Notes as a dropdown inside an expanded to-do

Problem: when David opens a to-do to see its subtasks, the full notes text is shown at once and pushes the subtasks far down.

- In the expanded part of `TodoCard` (`TodoDetails` / the "notes" block), make notes collapsed by default.
- Collapsed: one row `▸ notes` plus a muted one-line preview (first line, truncated with ellipsis). No preview if there are no notes; keep the "add notes…" affordance.
- Click the row to expand: shows the full notes exactly as today (`LinkifiedText`, click to edit, textarea, `commitNotes` on blur).
- Put subtasks ABOVE notes in the expanded view, so opening a task shows the subtasks first.
- The notes open/closed state is per card and does not need to persist.

## 2. Expand all / collapse all

- Add one button pair (or a toggle) "expand all / collapse all" at the top of the to-do overview (`/todos`, next to the existing "by priority / by project" switch).
- Expand all = open every visible card's expanded view (subtasks visible), notes stay collapsed per part 1. Collapse all = close all cards.
- Implement with a small shared state (React context or a tiny store) that `TodoCard` reads. A card's own click still toggles it individually after an expand/collapse-all.
- Remember the last choice in localStorage per page (`/todos` and each project page separately).
- Apply the same control to the to-do section on project pages (`project-todos.tsx`, `/projects/<Nr>`) and, if it renders to-do cards, the to-do block on `/today`.

## 3. Focus header on `/today`

David wants a clean section at the very top of Today that states his current focus. It is a statement he picks himself, linked to his life plan and career.

Data: `FOCUS_FILE` in `core/config.py` = `OneDrive\1 - Home\1 - Projects\4 - Career\1 - Career Plan\2 - Life Plan\focus.json`. The file already exists (chat-Claude created it). Shape:

```json
{
  "updated": "2026-12-09",
  "focus": [
    {"id": "career", "title": "...", "statement": "...", "link_label": "...", "link": "<file relative to 2 - Life Plan>"}
  ]
}
```

- Backend: `GET /api/focus` returns the file (empty list if missing). `PUT /api/focus` saves the whole list (read fresh, back up to `focus.backup.json`, atomic write, set `updated`). Max 3 focus items.
- UI: a full-width, calm header above everything else on `/today`. One column per focus item:
  - small label (title, uppercase, muted),
  - the statement in larger type,
  - a small link "→ <link_label>" that opens the linked life-plan page via the existing `POST /api/system/open`.
- No cards, borders, numbers or icons beyond that. It should read like a mission statement, not a widget.
- Edit: a small pencil that appears on hover opens an inline edit (title, statement, link from a dropdown of the files in `2 - Life Plan`). Save goes through `PUT /api/focus`.

## Done when
- `pytest` passes (add tests for `/api/focus` read/write/backup and the max-3 rule), `npm run build` passes, the dashboard starts via `launch_command_center.vbs`.
- Short entries in `CLAUDE.md` ("To-do-Tracker": notes collapsed, expand/collapse all; new "Focus" section with the file path) and `docs/ARCHITECTURE.md`.
