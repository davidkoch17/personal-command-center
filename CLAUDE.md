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
- `/projects/<Nr>`: Reihenfolge Status → To-dos (Stern/`session: true` oben als "working on now · starred", Rest darunter) → Roadmap → Business plan → Notes → Activity/Files → Where → Updates. Handover-Log und ✅-Liste werden auf der Projektseite nicht mehr angezeigt (bleiben in den Dateien). Abschnitt "to-dos" direkt unter Status mit allen Tasks `project == Ordner` (gleiche Karte, gleiches Drag & Drop, gleicher Query-Key → sofort synchron). Neue Tasks dort bekommen das Projekt automatisch. Projektkarten zeigen "x open · y this weekend".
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
- YAML-Frontmatter: `project`, `status` (`active` | `waiting` | `paused` | `done`), `updated` (YYYY-MM-DD), `next_action`, `review_by` (YYYY-MM-DD), optional `order` (Integer, Schritte von 10).
- `order` = Position der Projektkarte innerhalb ihres Status-Abschnitts auf `/projects` (kleiner zuerst). Fehlt `order`, kommt das Projekt nach den sortierten, nach Ordnernummer. Das Dashboard legt den Key beim ersten Drag & Drop in einem Abschnitt an.
- Abschnitte werden am Emoji in der `##`-Überschrift erkannt (Text daneben ist frei):
  - `## 🧭` Status — Freitext mit `**Was gerade läuft:**` und `**Nächste Aktion:**`.
  - `## ✅` Offen — `- [ ]` / `- [x]`, gruppiert unter fetten Zeilen `**Gruppe**`. ⏳ im Text = wartet auf jemanden.
  - `## 🕒` Letzte Aktivität — `- **DD.MM.** Text`, neueste zuerst.
  - `## 📝` Notizen & Entscheidungen — Freitext/Bullets (wird als Markdown gerendert).
  - `## 📂` Wo liegt was — Markdown-Tabelle; erste Spalte = Pfad relativ zum Projektordner (in Backticks), dann klickbar.
  - `## 💬` Updates — Eingangskorb: HTML-Kommentar, darunter freie Zeilen.
  - `## 🗺` Roadmap (optional) — verschachtelte Checkliste: oberste Ebene `- [ ] **Phase** — Zeitraum` = Phase, eingerückte `- [ ]` = Schritte. Panel "roadmap" auf der Projektseite (Phasen mit Fortschritt, aufklappbar; `frontend/src/components/projects/roadmap-panel.tsx`).
  - `## 📊` Business plan (optional) — Markdown, wird als Panel "business plan" gerendert.
- Ein Abschnitt endet an der nächsten Überschrift oder an einer `---`-Linie (Footer). Fehlende Abschnitte/Datei = leer, kein Fehler.
- Dashboard-Flags: `stale` = letzte Aktivität UND neueste Dateiänderung älter als 21 Tage; `review_due` = `review_by` ≤ heute.
- Optionale Frontmatter-Keys für den Kopf der Projektseite:
  - `decision` (Text) + `decision_due` (YYYY-MM-DD) → Chip "decision · due DD.MM." und Kasten "open decision".
  - `cash_balance` (Zahl, z. B. `1164.06`), `cash_as_of` (YYYY-MM-DD), `cash_source` (Text, Tooltip) → Chip "Cash 1.164,06 € · as of DD.MM.". Keine Kontonummern/IBANs.

### 2a. Projektseite (`/projects/<id>`), gleiche Reihenfolge für alle Projekte
1. Kopf: Name, Intro, Status-Pill, Chips (Phase "N of M · Titel" = erste nicht fertige Roadmap-Phase, Decision, Cash, die nächsten 3 datierten offenen To-dos des Projekts; überfällig rot).
2. Fokus-Zeile: links "working on now" = Stern-To-dos (`session: true`), rechts "next action" + "open decision".
3. Roadmap: `_roadmap.json` → Swimlane-Ansicht; sonst `## 🗺` → Listenansicht; sonst nichts.
4. Business plan: `08_Strategie_Konzept/bp_summary.json` → KPI-Ansicht; sonst `## 📊` als Markdown; sonst nichts.
5. "other to-dos" (ohne Stern), 6. "notes and decisions" (`## 📝`), 7. "archive" (zugeklappt, pro Projekt gemerkt): Aktivität, geänderte Dateien, Wo liegt was, Updates.
- Handover-Log und die ✅-Checkliste werden auf der Seite nicht angezeigt (Dateien bleiben unverändert). Keine Emojis in der UI.

