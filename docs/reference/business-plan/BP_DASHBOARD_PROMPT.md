# Build the business plan section of the project dashboard (K&E first, any project later) — v3 (28.11. 21:15)

## Goal
Someone who only reads the dashboard should understand 100 % of the business plan model, without opening Excel. That means every number, where each number comes from, and how the sheets flow into each other. In particular:
- what the verdict is;
- why the numbers come out that way;
- which assumptions drive them, and whether they are realistic;
- what was tested (levers);
- what would have to happen for the plan to work.

The dashboard only reads data. It never computes business numbers.

## Read first
0. There are two data files, both in the same folder: `bp_summary.json` (analysis and charts) and `bp_model_tables.json` (every Excel sheet as a table). Samples of both are in `docs/reference/business-plan/`.
1. The data file: `C:\Users\david\OneDrive\David_Work_OS\1 - Projects\9 - K&E Mobility\6 - Strategie und Business Plan\1 - Business Plan\bp_summary.json`. This is data contract B, version 2. It is generated from the Excel model by Claude's export script, and every number in it comes from the workbook. Do not edit it.
2. `modules/projects/overview.py`:
   - `_bp_summary_path()` already finds `bp_summary.json` up to 3 levels below the project folder (the legacy `08_Strategie_Konzept/` path still works).
   - `model_file` is resolved relative to the JSON file.
3. `frontend/src/components/projects/business-plan-panel.tsx`, the current version 1 panel: KPI tiles, scenario toggle, criteria. Keep it working for files with `version` 1 or no version.
4. `frontend/src/hooks/useProjectOverview.ts`, which has the `BpSummary` type.
5. `recharts` is already a dependency. Use it.
6. The dashboard design: same panels, colours and type as the rest of the project page, no emojis, calm and professional. `assets/design_inspiration/` has examples.

## Data contract B, version 2 (extend the TypeScript types to match exactly)
Every field below is optional except `kpis`, so a version 1 file still renders.
- `version` (2), `updated`, `status` ("draft" | "reviewed"), `model_version`, `model_file`, `audit_doc` (path relative to the JSON file), `currency`.
- `setup`: `{cars, financing, drivers, launch_month_base}`.
- `verdict`: `{headline, one_liner, recommendation}`.
- `kpis[]`: `{id, label, unit, values: {worst, base, best}}`. A value can be a number or a string (for example `"none in 24 m"` for payback).
- `criteria[]`: `{label, kpi, op, threshold}`, the same as version 1.
- `takeaways[]`: `{title, text}`. There are 6.
- `why_it_fails[]`: strings.
- `what_would_need_to_happen[]`: `{item, effect}`.
- `key_drivers[]`: assumption keys to highlight.
- `assumptions[]`: `{key, section, label, unit, worst, base, best, comment, source}`.
  - `source` is either an https URL or a path relative to the JSON file, for example `1 - Assumptions/01_Revenue.md`, which opens in Obsidian.
- `unit_economics`:
  - `per_car_month[]`: `{key, label, unit, values{worst, base, best}}`.
  - `waterfall_per_online_hour`: `{worst|base|best: [{label, value, total?}]}`. The values are EUR per online hour, and negative means cost.
- `sensitivity`: `{title, wages[], rows[{fare_h, contrib[]}], plan_fare_h_base}`.
- `monthly`: `{worst|base|best: {month[], revenue[], ebitda[], net_income[], closing_cash[], cum_cash_flow[]}}`, 24 months.
- `levers[]`: `{label, changes, contrib_per_car, company_result_month, peak_need}`.
- `open_questions[]`: strings.
- `setups[]`: `{id, label, cars, results: {worst|base|best: {contrib, op, cash_upfront, peak_need, payback, ni24, hours_w, netrev_h, fte}}}`. There are six operating set-ups: who drives and how many cars. `setup.active_setup` (2) is the set-up behind every detailed block (waterfall, monthly, tables, levers). `payback` can be a number or `"none in 24 m"`.
- `peak_funding`: `{definition, not_to_confuse, bridge: {worst|base|best: {launch_month, lowest_cash_month, steps[{label, value, total?}]}}}`.
  - The bridge runs: opening cash, then the cash flow before launch, during the ramp-up, in steady 2027 and in 2028, down to the lowest cash point. From there it subtracts the minimum buffer and ends at the peak funding need.
  - Steps marked `total` are levels; all other steps are changes.
