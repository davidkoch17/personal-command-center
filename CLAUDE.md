# Personal Command Center

Local Streamlit dashboard for David. Reads his Obsidian vault from OneDrive; renders tasks, projects, finances, habits, and more.

## Vault location
`C:\Users\david\OneDrive\David_Work_OS\`

## Read these vault files for human context
- `99_System\Personal_Memory.md`
- `99_System\Project_Index.md`
- `99_System\Task_Command_Center.md`
- `99_System\Command_Center_Architecture.md`

## Code rules
- Python 3.12+, typed where reasonable.
- Small modules, single-responsibility functions, docstrings.
- No prints — use logging.
- Keep dashboard code in `dashboard/`. Business logic in `modules/`. Shared utilities in `core/`.

## Vault I/O rules (critical)
- When READING vault files: any approach is fine (Read tool, Python open, pandas, etc.).
- When WRITING vault files (any file inside `C:\Users\david\OneDrive\David_Work_OS\`):
  - Use Python file I/O ONLY. Do NOT use the Edit or Write tool.
  - Reason: Claude Code's Edit/Write tool has documented bugs with OneDrive sync (silent truncation, corruption). Python file I/O is safe.
  - Before any write, save a `.bak` copy of the target file.
- Files INSIDE this code repo can be edited via Edit/Write normally.

## To-do-Tracker

### 1. Single Source of Truth
- Alle Personal-Admin-To-dos liegen in EINER Datei: `TODOS_FILE` aus `core/config.py`
  (= `OneDrive\David_Work_OS\1 - Projects\5 - Personal Admin\5 - Routines\todos.json`).
- Dieselbe Datei wird von drei Stellen bearbeitet: Dashboard (Browser, Tab `/todos` + `/today`), Claude Code (hier) und Chat-Claude im claude.ai-Projekt "Personal Admin" (über den OneDrive-Connector).
- Die Kopie in `4 - Health and Fitness\todos.json` ist veraltet und wird nicht benutzt.

### 2. Schema (version 1)
- Datei: `{ "version": 1, "updated": "YYYY-MM-DD", "tasks": [...] }`
- Task: `id` (slug, nie ändern), `title`, `project`, `area`, `priority` (1–3), `order`, `status` (`open` | `in_progress` | `waiting` | `done`), `due` (`YYYY-MM-DD` oder `null`), `notes` (mehrzeilig), `session`, `subtasks[ {title, done, priority?} ]`.
- `project` = exakter Projektordnername aus `1 - Projects` (Muster `^\d+ - `), z. B. `"5 - Personal Admin"`, `"9 - K&E Mobility"`. Gültige Werte liefert `GET /api/todos` als `projects` (neue Ordner erscheinen automatisch). Fehlt `project`, zeigt das Dashboard den Task unter `5 - Personal Admin` mit Hinweis "no project" (geschrieben wird dabei nichts).
- `area` = feinerer Tag innerhalb des Projekts. Areas aktuell: Banking, Wohnung, Versicherung, Rechnungen, Business, Career, Investing, Reading, Other.
- `order` = Integer-Sortierposition, kleiner zuerst, Schritte von 10. Sortiert wird innerhalb eines Blocks (Priorität bzw. Projekt) erst nach der anderen Dimension, dann nach `order`. Neue Tasks bekommen max(order) + 10. Fehlt `order`, kommt der Task ans Ende (Dateireihenfolge).
- `session: true` = Task steht in der "Working session" (dieses Wochenende). Fehlt das Feld oder `false`, ist er nicht drin. Entfernen setzt ein vorhandenes Feld auf `false`, legt aber nie eins neu an.
- Der Store erzwingt: `priority` (Task + Subtask) nur 1–3, `area` nur aus `AREAS` in `modules/todos/store.py` (neue Tasks ohne Area → `Other`), `project` nur existierende Projektordner (die API antwortet sonst mit 400 und klarer Meldung). Neue Area = dort ergänzen; die UI-Auswahl kommt per API mit. Geprüft wird nur das gerade geänderte Feld, damit Altbestand einen Status-Toggle nie blockiert.
- Unbekannte Felder (auf Datei-, Task- und Subtask-Ebene) nie löschen.

### 2a. Dashboard-Ansichten
- `/todos`: "working session" (alle `session: true`) und "all to-dos" (alles Offene), jeweils "by priority" (Blöcke P1–P3, darin nach Projekt) oder "by project" (Blöcke in Ordnerreihenfolge, darin nach Priorität). Wahl wird im Browser gemerkt.
- `/projects/<Nr>`: Abschnitt "to-dos" direkt unter Status mit allen Tasks `project == Ordner` (gleiche Karte, gleiches Drag & Drop, gleicher Query-Key → sofort synchron). Neue Tasks dort bekommen das Projekt automatisch. Projektkarten zeigen "x open · y this weekend".
- Drag & Drop (`@dnd-kit`, Maus/Touch über den Griff/Tastatur): innerhalb eines Blocks ändert sich `order`, in einen anderen Block zusätzlich `priority` bzw. `project`. Ein Drop = ein `POST /api/todos/reorder` mit `[{id, order, priority?, project?}]`; nur der Zielblock wird in 10er-Schritten neu nummeriert, und es werden nur Tasks gesendet, deren Werte sich ändern.
- Die `## ✅`-Checkboxen in `_overview.md` bleiben die erzählende Übersicht und werden nicht mit `todos.json` synchronisiert. Quelle der Wahrheit für To-dos ist `todos.json`.

