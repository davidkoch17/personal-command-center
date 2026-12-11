# Claude Code prompt – Focus links, project groups, Ideas hub v1

Read `CLAUDE.md` first (To-do-Tracker, project overview, Focus and knowledge hub sections), then `modules/projects/overview.py`, `backend/api/focus.py`, `backend/api/ideas.py`, `frontend/src/pages/today.tsx`, `pages/projects.tsx`, `pages/ideas.tsx` and `components/knowledge/deep/*`.
Background: David's two focus pillars are **Career** and **Capital** (investments + business). Businesses start as ideas in `8 - Ideas`, get broken down session by session, and become their own project once he says go. Chat-Claude already updated the data files listed below; build the UI around them. Keep everything backward-compatible.

## 1. Focus header: several links per focus
`focus.json` (Life Plan folder) items now have `links: [{label, to}]`. `to` is either a dashboard route (starts with `/`, navigate in-app) or a file in `2 - Life Plan` (open via `POST /api/system/open`). Optional `links_auto_group`: append one link per project whose `_overview.md` has that `group` (excluding `8 - Ideas`, already linked), label = project name, to = `/projects/<Nr>`. Old single `link`/`link_label` stays as fallback when `links` is missing.
- Render links as a quiet row of small text links under each statement (`Portfolio · Equity Research · Ideas · K&E Mobility · ...`). Keep the header calm.
- `PUT /api/focus` and the inline editor must keep `links` and `links_auto_group` (edit links as label + target rows).

## 2. Project groups on `/projects`
Every `_overview.md` now has a frontmatter field `group`: `Career`, `Capital · Investments`, `Capital · Business` or `Life`.
- Parse `group` in `modules/projects/overview.py` and return it in the API.
- `/projects`: group blocks in this order: Career, Capital · Investments, Capital · Business, Life, then "Other" for projects without a group. Inside a block keep today's order (status, then `order`). Status stays visible as the pill on each card; Done projects stay collapsed at the bottom of their block.
- The four filter tiles keep working across groups. Drag and drop only reorders inside a block.
- Group order and names live in one constant in `core/config.py` (`PROJECT_GROUPS`).

## 3. Ideas hub v1 (`/ideas`)
Each idea is a folder in `1 - Projects/8 - Ideas/` (skip `!old`, `99 - System`, `Others`) with a `MASTER.md`. New template (old MASTERs without frontmatter must still show):
```
---
idea, status (inbox|exploring|parked|go|killed), one_liner, added, updated, next_step
---
# Name
## Short version
## <date> - <topic> ... (any number of sections, tables, ```chart blocks -> Data/<x>.chart.json inside the idea folder)
## Open questions
## Decision
```
- Backend: `GET /api/ideas/hub` → list of `{folder, name, status, one_liner, updated, next_step, short_version, sections:[{title}], files:[...]}`; `GET /api/ideas/hub/<folder>` → full MASTER.md content plus the other files in the folder (name, type, mtime). Read-only. Fallbacks for old files: status from a `**Status:**` line, short version from `## TL;DR`.
- UI: one row per idea, grouped by status (Exploring, Inbox, Parked, Go, Killed collapsed). Row = name, status pill, one-liner, next step, "updated x days ago". Click → expands in place (dropdown) and renders MASTER.md with the existing deep-note renderer from the knowledge hub (`knowledge-markdown.tsx`, chart/scenario blocks, tables), with a section nav. Files in the folder show as file cards (click opens in the OS).
- Keep "+ new idea": creates `<next Nr> - <Name>/MASTER.md` from the template with status `inbox` (frontmatter filled, sections empty). Remove or hide the old 12-stage validator UI from this page (keep the backend code; it is broken and optional).
- Ideas with status `go` show a link to their project if `## Decision` contains a `[[1 - Projects/<Nr> - ...]]` link.

## Done when
- `pytest` passes (add tests: group parsing + ordering, focus links incl. auto group, ideas hub parsing for new template and old MASTER fallback), `npm run build` passes, dashboard starts via `launch_command_center.vbs`.
- Short entries in `CLAUDE.md` (Focus, project groups, Ideas hub) and `docs/ARCHITECTURE.md`.
