# Build: Knowledge hub v2 — deep topic pages in the side panel

You are working in the `personal_command_center` repo (FastAPI backend + React/Vite/Tailwind frontend). The knowledge hub from `docs/knowledge_hub/PROMPT_knowledge_hub.md` already exists and works. This prompt **extends** it. Read the whole prompt before writing code. The mockups are in `docs/knowledge_hub/` next to this file: open them with the Read tool, they are the visual spec.

- `docs/knowledge_hub/topic_panel_v2.png`: the full topic panel, top to bottom. Pink dashed boxes are annotations for you, not UI.
- `docs/knowledge_hub/map_popout_v2.png`: the pop-out window with the wider panel and the "reading mode" button.

## 0. What David wants, in one paragraph

Today the topic panel shows a takeaway, a few bullets, one picture and sources. It reads like words without meaning. From now on Chat-Claude writes **deep topic notes**: a short version, the story behind it, a fact check, both sides of the argument, a game-theory view of who moves next, a what-if analysis with charts and scenario tables from an Excel model, dated triggers, the exposure of David's stocks, a short reading list and the model files. The panel must show all of that well: readable long text, real tables, several charts, scenario toggles, a timeline and file cards. **The dashboard still only reads. It never writes knowledge files.** Old-format notes must keep working unchanged.

## 1. Read first

1. `docs/knowledge_hub/PROMPT_knowledge_hub.md`: the v1 contract (Datenvertrag D). Everything there still holds unless this prompt changes it.
2. `modules/knowledge/store.py`: `split_sections`, `parse_topic`, `parse_hypothesis`, `_sources`, the visual endpoint and its path checks.
3. `frontend/src/components/knowledge/topic-detail.tsx`: `TopicBody`, `HypothesisDetail`, `Sources`, `KeyVisual`, `MyView`.
4. `frontend/src/components/chat/chat-markdown.tsx` and `ui/inline-markdown.tsx`: the current markdown renderers. ChatMarkdown has no tables or images. Do not break chat; build a separate renderer for knowledge (see 4.2).
5. `frontend/src/pages/workspaces/knowledge-map.tsx`: the pop-out.
6. Real data: `C:\Users\david\OneDrive\1 - Home\1 - Projects\2 - Equity Research\3 - Knowledge\`. The two pilot notes in the new format are `Topics/Data-centre politics and permits.md` and `Topics/Nvidia and AI chips.md`. Read them; they are the ground truth for the format.

## 2. Data contract D v2: what changes in the vault

### 2.1 New folders inside `3 - Knowledge/`

```
3 - Knowledge/
  Topics/  Hypotheses/  Visuals/        # unchanged
  Data/<name>.chart.json                # chart specs (new)
  Data/<name>.scenario.json             # scenario specs (new)
```

Excel models live outside the knowledge folder in `<project>/4 - Models/<name>.xlsx`. Notes reference them by vault-relative path. The dashboard never opens or parses xlsx; it only shows a file card that opens the file in the OS. Charts and scenario numbers come from the JSON files, which Claude exports from the model when it runs it.

### 2.2 Topic note, deep format

```markdown
---
type: topic
format: deep                      # new; absent = v1 note, render exactly as today
title: "Data-centre politics and permits"
parent: "[[AI infrastructure buildout]]"
takeaway: "One line for the map tooltip and 'latest topics'."
read_minutes: 12                  # new
updated: "2026-12-05"
related: [...]
tickers: ["VST", "OKLO", "MSFT"]
key_visual: "Visuals/x.png"       # optional, still supported
sources:                          # unchanged shape; new optional fields url, kind
  - path: "1 - Projects/2 - Equity Research/2 - Market Research/x.pdf"
    label: "..."
  - url: "https://ballotpedia.org/..."
    label: "Ballotpedia: 2026 data-centre measures"
models:                           # new; same shape as sources, rendered as file cards
  - path: "1 - Projects/2 - Equity Research/4 - Models/DC_Politics_Scenarios.xlsx"
    label: "Scenario model: capacity lost by states pausing x relocation"
reading:                          # new; ranked "read this" list, max 3
  - path: "..."   # or url
    label: "EPRI: data centres and retail prices"
    minutes: 20
    why: "The evidence behind the power-bill fight"
---
# Data-centre politics and permits

> Takeaway line (same as v1)

## Short version
## The story
## Does it hold up?
## Why it could be right
## Why it could be wrong
## Players and next moves
## What-if
## What it comes down to
## Your stocks
## Open questions
## My view
```

Rules for the renderer:
- **Sections render in file order, generically.** Every `## ` heading becomes a section. Do not hard-code the list above; Claude may add or drop a section per topic. Only these headings get special treatment:
  - `Short version`: always expanded, tinted accent box (see mockup).
  - `Why it could be right` + `Why it could be wrong` when adjacent: rendered side by side, green and red headers. Stack them on narrow widths.
  - `What it comes down to`: if every list item starts with a date-like token in bold (`**Jan 2027**`, `**late Jan**`, `**12 Feb 2027**`), render as a vertical timeline; otherwise as normal markdown.
  - `My view`: last, tinted grey box, exactly as today.
  - `Open questions`: as today.