- `model_flow[]`: `{step, text}`, six steps from Inputs through to Outputs.

## Data contract C: `bp_model_tables.json` (new, read-only)
- `{version, model_file, generated, note, sheets[]}`.
- Each sheet: `{name, section ("cover" | "outputs" | "inputs" | "calculations"), title, subtitle, units_note, columns[{col, header}], rows[]}`. The sheets come in this order: Cover, Outputs, Scenarios, Inputs, Unit_Economics, Setup_Funding, Monthly, Annual.
- Each row: `{row, type ("section" | "header" | "note" | "data"), cells: {<col>: {v, d, bold?, kind?, key?, top_border?, link?}}, how?}`.
  - `d` is the value already formatted the way Excel shows it, for example `(5,556)` or `15.0%`. Always display `d` and never reformat it.
  - `kind` is `input` (blue, typed assumption), `calc` (black, formula) or `link` (green, pulled from another sheet).
  - `key` means a yellow switch or threshold cell.
  - `top_border` is a total line.
  - `link` is either a URL, `1 - Assumptions/xx.md` (open it in Obsidian relative to the JSON folder), or `#Sheet!A1`, which should jump to that table on the page.
  - `how` is the row's formula in plain English, with references written as `[Sheet: Row label]`. For example: "Trips per car per month = [Online hours per car per month] × [Inputs: Trips per online hour]".
- Column D is the label and column E is the unit. The other columns are values. Their meaning is in `columns[].header`: Worst / Base / Best / Active, M1–M24, or 2027 / 2028 / Total.
- Values are the base scenario. Sheets that show worst/base/best side by side show all three.

## Layout: one "Business plan" panel, top to bottom
There are two selectors at the top of the panel, side by side:
- **Scenario** (Worst / Base / Best, default Base): good, middle or bad assumptions.
- **Set-up**: a dropdown with the six `setups[].label` entries, default `setup.active_setup`. It sets cars and who drives.

The KPI tiles (block 2) and the set-up comparison (block 0) follow both selectors, using the values from `setups[id].results[scenario]`. The detailed blocks (waterfall, monthly cash, levers, peak funding bridge, unit economics, model tables) are computed for the default set-up. When a different set-up is selected, those blocks show a small grey note: "Detail shown for set-up 2 (2 cars, 2 employed drivers); switch the model's set-up switch and re-export for others."

0. **Set-ups compared.** Place this right under the verdict.
   - A matrix: rows are the 6 set-ups, columns are Worst / Base / Best.
   - Cells show the company result per month (`op`), coloured red or green. Under each, in small grey text: peak funding need and payback.
   - The row for the selected set-up and the column for the selected scenario are highlighted.
   - Next to it, a grouped bar chart of `op` per set-up, with worst, base and best as three bars.
   - A one-line note explains the difference: "Scenarios change assumptions; set-ups change cars and who drives."

1. **Verdict bar.**
   - The headline in bold and the one-liner beneath it.
   - The recommendation in a muted callout.
   - A status badge (draft/reviewed), the model version, `updated`, and links to "Open model" and "Audit note".
2. **KPI tiles.** One row of 5 tiles:
   - Contribution per car per month
   - Net revenue per online hour vs. driver cost per online hour, both in one tile
   - Break-even gross fare per online hour, with the planned value from `sensitivity.plan_fare_h_base` beside it
   - Cash needed before launch
   - Peak funding need

   Negative numbers are red, positive green. Use German number format with the € symbol.
3. **Go / no-go criteria.** Keep the version 1 pass/fail list.
4. **Why it fails: hourly waterfall chart.** Build it from `unit_economics.waterfall_per_online_hour[scenario]`.
   - Use a recharts waterfall made from stacked bars with an invisible base.
   - Gross fares rise; VAT, the Uber fee, driver cost and car costs step down; incentives step up; the final bar is the contribution.
   - Write the label and value on each bar.
   - Put the 3–4 `why_it_fails` bullets next to it.
5. **Key takeaways.** Show the 6 cards from `takeaways` in a 3 × 2 grid. Each card has a title and 2 lines of text.
6. **Monthly cash chart.**
   - A line chart of `monthly[s].closing_cash` for all three scenarios, with the selected scenario highlighted and the others in thin grey.
   - Mark the launch month and add a zero line.
   - Under the chart, add a small toggle to switch to cumulative net income.