### 2b. Erinnerungen und Screenshot-Import
- Fällige To-dos: jeden Abend 18:00 ein Push aufs iPhone via ntfy (`modules/todos/reminders.py`, Lifespan-Loop, holt verpasste Läufe beim nächsten Start nach). Inhalt: überfällig / heute / morgen / nächste 7 Tage, nur Titel + Datum. Konfig: `NTFY_TOPIC` (+ optional `NTFY_SERVER`) in `.env`; Status + Testknopf unter Settings → to-do reminders.
- Screenshot einfügen (Strg+V im To-dos-Tab, oder "from screenshot"): Claude liest das Bild (`modules/todos/screenshot.py`, `claude -p` mit Read-Tool) und schlägt Tasks vor; erst nach Bestätigung schreibt `store.create_tasks` alles in einem Schritt.

### 3. Schreibregeln (gelten für jede Änderung, auch manuell)
- Immer über `modules/todos/store.py` schreiben (`create_task`, `update_task`, `set_subtask_done`, `reorder`, `delete_task`): Datei frisch lesen → nur die Felder der betroffenen Tasks ändern → Backup `todos.backup.json` → `updated` setzen → atomar schreiben (temp + replace).
- Nie aus einer In-Memory-Kopie überschreiben — Chat-Claude kann parallel ändern. Hat sich die Datei zwischen Lesen und Schreiben geändert, liest der Store neu und wendet die Änderung erneut an (bis zu 3 Versuche).
- Der Store schreibt im Stil der Datei (Einrückung, Zeilenenden, abschließender Zeilenumbruch), damit ein Diff nur die geänderten Zeilen zeigt. Chat-Claude bitte ebenfalls mit 2 Leerzeichen Einrückung und `ensure_ascii=False` schreiben.
- Keine Kartennummern, Passwörter oder Freischaltcodes in die Datei. IBANs von Zahlungsempfängern sind erlaubt (der Store blockt Luhn-gültige Kartennummern, IBANs nicht).
- Nie mit dem Edit/Write-Tool an `todos.json` (siehe Vault I/O rules).

### 4. Arbeitsweise
- Wenn David hier sagt "neues To-do", "hak X ab" oder "Notiz zu Y", ändere `todos.json` direkt (über den Store).
- Erledigtes nicht löschen, sondern auf `status: "done"` setzen.
- Entscheidungen als done-Task mit Datum festhalten (z. B. "Entscheidungen 2026-11-08").
- Tests: `python -m pytest tests/test_todos.py`.

## Project overviews (`_overview.md`)

### 1. Wo und wofür
- Jeder Projektordner `1 - Projects\<Nr> - <Name>\` hat eine `_overview.md`. Sie ist die einzige Quelle für die Projektübersicht im Dashboard (`/projects`, `/projects/<Nr>`, Kachel auf `/today`).
- Gepflegt von David (Obsidian oder Dashboard) und Claude (Chat-Sessions, Claude Code). Projekt-ID im Dashboard = die Ordnernummer (`3`, auch `03` oder der volle Ordnername werden aufgelöst).
- Code: `modules/projects/overview.py` (Parser + Schreibfunktionen), API in `backend/api/projects.py`, Tests `python -m pytest tests/test_project_overview.py`.

### 2. Format
- YAML-Frontmatter: `project`, `status` (`active` | `waiting` | `paused` | `done`), `updated` (YYYY-MM-DD), `next_action`, `review_by` (YYYY-MM-DD).
- Abschnitte werden am Emoji in der `##`-Überschrift erkannt (Text daneben ist frei):
  - `## 🧭` Status — Freitext mit `**Was gerade läuft:**` und `**Nächste Aktion:**`.
  - `## ✅` Offen — `- [ ]` / `- [x]`, gruppiert unter fetten Zeilen `**Gruppe**`. ⏳ im Text = wartet auf jemanden.
  - `## 🕒` Letzte Aktivität — `- **DD.MM.** Text`, neueste zuerst.
  - `## 📝` Notizen & Entscheidungen — Freitext/Bullets (wird als Markdown gerendert).
  - `## 📂` Wo liegt was — Markdown-Tabelle; erste Spalte = Pfad relativ zum Projektordner (in Backticks), dann klickbar.
  - `## 💬` Updates — Eingangskorb: HTML-Kommentar, darunter freie Zeilen.