- `reading` and `models` render as a **Read this** section and a **Files** section after the body sections and before My view. `sources` stays as today's list, inside Files under a small "sources" label.
- Sticky **section nav** at the top of the panel: one pill per section; click scrolls the panel (not the page) to that section; the pill of the section in view is highlighted (IntersectionObserver).
- Every section except Short version and My view is collapsible (chevron). Default: all expanded. Remember collapse state per section title in localStorage (wrap in try/catch).
- Header shows `read_minutes` ("12 min read") and a badge row: tickers, number of linked hypotheses, number of models.

### 2.3 Markdown inside sections

Support GitHub-flavoured markdown: paragraphs, **bold**, *italic*, lists, numbered lists, links (`[text](https://...)` opens in the default browser), `[[wikilinks]]` (select the topic, as today), **tables**, and blockquotes.

Tables:
- Normal GFM tables, full width, small text, zebra rows off, light row borders (see mockup).
- **Check pills:** a table cell whose text starts with `✓`, `~` or `✗` renders as a pill: green "checked", amber, red. The rest of the cell text is the pill label (e.g. `~ direction right, figure unverified`).
- **Direction arrows:** a cell starting with `▲`, `▼` or `●` gets green, red or grey text.
- Tables wider than the panel scroll horizontally inside their own container.

Images: `![alt](Visuals/x.png)` resolves through the existing visual endpoint (relative to `3 - Knowledge/`). Click opens it large, like `KeyVisual` today.

### 2.4 Chart blocks

A fenced block references a chart spec:

````markdown
```chart
Data/dc_capacity_by_year.chart.json
```
````

Chart spec (render with **recharts**, already a dependency):

```json
{
  "title": "US data-centre capacity added per year",
  "subtitle": "GW of IT load, base case",
  "type": "bar",                       // bar | line | stacked-bar | area
  "x": ["2026", "2027", "2028", "2029"],
  "series": [
    {"name": "Base", "values": [8, 20, 25, 27]},
    {"name": "Pauses spread", "values": [8, 19, 17, 24]}
  ],
  "unit": "GW",
  "highlight_x": ["2028"],             // optional: full colour; other x muted
  "y_min": 0,                          // optional
  "source": "451 Research (20 Nov 2026); scenario model 05.12.2026",
  "note": "Optional one-line caption"
}
```

- Use the app's chart colours / design tokens; one accent colour for the first series, muted tints for the rest; light and dark mode.
- Tooltip with value + unit. Source line under the chart in small muted text (mandatory; if `source` is missing show "source missing" in warning colour).
- A broken or missing JSON shows a small warning line inside the section and adds an entry to `warnings[]`, never an exception.

### 2.5 Scenario blocks (the what-if)

````markdown
```scenario
Data/dc_politics.scenario.json
```
````

Scenario spec:

```json
{
  "title": "What if more states pause?",
  "model": "1 - Projects/2 - Equity Research/4 - Models/DC_Politics_Scenarios.xlsx",
  "run_date": "2026-12-05",
  "default": "base",
  "scenarios": [
    {
      "id": "fade", "label": "Pauses fade",
      "assumptions": [["States pausing", "2"], ["Relocation share", "75%"], ["Delay", "6 months"]],
      "chart": "Data/dc_capacity_fade.chart.json",
      "outputs": [["2028 GW lost", "-1.4"], ["Share of 2028 pipeline", "-6%"]]
    }
  ],
  "grid": {                                   // optional 2-D sensitivity
    "title": "2028 GW lost",
    "row_label": "States pausing",  "rows": ["3", "6", "9"],
    "col_label": "Relocation share", "cols": ["25%", "50%", "75%"],
    "values": [[-4.1, -2.7, -1.4], [-7.9, -5.3, -2.6], [-11.6, -7.7, -3.9]],
    "unit": "GW",
    "better": "higher",                        // colour scale direction
    "highlight": [1, 1]                        // optional: base-case cell
  }
}
```

Render: a segmented toggle with one button per scenario (default selected). Below it, three things that swap with the toggle: a small assumptions table, the scenario's chart and the outputs table. Under that, the grid as a heat table: red to green by `better`, base cell outlined. A meta line shows "model: <file name> · run <date>"; clicking the file name opens the xlsx in the OS. No live recalculation in the browser; the numbers are precomputed by Claude.

### 2.6 Hypotheses

Hypothesis notes may also carry `format: deep`. Then render generically like topics (2.2 rules), but keep the status and "proposed by Claude" badges. Added frontmatter: `probability` (string, e.g. "~60%") and `kill_criteria` (list of strings), shown in the header as "Claude's estimate: ~60%" plus a small "what would kill it" list. A v1 hypothesis keeps today's layout.