7. **Key assumptions table.**
   - Show the rows in `key_drivers` first, as a table with columns: label · worst · base · best · comment · source link.
   - An expander "All 68 assumptions" shows the full list grouped by `section`.
   - URL sources open in the browser. Relative `.md` sources open in Obsidian, using the existing `obsidianDocUrl` helper with the folder of the JSON file.
8. **Levers tested.** A horizontal bar chart of `levers[].company_result_month`. Make the base row stand out, colour negative bars red and positive bars green, and show the labels in full. Below it, a compact table with contribution per car and peak need.
9. **Sensitivity heatmap.** Build it from `sensitivity`:
   - Rows: gross fare per online hour. Columns: driver wage.
   - Cells coloured red to green around 0, with values in k€.
   - Mark the row closest to `plan_fare_h_base` with a "plan" tag.
10. **What would need to happen, and open questions.** Two columns. On the left, `what_would_need_to_happen` (item plus effect). On the right, `open_questions` as a checklist-style list.
11. **Unit economics table.** Collapsed by default. `unit_economics.per_car_month` with worst / base / best columns, bold totals (netrev, contrib, op).
12. **Peak funding explained.** Put this directly under the KPI tiles, or open it when the peak funding tile is clicked.
    - Show the `peak_funding.definition` text and the `not_to_confuse` note.
    - Add a waterfall chart of `peak_funding.bridge[scenario].steps`: total steps as full bars, change steps as floating bars, losses in red.
    - Underneath, a small table of the same steps.
13. **How the model works.** A horizontal flow of the 6 `model_flow` steps (boxes with arrows, each with its text). Each box links to the matching sheet in block 14.
14. **Model tables (drop-down).** A collapsed section titled "All model sheets", with an arrow toggle. When opened, it shows every sheet from `bp_model_tables.json` as a clean table, the same as in Excel:
    - Group the sheets under three small headings, Outputs, Inputs and Calculations. Use the same colour code as the Excel tabs: Outputs dark blue `#1F3864`, Inputs grey `#808080`, Calculations light blue `#8EA9DB`. Cover text goes at the top as an intro.
    - Each sheet is its own collapsible sub-section with an arrow, showing the sheet title, subtitle and units note. Then the table:
      - a dark header row from `columns[].header`;
      - `section` rows as grey band rows;
      - `note` rows in small italic grey;
      - `data` rows with the label, unit and values (right-aligned, tabular numbers);
      - bold where `bold`;
      - a top border where `top_border`;
      - value text coloured by `kind` (input blue, link green, calc default);
      - yellow background where `key`.
    - Hovering over a row label, or clicking a small "f" icon at the end of the row, shows the `how` text. In that text, every `[Sheet: Label]` is a link that scrolls to and briefly highlights that row (match by sheet name and label).
    - Monthly has 24 month columns: sticky label and unit columns, horizontal scroll, compact font.
    - Inputs: the commentary column wraps, and the source link (`link`) opens as above.
    - There is a search box above the sheets that filters rows by label across all sheets.
    - Add "Expand all" and "Collapse all" buttons.

Rules:
- Each block hides itself when its field is missing, so version 1 files still work.
- No emojis.
- Desktop first, with a sensible stack on mobile.
- Tooltips on the charts.
- The panel's collapse state is remembered like the other panels.

## Steps
1. Extend the types and add a fixture `tests/fixtures/project_side_files/bp_summary_v2.json` (copy the real file). Add a backend test that the version 2 file passes through `parse_bp_summary` unchanged, with extra keys kept.
2. Build the blocks as small components under `frontend/src/components/projects/business-plan/`, one per block.
3. Backend: serve `bp_model_tables.json` next to `bp_summary.json`. Find it in the same folder as the summary, add it to the project overview payload as `bp_tables`, or serve it from a separate endpoint if it is too large for the overview call (it is about 220 KB, so lazy-load it when the drop-down is first opened). Add a pytest for it.
4. Run the backend and frontend, open the K&E project page, and take screenshots of all three scenarios. Check that every number on screen matches `bp_summary.json`. Save the screenshots as `docs/reference/business-plan/bp_panel_<scenario>.png`.
5. Run `tsc --noEmit` and pytest. Check that a number in a model table (for example Unit_Economics contribution, base) matches the KPI tile, and that clicking `[Inputs: Trips per online hour]` in a `how` text jumps to the Inputs row.
6. Update `CLAUDE.md`: contract B version 2 and the new contract C.
7. Do not commit. David reviews first.
