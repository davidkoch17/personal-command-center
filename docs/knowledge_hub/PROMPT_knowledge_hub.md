# Build: Knowledge hub on the Equity Research and Learning project pages

You are working in the `personal_command_center` repo (FastAPI backend + React/Vite/Tailwind frontend). Read this whole prompt before writing any code. The mockups referenced below are in `docs/knowledge_hub/` next to this file — open them with the Read tool, they are the visual spec.

## 0. What David wants, in one paragraph

David reads and researches a lot (Chamath newsletters, McKinsey reports, our own research PDFs, books, cases). Everything is saved as files in his OneDrive vault. He wants the project pages for **Equity Research** and **Learning** to become the place where all of that knowledge comes together: a written "where we stand" and "what to do next" at the top, a zoomable, Obsidian-style map of all topics in the middle, a list of the latest topics on the right, and a detail view below that shows the key points, the key chart, the sources (opened from OneDrive) and his own view. The map must also open in its own window, laid out for an ultrawide screen (3440×1440). **The dashboard only reads and connects; it never writes knowledge files and never shows the same information twice.**

## 1. Read first (in this order)

1. `CLAUDE.md` — especially "Vault I/O rules", "Project overviews (`_overview.md`)", section 2a (project page order) and the data contracts 2b–2d. Follow the same pattern: this feature is **Datenvertrag D**.
2. `frontend/src/pages/project-overview.tsx` — the project page. The knowledge section goes in here.
3. `frontend/src/App.tsx` — note the standalone routes without `AppShell` under `/workspace/...` (e.g. `/workspace/watchlist/:ticker`). The pop-out map follows that pattern.
4. `backend/api/projects.py`, `modules/projects/overview.py`, `modules/projects/sysfiles.py` — how a project folder is resolved and how side files are read tolerantly (errors become `*_error` fields, never a 500).
5. `modules/finance/watchlist.py` (`parse_watchlist_md`, `WATCHLIST_UNIVERSE_FILE`) — the single watchlist. Do **not** create a new one.
6. `frontend/src/lib/open-in-os.ts` (`openInOs`) and `POST /api/system/open` — how a vault file is opened in the OS. Sources use this.
7. `frontend/src/components/ui/panel.tsx`, `inline-markdown.tsx` (`WikilinkProvider`, `InlineMd`), `chat/chat-markdown.tsx` — reuse these for look and markdown.
8. The real data: `C:\Users\david\OneDrive\1 - Home\1 - Projects\2 - Equity Research\3 - Knowledge\` and `...\7 - Learning\3 - Knowledge\` (already filled: 19 + 9 topics, 4 hypotheses, 1 archived note). Read a few notes to see the exact format.

## 2. The mockups (visual spec)

- `docs/knowledge_hub/er_page.png` — Equity Research project page, full length. Top to bottom: existing header, existing focus row (starred to-dos | next action), **new knowledge section**: where we stand + what to do next, then map (left, ~65%) + latest topics and watchlist links (right), then the topic detail box.
- `docs/knowledge_hub/learning_page.png` — Learning project page. Same structure; the right column shows "reading now" instead of watchlist links.
- `docs/knowledge_hub/map_popout.png` — the pop-out window at 3440×1440: map on the left (~75%), detail panel on the right, toolbar with search, filter and fit-to-screen.

The mockups show layout and behaviour, not exact styling. Use the app's existing design tokens, `Panel`, fonts and dark mode. Where the mockup and the app's style disagree, the app's style wins.

## 3. Data contract D — the `3 - Knowledge` folder (Chat-Claude writes, dashboard only reads)

Location: `<project folder>/3 - Knowledge/`. A project gets the knowledge section **only if this folder exists**. Today: `2 - Equity Research` and `7 - Learning`.

```
3 - Knowledge/
  _where_we_stand.md      # synthesis + "what to do next" (one file)
  _changelog.md           # one line per knowledge update, newest on top
  Topics/<Title>.md       # one note per topic or sub-topic
  Hypotheses/<ID> <Title>.md   # equity research only (for now)
  Visuals/*.png           # key charts referenced by topics
```

### 3.1 Topic note

```markdown
---
type: topic
area: "equity-research"            # or "learning"
title: "Power and grid"            # == file name without .md; unique in the vault
parent: "[[AI infrastructure buildout]]"   # optional; present = sub-topic, absent = hub
takeaway: "Powered, permitted land is the one input ..."
pinned: true
status: "active"
updated: "2026-12-04"
related: ["[[AI infrastructure buildout]]", "[[AI financing and credit]]"]
tickers: ["VST", "OKLO", "LNG"]
key_visual: "Visuals/capacity_by_year.png"   # optional, relative to 3 - Knowledge/
sources:
  - path: "1 - Projects/2 - Equity Research/2 - Market Research/Chamath_Update_2026-12-04_Data_Center_Buildout.pdf"
    label: "Chamath update 4 Dec 2026: data-centre buildout (research PDF)"
---
# Power and grid

> Powered, permitted land is ...

## Key points
- ...

## Details          (optional)
## Open questions   (optional)
## My view
_Not written yet. Only David's own views go here._
```

- `sources[].path` is relative to the vault root `1 - Home`. All of them exist today.
- `related` and `parent` use Obsidian `[[Title]]` links that resolve by file name across both knowledge folders (a Learning topic may link to an Equity Research topic — draw that as a cross-area link in a neutral colour; clicking it navigates to the other project's page with that topic selected).
- `My view` that starts with `_Not written yet` counts as empty.

### 3.2 Hypothesis note

```markdown
---
type: hypothesis
area: "equity-research"
id: "ER-H1"
title: "Permitted power is the scarce asset"
status: "proposed"          # proposed | open | supported | weakened | rejected
origin: "claude-proposed"   # or "david"
updated: "2026-12-04"
links: ["[[Power and grid]]", "[[AI financing and credit]]"]
tickers: ["VST"]
sources: [ ...same shape as topics... ]
---
# ER-H1 · Permitted power is the scarce asset
> Proposed by Claude ... Not your view until you confirm, edit or reject it.
## Statement
## Evidence for
## Evidence against
## What would confirm or refute it
## My view
```

**Archived notes.** A topic with `status: "archived"` (today: `Old hypotheses from May 2026`, which summarises the old agent hypothesis tracker) is reading material only. Show it as a small grey node at the edge of the map (linked through its `related` links), list it under a collapsed "archive" heading below "latest topics", and open it in the detail box like any topic. Never style it as a hypothesis, never count it as "new", and leave it out of the default selection.

Show `proposed` hypotheses visibly different (dashed outline + "proposed" badge) so David never mistakes a Claude suggestion for his own view. The older `1 - Portfolio Management/2 - Investing/1 - Notes/Hypothesis_Tracker.md` (agent-maintained, H1–H5 from May) is a **different system**: do not read, merge or change it.

### 3.3 `_where_we_stand.md`

```markdown
---
type: synthesis
area: "equity-research"
updated: "2026-12-04"
---
# Where we stand
<3–5 paragraphs, may contain [[links]]>

# What to do next
- [Research] Verify the Thiel utilities bet via 13F ... · [[Power and grid]]
- [Portfolio] ...
- [Understand] ... / [Watch] ... / [Decide] ... / [Learn] ... / [Read] ... / [Listen] ...
```

Each "what to do next" line = `- [<Tag>] <text> · [[<Topic>]]` (the `· [[Topic]]` part is optional). Render the tag as a small coloured label (Portfolio = warning tint, Watch/Read/Listen/Decide = neutral, the rest = accent). Clicking the topic link selects that topic in the map and detail box. **These are not to-dos.** The real to-dos stay where they are (starred to-dos + `ProjectTodos` from `todos.json`) and must not be duplicated or merged into this list.

### 3.4 `_changelog.md`

Lines `- YYYY-MM-DD: <text>`, newest on top. The header of the knowledge section shows "last update <date> · <n> topics changed", where n = topics whose `updated` equals the newest changelog date. Mark those topics with a small "new" dot in the map and in "latest topics".

## 4. Backend

Create `modules/knowledge/` (parser) and add endpoints to `backend/api/projects.py` (or a new router mounted under `/api/projects`, your choice — keep it consistent with the codebase).

### 4.1 Parser (`modules/knowledge/store.py`)
- Locate `<project folder>/3 - Knowledge/`. Read-only. Never write into the vault.
- Parse YAML frontmatter (use what the repo already uses for `_overview.md`; if nothing, `yaml.safe_load`) and split the markdown body into sections by `## ` headings.
- Build: `topics[]`, `hypotheses[]`, `where_we_stand` (`paragraphs_md`, `next[]` with `tag`, `text`, `topic`), `changelog[]`, `last_update`, `changed_titles[]`.
- Resolve every `[[link]]` against all topic/hypothesis titles of **all** projects that have a `3 - Knowledge` folder; unresolved links go into `warnings[]` (shown as a small warning line, never an exception).
- Graph: nodes = topics (`hub` if no parent, `sub` otherwise), hypotheses, and tickers (one node per unique ticker, only for equity research). Edges = `parent` (tree edge), `related` (cross-link), hypothesis `links` (hypothesis edge), `tickers` (ticker edge).
- Watchlist links: for each ticker, `on_watchlist = ticker in parse_watchlist_md()["tickers"]`. Show tickers that are not on the watchlist greyed out with "not on watchlist".
- Learning side list "reading now": parse `7 - Learning/1 - Reading/Reading_List.md`, section `## Reading now`, unchecked bullets `- [ ] **Title** — Author`. Generic rule: if the project is Learning, return `reading_now[]`; otherwise `watchlist_links[]`.
- Latest topics: topics + hypotheses sorted by `updated` desc, then title; return the top 6.
- Everything tolerant: a broken note becomes an entry in `warnings[]` with the file name, the rest still loads.
- Cache by folder mtime like the other side files, if there is a pattern for it.

### 4.2 Endpoints
- `GET /api/projects/{id}/knowledge` → `{exists, area, last_update, changed_titles, where_we_stand, topics, hypotheses, graph: {nodes, edges}, latest, watchlist_links | reading_now, warnings}`. `exists:false` when the folder is missing (frontend then renders nothing).
- `GET /api/projects/{id}/knowledge/visual?path=Visuals/x.png` → the image file. Resolve inside `3 - Knowledge/` only; reject `..`, absolute paths and non-image extensions (path-traversal test required).
- Sources open through the existing `POST /api/system/open` with the vault-relative path (check how that endpoint expects paths and convert if needed).

### 4.3 Tests
`tests/test_knowledge.py` with fixtures in `tests/fixtures/knowledge/` (copy 3–4 real notes, one broken one, one with an unresolved link). Cover: parsing, hub/sub detection, edges, cross-project link resolution, changelog/changed count, watchlist flag, reading-now parse, visual path traversal rejected, missing folder → `exists:false`. Never point tests at the real vault.

## 5. Frontend

### 5.1 Placement on `/projects/:id` (`project-overview.tsx`)
Order stays as in CLAUDE.md 2a, with one new block: header → focus row (starred to-dos | next action) → **knowledge section (new)** → roadmap → business plan → other to-dos → notes → archive. Render the knowledge section only when `knowledge.exists`. To-dos stay at the top exactly as today.

### 5.2 Knowledge section components (`frontend/src/components/knowledge/`)
1. **`KnowledgeHeader`** — "knowledge · last update 04.12. · 3 topics changed", refresh button (refetch), and **"Open map in new window"** (top right).
2. **`WhereWeStand`** — two columns: "where we stand" (markdown paragraphs with clickable `[[links]]` that select a topic) | "what to do next" (tag label + text + topic link).
3. **`KnowledgeGraph`** (left, ~2/3 width, ~560px tall on the page) — see 5.3.
4. **`LatestTopics`** (right) — accordion of the 6 latest topics: title only; click expands the first 2–3 key points underneath and selects the topic. Below it: "watchlist links" (ticker · topics · hypotheses, greyed if not on watchlist; click opens `/workspace/watchlist/:ticker`) or, for Learning, "reading now".
5. **`TopicDetail`** (full width below) — title, meta (type · hub/sub · updated), takeaway, key points (left) | key visual (right, via the visual endpoint, click = open large), sources (label + file icon; click → `openInOs`), linked (parent, children, related, hypotheses, tickers — all clickable), open questions, **my view at the bottom** in a tinted box ("Not written yet" in muted text if empty). For hypotheses: statement, evidence for / against side by side, confirm/refute, status badge, "proposed by Claude" badge if `origin` is `claude-proposed`.
6. Selected topic is shared state (zustand or URL param `?topic=<title>` — prefer the URL param so a link can open a topic directly). Default selection: the first pinned hub, else the newest topic.

### 5.3 The map
Look: like the mockups — rounded boxes for topics (hubs bigger and bold, sub-topics smaller and lighter), diamonds for hypotheses, pills for tickers, solid grey tree edges, dashed coloured cross-links. Feel: Obsidian graph — organic layout, everything connected, smooth zoom and pan.

Suggested implementation (pick what fits the bundle best, justify in one line in the PR notes):
- **React Flow (`@xyflow/react`)** for rendering (HTML nodes = easy to style like the mockup, built-in zoom/pan/fit-view/minimap) **+ `d3-force`** to compute positions once per data load: root node fixed at the centre, hubs pushed out radially, sub-topics attracted to their hub, cross-links as weak springs, collision radius from node size. Run the simulation to rest, then hand fixed positions to React Flow (no jitter while reading).
- Alternative: `react-force-graph-2d` with custom canvas node painting. Fine if the boxes look as good.

Behaviour:
- Scroll = zoom, drag background = pan, drag node = move (position not persisted, reset on reload is fine), click node = select (detail box updates, node gets a thick border), hover = highlight its neighbours and dim the rest.
- Colours by type: equity-research topics purple tint, learning topics teal tint, hypotheses amber, tickers green, the centre node neutral. Cross-area links (Learning ↔ Equity Research) neutral grey dashed. Dark mode via the app's tokens. Add a one-line legend under the map.
- "New since last update" dot on changed nodes.
- Fit-to-view on load and on a "fit" button.

### 5.4 Pop-out window (ultrawide)
- Route `/workspace/knowledge/:id` (standalone, no AppShell, like the other `/workspace/*` routes). Optional query `?topic=`.
- Button opens it with `window.open(url, "knowledge-<id>", "popup,width=3440,height=1440")`; if the window exists, focus it.
- Layout (see `map_popout.png`): toolbar (project name · search topics · filter toggles topics/hypotheses/tickers · fit to screen), map ~75% width full height, `TopicDetail` in a right-hand panel ~25% (scrolls on its own). Text in nodes larger than on the page.
- Search: type → matching nodes highlighted, Enter selects the first match and centres it.
- Both windows share the same data hook; selection in the pop-out updates its own panel (no cross-window sync needed).

### 5.5 Data hook
`useProjectKnowledge(id)` with react-query, key `["knowledge", id]`, `staleTime` a few minutes, refetch on the refresh button and on window focus. Types in `frontend/src/lib/types.ts`.

## 6. How the knowledge gets updated (document this in CLAUDE.md)

Add a section "Knowledge base (`3 - Knowledge`) — Datenvertrag D" to `CLAUDE.md` with the format above and these rules:
- **Chat-Claude writes, the dashboard only reads.** Updates happen in deliberate "knowledge pushes": after a research or reading session, David says "update knowledge" (or Claude suggests it). Claude then (1) saves any new source file into the project folder, (2) creates/updates topic and hypothesis notes, (3) rewrites `_where_we_stand.md`, (4) adds one line on top of `_changelog.md`. Nothing changes between pushes.
- Before changing a file: copy the current version into an `!old` subfolder of the same folder (David's vault rule). Python file I/O only (Vault I/O rules).
- "My view" sections contain only what David said. Claude-proposed hypotheses carry `origin: claude-proposed` and `status: proposed` until David confirms them.
- No duplication: sources are linked, not copied into notes; to-dos stay in `todos.json`; tickers come from the notes and are checked against `Watchlist.md`.

## 7. Don'ts
- Don't write anything into the vault from the dashboard (no edit buttons for knowledge notes in this version).
- Don't create a second watchlist, a second to-do list or a second hypothesis store.
- Don't touch `todos.json`, `_overview.md`, `Hypothesis_Tracker.md` or other projects' files.
- Don't add the knowledge section to projects without a `3 - Knowledge` folder.
- Don't change the existing project-page order beyond inserting the new block.

## 8. Acceptance checklist (run through all of it before you say you're done)
1. `/projects/2 - Equity Research` (or its id) shows: starred to-dos + next action at the top (unchanged), then the knowledge section with where-we-stand, 8 next steps, the map with 19 topics + 4 hypotheses + ticker pills (+ the archived note as a small grey node), latest topics, watchlist links, and the detail box for "AI infrastructure buildout" or "Power and grid".
2. `/projects/7 - Learning` shows the same structure with 9 topics, no tickers, "reading now" listing Frankl and Dobelli.
3. Clicking a node, a latest-topics entry, a `[[link]]` in where-we-stand, a next-step topic link or a linked chip all select the same topic everywhere.
4. Clicking a source opens the PDF/MD from OneDrive via the OS; the key visual renders.
5. A Learning topic linking to an Equity Research topic navigates across.
6. "Open map in new window" opens the standalone route; at 3440×1440 the map fills ~75% of the width with the detail panel on the right; search and fit work.
7. A broken note shows a warning line but the rest loads; deleting `3 - Knowledge` hides the section without errors.
8. `pytest` green (new tests included), `npm run build` green, no console errors, dark mode readable.
9. CLAUDE.md updated (section 6), and a short note added to both projects' `99 - System/_overview.md` under "Notizen & Entscheidungen" is **not** your job — leave the vault alone; just tell David in your final message that it can be added.

When finished, give David a short summary: what was built, where the new files are, how to open the pop-out, and anything you couldn't do.