## 3. Backend changes (`modules/knowledge/store.py`)

- `parse_topic` / `parse_hypothesis`: when `format == "deep"`, return `format: "deep"` and `sections: [{title, slug, md}]` in file order (keep `## ` splitting; preserve fenced blocks and tables untouched in `md`). Keep all v1 fields filled where they exist, so the map, "latest topics" and the tooltip keep working.
- New fields: `read_minutes`, `models[]`, `reading[]` (`path` or `url`, `label`, `minutes`, `why`, `exists` for paths), `probability`, `kill_criteria[]`.
- `_sources`: accept `url` entries (no path, `exists: true`, `kind: "web"`).
- Collect every `chart` / `scenario` reference from the sections and validate that the file exists under `3 - Knowledge/Data/`; missing → `warnings[]`.
- New endpoint `GET /api/projects/{id}/knowledge/data?path=Data/x.chart.json`: returns the parsed JSON. Same path rules as the visual endpoint: inside `3 - Knowledge/` only, reject `..` and absolute paths, only `.json`. Add a path-traversal test.
- `models[].path` may point to `4 - Models/` (outside `3 - Knowledge`). Opening goes through the existing `POST /api/system/open`. Check it accepts `.xlsx`; if it whitelists extensions, add `xlsx`, `xlsm`, `csv`.
- Web links: open through the OS default browser (check whether `/api/system/open` supports URLs; if not, add `POST /api/system/open-url` with an http/https-only check).
- Tests: extend `tests/test_knowledge.py` with a deep-format fixture note, a chart json, a scenario json, a missing chart reference, a url source, and the data endpoint traversal test. Never point tests at the real vault.

## 4. Frontend changes

### 4.1 `TopicDetail`
- If `t.format === "deep"` render the new `DeepTopicBody` (and `DeepHypothesisBody`), else today's components unchanged.
- Components in `frontend/src/components/knowledge/deep/`: `SectionNav`, `Section` (collapsible), `ShortVersion`, `RightWrongColumns`, `Timeline`, `KnowledgeMarkdown`, `ChartBlock`, `ScenarioBlock`, `HeatGrid`, `FileCard` (icon by extension: PDF red, XLS green, MD grey, WEB blue; label, folder, minutes and why for reading items).

### 4.2 `KnowledgeMarkdown`
Use `react-markdown` + `remark-gfm` (add them; one-line justification in the PR notes). Custom renderers for: tables (pills, arrows, horizontal scroll), `code` blocks with language `chart` / `scenario` (→ `ChartBlock` / `ScenarioBlock`), images (→ visual endpoint), links (http → open in browser; `[[wikilink]]` → select topic; wikilinks are not markdown, so pre-process `[[Target|Label]]` into a custom link scheme before parsing). Do not change `ChatMarkdown`.

### 4.3 Pop-out layout (`map_popout_v2.png`)
- When a deep note is selected: map 54%, panel 46%. For v1 notes keep today's 75/25.
- Toolbar button **Reading mode**: panel 80%, map collapses to a thin strip; Esc or the button again restores. Remember the choice in localStorage.
- The panel scrolls on its own; the section nav sticks to the top of the panel.
- Map: deep notes get a small filled dot after the title. Hovering a node shows its `takeaway` as a tooltip.

### 4.4 Project page
The detail box below the map uses the same `DeepTopicBody` at full width. Right/wrong columns and the heat grid use the extra width; nothing else changes.

### 4.5 Typography
Body text 14px, line height 1.55, max line length ~110 characters in reading mode (centre the column). Section headings 16px semibold. Tables 13px. Same tokens and fonts as the rest of the app, dark mode included.

## 5. Update `CLAUDE.md`

Extend "Knowledge base (`3 - Knowledge`): Datenvertrag D" with a "v2 deep notes" subsection: the frontmatter fields, the section rules (2.2), the chart and scenario JSON specs (2.4, 2.5), the `4 - Models/` location, and the rule **Claude writes the JSON from the Excel model each time it re-runs the model; the dashboard never computes**. Keep the v1 rules.

## 6. Done means

- Both pilot notes render like `topic_panel_v2.png`: nav, short version, tables with pills, side-by-side right/wrong, players table, scenario toggle + chart + heat grid, timeline, stock exposure with arrows, Read this, Files, My view.
- Every other topic renders exactly as before.
- Clicking the xlsx opens Excel; clicking a web source opens the browser; clicking a wikilink selects the topic.
- `pytest` green; `npm run build` with no type errors; check light and dark mode visually.

## 7. Don'ts
- No writing into the vault from the dashboard; no in-browser model calculation.
- Don't change `ChatMarkdown` or the chat.
- Don't add a second hypothesis store, watchlist or to-do list.
- Don't hard-code topic names or section lists.
