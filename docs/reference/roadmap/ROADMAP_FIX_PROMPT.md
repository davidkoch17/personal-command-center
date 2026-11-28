# Fix the project roadmap so it matches the reference

Read these first, in this order:
1. `docs/reference/roadmap/roadmap_target_matrix.png` shows the TARGET. Match this layout.
2. `docs/reference/roadmap/roadmap_current_WRONG.png` shows what the K&E page shows now: the old collapsible phase list. That is wrong.
3. `frontend/src/components/projects/roadmap-swimlane.tsx`, `frontend/src/pages/project-overview.tsx`, `modules/projects/overview.py` (`parse_roadmap`).
4. The data file: `C:\Users\david\OneDrive\David_Work_OS\1 - Projects\9 - K&E Mobility\_roadmap.json`.

## Root cause (already diagnosed)
The page fell back to `RoadmapPanel` (the markdown list) because the K&E folder had no `_roadmap.json`. That file now exists: 6 phases, 7 workstreams, 51 steps and an alternative. Each step has `what`, `why`, `status_note`, `doc` and sometimes `todo_id`. Do not edit the data file. Fix only the UI.

## Step 1: verify
Start the backend and the frontend, then open the K&E project page.
- Confirm that `RoadmapSwimlane` now renders, not `RoadmapPanel`. If it does not, find out why (API field, cache, path) and fix it.
- Take a screenshot and compare it to the target picture.

## Step 2: make it look like the target, top to bottom

**A. Phase line (top).** A straight horizontal line with one dot per phase, from left to right.
- Dot colours: green = phase done, blue = current phase, grey = future.
- Under each dot: the phase name, the timing in small grey text, and "x/y" steps done.
- Gates (G1 after Decide, G2 at Run and scale) are small amber diamonds with labels.
- Clicking a phase filters the detail section to that phase.

**B. Matrix (main element, as in the picture).**
- Columns = phases ("0 · Foundation", "1 · Decide" ...), with the timing under each.
- Highlight the current phase column with a light grey background behind the header, as in the target.
- Rows = workstreams, with left-aligned labels.
- Cells are rounded tiles showing "done/total" in monospace:
  - green fill and border = all done;
  - blue = some done or in progress;
  - white with a grey border = not started;
  - a plain "–" (no tile) = no steps.
- Tiles are equal size, with generous spacing like the picture.
- Legend under the matrix: green dot "done", blue dot "in progress", white dot "not started", amber text "G1 / G2 = decision gates".
- The wind-down alternative is one row below the legend: "Alternative – wind-down (if no-go)" with 0/3. Clicking it shows its steps.

**C. Detail section (below the matrix).**
- A bordered box. When nothing is selected it says "Click a cell to see its steps."
- Clicking a cell shows a title "Phase · Workstream" and the done/total count, then one card per step.
- Each card has:
  - a status icon and the title;
  - due date and todo link if present;
  - three bullets, always visible (not collapsed): **What:**, **Why:**, **Status:** (from `status_note`);
  - an "Open in Obsidian" link built from `doc`.
- Clicking the active cell again clears the selection.

**D. Style.**
- Same look as the rest of the dashboard: no emojis, calm colours, enough white space.
- The matrix must not look cramped; it is the main element of the panel.
- On a narrow screen the matrix becomes stacked cards per workstream. That is fine, but desktop must look like the picture.

## Step 3: check
- Screenshot the result and put it next to `roadmap_target_matrix.png`. Iterate until it matches.
- Click 3 cells (one done, one in progress, one open) and the alternative row. Each shows the right steps with What/Why/Status and a working Obsidian link.
- Run `tsc --noEmit` and the existing tests.
- Projects without `_roadmap.json` still show the old list. Keep that fallback.
- Save the final screenshot as `docs/reference/roadmap/roadmap_result.png`.
- Do not commit; David reviews first.