- Ein Abschnitt endet an der nächsten Überschrift oder an einer `---`-Linie (Footer). Fehlende Abschnitte/Datei = leer, kein Fehler.
- Dashboard-Flags: `stale` = letzte Aktivität UND neueste Dateiänderung älter als 21 Tage; `review_due` = `review_by` ≤ heute.

### 3. Schreibregeln
- Das Dashboard schreibt nur zwei Dinge: einen Haken unter ✅ umschalten und eine Zeile `- DD.MM. HH:MM – <Text>` unter 💬 anhängen. Jedes Mal: Datei frisch lesen → genau eine Zeile ändern → `updated` im Frontmatter setzen → `_overview.md.bak` anlegen → atomar schreiben (temp + replace). Zeilenenden bleiben erhalten.
- Claude schreibt die Dateien nur mit Python-I/O (nie Edit/Write-Tool, siehe Vault I/O rules), mit `.bak` vorher, frisch gelesen und gezielt geändert, nie aus einer alten Kopie.
- Davids Formulierungen nicht umschreiben; keine IBANs, Ausweis- oder Kontonummern.

### 4. Pflege durch Claude (am Ende jeder Session, die ein Projekt berührt)
- Status + `next_action` aktualisieren, Erledigtes abhaken und oben unter 🕒 eintragen, Entscheidungen unter 📝, `updated` setzen, `review_by` bei Bedarf weiterschieben.
- Zeilen unter 💬 Updates in Status / Offen / Aktivität einarbeiten und den Abschnitt danach leeren (den HTML-Kommentar stehen lassen).

## Cross-project system (`_handover.md` + standard files)

### 1. The system
- One claude.ai project per vault project folder; the shared files in OneDrive are the bridge. Full protocol: `99 - System/SOPs/Cross_Project_Protocol.md` (vault). Templates: `99 - System/Templates/Project/`.
- Every `1 - Projects/<N> - <Name>/` has: `_overview.md`, `_handover.md`, `_claude_project_instructions.md` (paste into the claude.ai project), `CLAUDE.md`, `Project_Log.md`, `README.md`. Overview of all projects: `99 - System/Project_Index.md`.
- To-dos for every project live in `todos.json` with `project` = the exact folder name (see To-do-Tracker above). Personal Admin is the hub (weekly review across all projects).

### 2. `_handover.md` format
- Short header, a `---` line, then one entry per message, newest on top: `## YYYY-MM-DD – From → To (topic)` followed by free Markdown. `---` lines between entries are allowed.
- Code: `modules/projects/handover.py` (parser, `inbox`, `add_entry`), API in `backend/api/projects.py`: `GET /api/projects/{id}/handover`, `POST /api/projects/{id}/handover` (`{text, to?, topic?}`), `GET /api/projects/handovers/inbox?to=Personal Admin&days=14`. `GET /api/projects` cards carry `handover_latest`. Tests: `python -m pytest tests/test_handover.py`.
- Dashboard: section "handover" on each project page (newest 3, expandable, "add note"), badge "new handover" on `/projects` cards (last seen entry per project in localStorage), tile "handovers for personal admin" on `/today`.

### 3. Write rules
- The dashboard only inserts one entry on top: re-read → insert → `_handover.md.bak` → atomic replace, line endings kept. Never rewrite or reorder existing entries.
- Claude edits these files only with Python I/O (see Vault I/O rules), `.bak-YYYYMMDD` first. No IBANs, ID or account numbers; no emojis in new text (the section emojis in `_overview.md` headings stay – the parser needs them).

## Global rule from David
When a task genuinely needs original creative thinking (David's voice, his principles, his strategy), STOP and tell David to think in Miro or OneNote first, then come back. Do not produce the creative output for him.

## Tech stack
Python 3.12+, Streamlit, pandas, python-frontmatter, python-dotenv, watchdog. Claude Agent SDK to be added later.

## Run
`streamlit run dashboard/app.py`