### 2b. Datenvertrag A – `_roadmap.json` im Projektordner (schreibt Chat-Claude, Dashboard liest nur)
```json
{ "version": 1, "updated": "YYYY-MM-DD",
  "phases": [ {"id": "P0", "title": "Foundation", "timing": "2025–2026", "gate": null} ],
  "workstreams": [ {"id": "vehicle", "title": "Vehicle", "doc": "09_Roadmap/04_Vehicle.md"} ],
  "steps": [ {"id": "veh-01", "title": "Choose a taxi-ready car", "phase": "P2", "workstream": "vehicle",
              "status": "done|in_progress|open|blocked|skipped", "due": "YYYY-MM-DD|null",
              "what": "one sentence", "why": "one sentence", "status_note": "one sentence",
              "todo_id": "id in todos.json|null", "doc": "09_Roadmap/04_Vehicle.md#Choose a taxi-ready car|null"} ],
  "alternative": {"title": "Wind-down (if no-go)", "steps": [ gleiche Form, phase/workstream dürfen null sein ]} }
```
- Neu (alle optional): `workstream.doc` (Link "doc" am Zeilentitel), `step.what` / `step.why` / `step.status_note` (je ein Satz, als Bullets in der Detailkarte), `step.doc` (Vault-Pfad relativ zum Projektordner, optional `#Überschrift`). `gate` = Raute zwischen dieser und der nächsten Phase, Label darunter.
- Obsidian-Link: `obsidian://open?vault=David_Work_OS&file=<Projektordner>/<doc>`; eine Überschrift wird als `%23<Überschrift>` an den file-Parameter gehängt (`obsidianDocUrl` in `useProjectOverview.ts`).
- Phasenzustand wird nie gespeichert, sondern vom Backend aus den Schritten abgeleitet: `done` (hat Schritte, alle `done`/`skipped`), `current` (erste nicht fertige Phase), `future`. Jede Phase bekommt `done` / `total` / `state`, die Roadmap `current_phase` und `progress` ({phases_done, phases, steps_done, steps}). Unbekannter Schritt-Status zählt als `open`.
- Anzeige: Phasenlinie (Klick auf einen Punkt filtert die Matrix auf diese Spalte), Matrix Workstreams × Phasen (grün = alles erledigt, blau = teilweise/in Arbeit, grau = nicht begonnen, Strich = keine Schritte), Alternative als gestrichelte Zeile, Detailbereich (Standard: aktuelle Phase, alle Workstreams) mit einer Karte pro Schritt; Chip "to-do" nur, wenn `todo_id` in todos.json existiert (öffnet den To-do-Dialog). Unter 640 px: Phasenlinie senkrecht, Matrix als Liste pro Workstream.
- Backend: `read_overview()` liefert `roadmap` (geprüftes JSON oder `null`) und `roadmap_error` (Text bei ungültigem JSON); wirft nie. Einträge ohne `id` (Phasen/Workstreams) oder ohne `title` (Schritte) werden ignoriert. Ungültiges JSON → kurze Fehlerzeile im Roadmap-Panel und Fallback auf die `## 🗺`-Liste.
- Tests: `tests/test_project_overview.py` (Parsing + abgeleitete Phasenzustände) mit `tests/fixtures/project_side_files/_roadmap.json`.

### 2c. Datenvertrag B – `08_Strategie_Konzept/bp_summary.json` (schreibt das Business-Modell, Dashboard liest nur)
```json
{ "version": 1, "updated": "YYYY-MM-DD", "status": "draft|reviewed",
  "model_file": "08_Strategie_Konzept/KE_Business_Plan_Model.xlsx", "currency": "EUR",
  "kpis": [ {"id": "contribution_car_month", "label": "Contribution per car per month", "unit": "EUR|h|months|%",
             "values": {"worst": 0, "base": 0, "best": 0}} ],
  "criteria": [ {"label": "Contribution per car above 500 € / month", "kpi": "contribution_car_month", "op": ">=", "threshold": 500} ] }
```
- Anzeige: Szenario-Umschalter (Standard base), bis zu 4 KPI-Kacheln, Kriterien mit erfüllt/nicht erfüllt, Status-Badge (draft = gelb, reviewed = grün), Quelle mit klickbarer `model_file`. Jedes Projekt darf die Datei haben.
- Backend: `bp_summary`, `bp_summary_error`, `bp_model_path`, `bp_model_exists`. Tests: `tests/test_project_overview.py` mit Fixtures in `tests/fixtures/project_side_files/` (nie in den Vault schreiben).

### 3. Schreibregeln
- Das Dashboard schreibt nur drei Dinge: einen Haken unter ✅ umschalten, eine Zeile `- DD.MM. HH:MM – <Text>` unter 💬 anhängen, und `status` / `order` im Frontmatter setzen (Status-Pill auf Karte und Projektseite, Drag & Drop auf `/projects`). Jedes Mal: Datei frisch lesen → nur diese Zeile(n) ändern (fehlender `order`-Key wird vor dem schließenden `---` eingefügt) → `updated` im Frontmatter setzen → `_overview.md.bak` anlegen → atomar schreiben (temp + replace). Der Body wird dabei nie angefasst; Zeilenenden bleiben erhalten.
- API: `PATCH /api/projects/{id}` mit `{status?, order?}`, `POST /api/projects/reorder` mit `[{id, order, status?}]` (alles wird vor dem ersten Schreiben validiert; `status` nur `active` | `waiting` | `paused` | `done`, sonst 400). Code: `set_meta` / `reorder` in `modules/projects/overview.py`.
- `/projects`: Abschnitte Active, Waiting, Paused, Done (Done zugeklappt); die vier Kacheln oben filtern (`?filter=active|open|review_due|stale`, eine gleichzeitig, Drag & Drop ist dann aus). Zahlen auf Karten und "Open Items" kommen aus `todos.json`, nicht aus den ✅-Checkboxen.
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
