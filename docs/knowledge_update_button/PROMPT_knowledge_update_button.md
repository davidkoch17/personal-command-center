# Claude Code prompt – "Update knowledge" button on the knowledge hubs

Read `CLAUDE.md` section "4. Pflege (update knowledge)" and the knowledge-hub code (backend `/api/projects/<nr>/knowledge`, `modules/agents/background`, the knowledge page components) first.

Goal: David wants a button on the Equity Research (2) and Learning (7) knowledge pages that brings the knowledge topics up to date with new source files, instead of having to type "update knowledge" in chat.

## 1. Show what is new
- Backend: `GET /api/projects/<nr>/knowledge/pending` → source files in the project (e.g. `2 - Market Research/**`, research packs, new PDFs/MD; exclude `3 - Knowledge`, `!old`, `99 - System`) whose mtime is newer than the newest dated line in `3 - Knowledge/_changelog.md`. Return `[{path, name, mtime}]` and `last_update`.
- UI: next to the knowledge header a quiet line "N new sources since <date>" (click = list with file links). Hidden when N = 0.

## 2. The button
- Button "Update knowledge" (only when N > 0, or always with a confirm).
- Click starts a background run through the existing background runner (`claude -p` with Read/Write/Edit on the project folder), with a fixed prompt built from CLAUDE.md section 4: read the pending files, update or create the matching topic pages (deep format, backups to `Topics/!old` with `_bak-<date>`), update `_where_we_stand.md`, add one line on top of `_changelog.md`, never touch "## My view", keep frontmatter valid, no emojis. Pass the list of pending files in the prompt.
- Show progress in the existing Background runs view and a toast when done; refresh the knowledge query afterwards so changed topics show "updated today".
- If the background runner / `claude -p` is not available, do not fail silently: create a to-do in `todos.json` via the store (`project` = the project folder, title "Update knowledge: N new sources", notes = file list) and show a toast "Queued as a to-do – say 'update knowledge' in chat".

## 3. Safety
- One run at a time per project (lock file in the project's `99 - System`).
- Dry-run option in the API (`?dry_run=1`) that returns the prompt and file list without starting anything; use it in tests.

## Done when
- Tests for `pending` (mtime vs changelog date, exclusions), the lock, and the to-do fallback; `pytest` and `npm run build` pass; dashboard starts via `launch_command_center.vbs`.
- `CLAUDE.md` section 4 mentions the button and the fallback; changelog line in `docs/ARCHITECTURE.md`.
