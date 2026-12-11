# Personal Command Center

Local Streamlit dashboard for David. Reads his Obsidian vault from OneDrive; renders tasks, projects, finances, habits, and more.

## Vault location
`C:\Users\david\OneDrive\1 - Home\`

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
- When WRITING vault files (any file inside `C:\Users\david\OneDrive\1 - Home\`):
  - Use Python file I/O ONLY. Do NOT use the Edit or Write tool.
  - Reason: Claude Code's Edit/Write tool has documented bugs with OneDrive sync (silent truncation, corruption). Python file I/O is safe.
  - Before any write, save a `.bak` copy of the target file.
- Files INSIDE this code repo can be edited via Edit/Write normally.

## To-do-Tracker

### 1. Single Source of Truth
- Alle Personal-Admin-To-dos liegen in EINER Datei: `TODOS_FILE` aus `core/config.py`
  (= `OneDrive\1 - Home\1 - Projects\5 - Personal Admin\5 - Routines\todos.json`).
- Dieselbe Datei wird von drei Stellen bearbeitet: Dashboard (Browser, Tab `/todos` + `/today`), Claude Code (hier) und Chat-Claude im claude.ai-Projekt "Personal Admin" (über den OneDrive-Connector).
- Die Kopie in `4 - Health and Fitness\todos.json` ist veraltet und wird nicht benutzt.

### 2. Schema (version 1)
- Datei: `{ "version": 1, "updated": "YYYY-MM-DD", "tasks": [...] }`
- Task: `id` (slug, nie ändern), `title`, `project`, `area`, `priority` (1–3), `order`, `status` (`open` | `in_progress` | `waiting` | `done`), `due` (`YYYY-MM-DD` oder `null`), `start` (optional, `YYYY-MM-DD` oder `null`), `waiting_on` (optional, Text), `notes` (mehrzeilig), `session`, `subtasks[ {title, done, priority?} ]`.
- `start` = "From"-Datum, erster Tag, an dem der Task machbar ist. **Later** = `start` > heute UND `due` nicht innerhalb von 7 Tagen (Sicherheitsnetz); sonst aktiv (ohne `start` wie bisher). Regel: `store.is_later()` / `isLater()` in `todo-meta.ts`. Leeren setzt ein vorhandenes Feld auf `null`, legt aber nie eins neu an. Claude Code setzt `start` nicht massenhaft; das machen die claude.ai-Projekte.
- `waiting_on` = worauf ein `waiting`-Task wartet (Pflicht beim Setzen über das Formular). Wird beim Zurücksetzen auf `open` behalten, aber nicht angezeigt.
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
- Waiting und Later gehören zu ihrer Gruppe: am Ende jedes Blocks (Projekt bzw. P1–P3, in jeder Ansicht inkl. Projektseite) zwei zugeklappte Unterabschnitte **"Waiting · N"** (`waiting`-Tasks, `waiting_on` als graue zweite Zeile, nicht ziehbar) und **"Later · N"** (nach `start` sortiert, ohne Monatsüberschriften; Karten 50 % Deckkraft, P-Badge ohne Füllung, rechts "from DD.MM." + Fälligkeit, Hover = normal). Leere Unterabschnitte sind ausgeblendet; ein Block nur mit Waiting/Later bleibt sichtbar (aktiv 0). Kopf: `Personal Admin · 11 · 3 waiting · 0 later` (aktive Zahl, Rest klein und grau). Keine globalen Waiting/Later-Blöcke. Ein Later-Task erscheint nie in den Hauptblöcken, auch nicht mit `session: true`. Ist `start` erreicht, kommt er zurück in seinen Block, 3 Tage mit Pille "new".
- Zählungen: Later-Tasks zählen nicht als offen, nicht in der Session und nicht auf den Projektkarten (`todo_later` separat, "· z later").
- Formular (aufgeklappte Karte und Bearbeiten-Dialog): Feld "From" neben "Due"; Checkbox "Waiting on others" → Pflichtfeld "Waiting on" (ohne Text blockiert Save mit "Add what you're waiting on"); speichern setzt `status: "waiting"` + `waiting_on`, Abhaken setzt `open`. Bestehende Waiting-Tasks ohne `waiting_on`: Feld mit der ersten Notizzeile vorbelegt.
- Die `## ✅`-Checkboxen in `_overview.md` bleiben die erzählende Übersicht und werden nicht mit `todos.json` synchronisiert. Quelle der Wahrheit für To-dos ist `todos.json`.

- Aufgeklappte Karte: Subtasks zuerst, darunter Notizen zugeklappt (`▸ notes` + erste Zeile grau als Vorschau; ohne Notizen "add notes…"). Klick klappt die Notizen auf (Linkify, Klick = Bearbeiten wie bisher). Zustand pro Karte, nicht gespeichert.
- "expand all / collapse all" (`frontend/src/components/todos/expand-all.tsx`, Context `TodoExpandProvider`): auf `/todos` neben "by priority / by project", auf `/projects/<Nr>` im Panel "other to-dos" (gilt auch für die Stern-Karten). Expand all öffnet alle Karten (Notizen bleiben zu), danach toggelt jede Karte wieder einzeln. Letzte Wahl in localStorage pro Seite (`cc-todos-expand`, `cc-todos-expand-project-<Nr>`). `/today` hat keine To-do-Karten (eigene Kurzzeilen), daher kein Schalter.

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

## Time tracking (`time_log.json`)

### 1. Zweck und Begriffe
- Ziel: sehen, wohin die Zeit geht – pro Projekt und wie viel davon David voranbringt. Keine To-do-Zählerei; Zeit ist die Kennzahl.
- Jede Session hat einen Modus: **Forward** (bringt voran: Lernen, besser werden, echte Projektarbeit) oder **Admin** (Papierkram, Organisieren, Dashboard-/System-Arbeit). Genau diese Bezeichnungen in der UI.
- **Forward %** = Forward-Minuten ÷ alle Minuten (Hauptkennzahl). Nicht "deep work" oder "growth" nennen.
- Nur ein Timer gleichzeitig: Start auf einem anderen Projekt stoppt und speichert den laufenden zuerst.

### 2. Datei (Single Source of Truth)
- `TIME_LOG_FILE` aus `core/config.py` = `OneDrive\1 - Home\1 - Projects\5 - Personal Admin\5 - Routines\time_log.json` (neben `todos.json`). Das Backend legt sie beim Start an, falls sie fehlt (Default-Settings, leere Sessions).
- Format (version 1):
```json
{ "version": 1, "updated": "YYYY-MM-DD",
  "active": null | {"project", "mode", "start", "paused_minutes", "paused_at": null | "ISO"},
  "settings": {"idle_prompt_minutes": 180, "week_starts": "monday",
               "goals": {"weekly_total_h": null, "monthly_total_h": null, "forward_pct_target": 70},
               "project_meta": {"9 - K&E Mobility": {"default_mode": "forward", "weekly_target_h": 5, "monthly_target_h": null, "color": "#rrggbb"}}},
  "sessions": [{"id": "s_YYYYMMDD_HHMM", "project", "mode": "forward|admin", "start", "end", "minutes", "note", "source": "timer|manual"}] }
```
- Zeiten ISO 8601 mit Europe/Berlin-Offset. `project` = exakter Projektordnername (gleiche Regel wie `todos.json`). `minutes` = Laufzeit minus Pausen, ganze Minuten; Sessions unter 1 Minute werden verworfen.
- Ziele (Time goals): `weekly_target_h` pro Projekt (0 = kein Ziel), `monthly_target_h` (`null` = auto = Wochenziel × 4,3; ein eingetippter Wert ist fix, "auto" setzt zurück). `settings.goals`: `weekly_total_h` / `monthly_total_h` (`null` = auto = Summe der Projekte), `forward_pct_target` (Standard 70). Stundenwerte in 0,5-h-Schritten. Beim Start ergänzt `migrate_goals()` fehlende Keys (vorher `time_log.json.bak-YYYYMMDD`). Abgeleitete Felder (`monthly_auto`, `monthly_goal_h`, `*_effective_h`) liefert nur die API, sie werden nie gespeichert.
- Tempo (pace): `status` = `reached` (Ist ≥ Ziel, grün) | `behind` (Ist < Ziel × verstrichener Anteil der Periode, amber) | `on_track` | `none` (kein Ziel, grau). Woche = Mo–So, Monat = Kalendermonat, Europe/Berlin.
- `project_meta`: fehlende Projekte bekommen automatisch `{default_mode: forward, weekly_target_h: 0, monthly_target_h: null}`; `color` wird automatisch vergeben (Personal Admin grau), gilt in allen Charts, der Kachel und den Projekt-Chips. Defaults: K&E 5 h, Career 3 h, Equity Research 3 h, Portfolio 1 h, Learning 2 h; Personal Admin = admin.
- Statistik: Sessions über Mitternacht werden pro Tag (und Stunde) aufgeteilt; gespeichert bleibt eine Session. Sessions mit Pausen verteilen ihre Minuten anteilig über Start–Ende. Nur abgeschlossene Sessions zählen (der laufende Timer nicht).

### 3. Schreibregeln (auch für Chat-Claude)
- Immer über `modules/time/store.py` (oder gleiche Regeln): Datei direkt vor dem Schreiben frisch lesen → nur die betroffenen Einträge ändern → `time_log.json.bak` → `updated` setzen → atomar schreiben (temp + replace). Bei gleichzeitiger Änderung neu lesen und erneut anwenden, nie überschreiben. Unbekannte Felder nie löschen.
- Claude schreibt die Datei nur mit Python-I/O (siehe Vault I/O rules). Chat-Claude liest sie für den Weekly Review (Stunden pro Projekt, Forward %, Ziel vs. Ist) und darf Sessions anhängen.

### 4. API (`backend/api/time.py`, Code `modules/time/`)
- Timer: `GET /api/time/active` (mit `elapsed_seconds`), `POST /api/time/start {project, mode?}`, `POST /api/time/pause`, `POST /api/time/resume`, `POST /api/time/stop {note?, end?}` (`end` = "Stop at …").
- Sessions: `GET /api/time/sessions?from&to&project`, `POST /api/time/sessions` (manuell), `PATCH /api/time/sessions/{id}`, `DELETE /api/time/sessions/{id}`.
- Auswertung: `GET /api/time/summary?range=week|month|year|all&ref=YYYY-MM-DD` (Summe, pro Projekt, pro Modus, Forward %, Ø pro aktivem Tag, Top-Projekt, Ziel vs. Ist der Woche, 12-Wochen-Serien, Wochentag×Stunde-Heatmap), `GET /api/time/kpis?ref` (Woche + Monat + Vorwoche + Vormonat, heute).
- Ziele: `GET /api/time/goals?ref` (Woche + Monat: pro Projekt Ziel, Ist, Soll bis jetzt, `behind_h`, `status`; Gesamtziel; Forward %).
- Settings: `GET|PATCH /api/time/settings` (`project_meta` default_mode / weekly_target_h / monthly_target_h (Zahl oder `"auto"`) / color, `goals` {weekly_total_h, monthly_total_h (Zahl oder `"auto"`), forward_pct_target}, `idle_prompt_minutes`). `GET /api/projects` liefert `time_week_h` / `time_month_h` pro Projekt.
- Tests: `python -m pytest tests/test_time.py`. Dev-Backend (`.claude/launch.json`) schreibt in eine Scratch-Kopie (`TIME_LOG_FILE`), nie in die echte Datei.

### 5. Dashboard
- Globale Leiste "now working" (alle Seiten, solange ein Timer läuft): Projekt (Link), Modus, Live-Zeit, Pause/Resume, Stop (mit optionaler Notiz). Nach `idle_prompt_minutes`: "Still working on …?" mit "Yes, keep going" / "Stop now" / "Stop at …". Pollt `/api/time/active` alle 30 s und bei Fensterfokus. Auf dem Handy nur Projekt, Zeit, Stop.
- Projektseite: unter "Open in Obsidian" Forward/Admin-Schalter + "Start working" (läuft → Stop mit Live-Zeit, danach "What did you work on? (optional)"). Sonst keine neuen Blöcke.
- Settings → "Time goals" (`frontend/src/components/time/time-goals-section.tsx`, Anker `/settings#time-goals`) ist die einzige Stelle zum Bearbeiten: oben Gesamtziel Woche / Monat / Forward %, darunter eine Zeile pro aktivem Projekt (Ordnerreihenfolge, Farbpunkt = Farbwahl): Mode, Weekly goal, Monthly goal (grau "auto" + Reset-Symbol), This week / This month als Mini-Balken "3.5 / 5 h". Speichern bei Blur/Enter mit Häkchen, kein Save-Knopf. Darunter die Idle-Minuten.
- `/projects`: laufende Karte mit 2px-Akzentrahmen + "Live · 0:42"; fünfte Kachel "Time" ("12.5 / 20 h" Woche, Monat "x / y h", Forward % vs. Ziel, Wochen-Balken nach Projektfarben, "Now: …") → Link auf `/time`; jede Karte "x h this week".
- `/time`: KPI-Reihe (immer Woche UND Monat: Zeit vs. Ziel, Forward % vs. Ziel, Top-Projekt, ▲/▼ zur Vorperiode), "target vs. actual" mit Week/Month-Schalter (Tempo-Farben, Strich = Soll bis jetzt), Charts mit eigenem Bereich (Week/Month/Year/All, ‹ ›), Session-Liste (Filter, Inline-Edit, Löschen mit Bestätigung, "Add session"), Link "Edit goals" → Settings.
- `/today`: Kachel "Today · this week / Ziel · Forward % / Ziel", laufender Timer bzw. letztes Projekt mit "Start again", die 3 Projekte am weitesten hinter dem Tempo (Soll bis jetzt − Ist, nicht der absolute Abstand). To-dos "By project": ▶ im Block-Kopf startet den Timer.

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
2b. Knowledge (nur mit `3 - Knowledge/`, siehe Datenvertrag D): where we stand + what to do next, Karte + latest topics, Detailbox.
3. Roadmap: `_roadmap.json` → Swimlane-Ansicht; sonst `## 🗺` → Listenansicht; sonst nichts.
4. Business plan: `bp_summary.json` (legacy `08_Strategie_Konzept/`, sonst erster Treffer bis 3 Ebenen tief, ohne `!old`; `model_file` relativ zur JSON) → KPI-Ansicht; sonst `## 📊` als Markdown; sonst nichts.
5. "other to-dos" (ohne Stern), 6. "notes and decisions" (`## 📝`), 7. "archive" (zugeklappt, pro Projekt gemerkt): Aktivität, geänderte Dateien, Wo liegt was, Updates.
- Handover-Log und die ✅-Checkliste werden auf der Seite nicht angezeigt (Dateien bleiben unverändert). Keine Emojis in der UI.

### 2b. Datenvertrag A – `_roadmap.json` im Projektordner (`99 - System/_roadmap.json`, Fallback oberste Ebene; schreibt Chat-Claude, Dashboard setzt nur den Status einzelner Schritte)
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
- Obsidian-Link: `obsidian://open?vault=1%20-%20Home&file=<Projektordner>/<doc>`; eine Überschrift wird als `%23<Überschrift>` an den file-Parameter gehängt (`obsidianDocUrl` in `useProjectOverview.ts`).
- Phasenzustand wird nie gespeichert, sondern vom Backend aus den Schritten abgeleitet: `done` (hat Schritte, alle `done`/`skipped`), `current` (erste nicht fertige Phase), `future`. Jede Phase bekommt `done` / `total` / `state`, die Roadmap `current_phase` und `progress` ({phases_done, phases, steps_done, steps}). Unbekannter Schritt-Status zählt als `open`.
- Anzeige: Phasenlinie (Klick auf einen Punkt filtert die Matrix auf diese Spalte), Matrix Workstreams × Phasen (grün = alles erledigt, blau = teilweise/in Arbeit, grau = nicht begonnen, Strich = keine Schritte), Alternative als gestrichelte Zeile, Detailbereich (Standard: aktuelle Phase, alle Workstreams) mit einer Karte pro Schritt; Chip "to-do" nur, wenn `todo_id` in todos.json existiert (öffnet den To-do-Dialog). Unter 640 px: Phasenlinie senkrecht, Matrix als Liste pro Workstream.
- Backend: `read_overview()` liefert `roadmap` (geprüftes JSON oder `null`) und `roadmap_error` (Text bei ungültigem JSON); wirft nie. Einträge ohne `id` (Phasen/Workstreams) oder ohne `title` (Schritte) werden ignoriert. Ungültiges JSON → kurze Fehlerzeile im Roadmap-Panel und Fallback auf die `## 🗺`-Liste.
- Tests: `tests/test_project_overview.py` (Parsing + abgeleitete Phasenzustände) mit `tests/fixtures/project_side_files/_roadmap.json`.
- **Schreiben durch das Dashboard (nur Schritt-Status):** `PATCH /api/projects/{id}/roadmap/steps/{step_id}` mit `{status, status_note?}` (`status` nur `open | in_progress | done | blocked | skipped`, sonst 400; unbekannter Schritt/Projekt 404; ungültiges JSON 400). Gilt für `steps` und `alternative.steps`. Das Dashboard ändert nur `status` / `status_note` dieses einen Schritts und das oberste `updated`; alles andere bleibt Chat-Claudes. Ablauf: Datei frisch lesen → Kopie nach `99 - System/!old/_roadmap_<YYYY-MM-DD_HHMM>.json` (gleiche Minute → `-2`, …) → atomar schreiben (temp + replace); Schlüsselreihenfolge, unbekannte Felder, Einrückung und Zeilenende bleiben. `status_note: ""` setzt ein vorhandenes Feld auf `null`. Code: `set_roadmap_step()` in `modules/projects/overview.py`, Tests `tests/test_roadmap_step.py`.
- To-do-Sync (nur Roadmap → To-do): hat der Schritt eine `todo_id`, die in `todos.json` existiert, setzt "done" den To-do auf `done`; zurück von `done` auf open/in progress/blocked setzt ihn auf `open` (über `modules/todos/store.py`). Ein Fehler dabei wird geloggt, der Schritt bleibt gespeichert.
- UI (`roadmap-swimlane.tsx`, `StepToggle`): Klick aufs Schritt-Icon = done ↔ open; Rechtsklick oder "…" = Menü open / in progress / done / blocked / skipped. Optimistisch, bei Fehler zurück + Toast; danach werden Overview, Projektkarten und To-dos neu geladen. Beim Abhaken ohne `status_note`, die mit "Done" beginnt, setzt das UI `Done DD.MM.YYYY`; wird der Schritt wieder geöffnet und die Notiz ist genau so eine automatische, wird sie geleert.

### 2c. Datenvertrag B – `bp_summary.json` (schreibt das Exportskript des Business-Modells, Dashboard liest nur)
- Fundort: legacy `08_Strategie_Konzept/bp_summary.json`, sonst erster Treffer bis 3 Ebenen tief (bei K&E: `6 - Strategie und Business Plan/1 - Business Plan/`). Relative Pfade in der Datei (`model_file`, `audit_doc`, `source` der Annahmen) gelten relativ zur JSON-Datei.
- **Version 1** (ohne `version` oder `version: 1`): `kpis[] {id, label, unit, values{worst, base, best}}` + `criteria[] {label, kpi, op, threshold}` → altes Panel (`business-plan-panel.tsx`).
- **Version 2** (`version: 2`) → neues Panel `frontend/src/components/projects/business-plan/` (ein Baustein pro Datei). Alle Felder außer `kpis` optional; fehlt ein Feld, blendet sich sein Block aus. Unbekannte Keys bleiben erhalten (`parse_bp_summary` reicht alles durch).
  - `version, updated, status (draft|reviewed), model_version, model_file, audit_doc, currency`
  - `setup {active_setup, label, cars, financing, drivers, launch_month_base}` – `active_setup` ist der Set-up, für den alle Detailblöcke exportiert sind.
  - `verdict {headline, one_liner, recommendation}`; `kpis[]` (Werte dürfen Text sein, z. B. `"none in 24 m"`); `criteria[]`
  - `takeaways[] {title, text}`, `why_it_fails[]`, `what_would_need_to_happen[] {item, effect}`, `key_drivers[]` (Annahme-Keys), `open_questions[]`
  - `assumptions[] {key, section, label, unit, worst, base, best, comment, source}` – `source` = https-URL oder Pfad relativ zur JSON (öffnet in Obsidian)
  - `unit_economics {per_car_month[] {key, label, unit, values}, waterfall_per_online_hour {worst|base|best: [{label, value, total?}]}}` (€ pro Online-Stunde, negativ = Kosten)
  - `sensitivity {title, wages[], rows[{fare_h, contrib[]}], plan_fare_h_base}`
  - `monthly {worst|base|best: {month[], revenue[], ebitda[], net_income[], closing_cash[], cum_cash_flow[]}}` (24 Monate)
  - `levers[] {label, changes, contrib_per_car, company_result_month, peak_need}` (erste Zeile = Base)
  - `setups[] {id, label, cars, results {worst|base|best: {contrib, op, cash_upfront, peak_need, payback, ni24, hours_w, netrev_h, fte}}}`
  - `peak_funding {definition, not_to_confuse, bridge {worst|base|best: {launch_month, lowest_cash_month, steps[{label, value, total?}]}}}` – `total` = Niveau, sonst Veränderung
  - `model_flow[] {step, text}` (6 Schritte Inputs → Outputs)
- Panel (v2), oben zwei Wahlschalter: Szenario (Worst/Base/Best, Standard Base) und Set-up (Standard `setup.active_setup`). Set-up-Vergleich, KPI-Kacheln und Kriterien folgen beiden Schaltern: für den exportierten Set-up die genauen `kpis[]`-Werte, sonst `setups[id].results[scenario]` (Fahrerkosten/h und Break-even-Fahrpreis gibt es dort nicht → "–" mit Hinweis). Detailblöcke (Wasserfall, Monatsverlauf, Hebel, Sensitivität, Unit Economics, Peak-Funding-Brücke) zeigen bei anderem Set-up den grauen Hinweis "Detail shown for set-up N …".
- Reihenfolge: Verdict · Set-ups compared · KPI-Kacheln (Peak-Kachel klappt "Peak funding explained" auf) · Kriterien · Why it fails (Wasserfall + Bullets) · Takeaways · Monthly cash (Umschalter Monatsend-Cash / kumulierter Cashflow) · Annahmen (Key drivers, Expander alle) · Hebel · Sensitivität · Was passieren müsste + offene Fragen · Unit Economics (zugeklappt) · How the model works · All model sheets. Zuklapp-Zustand des Panels pro Projekt in localStorage.
- **Das Dashboard rechnet keine Geschäftszahlen.** Es formatiert nur (deutsches Format, € ganze Euro, €/h zwei Stellen, k€ eine Stelle). Kumuliertes Nettoergebnis steht nicht in der Datei und wird nicht berechnet (der Umschalter zeigt `cum_cash_flow`). Wasserfälle nutzen den laufenden Stand nur zur Platzierung der Balken (recharts-Range-Balken, funktioniert auch über die Nulllinie); die Beschriftung zeigt immer den Wert aus der JSON.
- Backend: `bp_summary`, `bp_summary_error`, `bp_model_path`, `bp_model_exists`, `bp_vault_dir` (Vault-Ordner der JSON, Basis für Obsidian-Links), `bp_tables_available`. Tests: `tests/test_project_overview.py` mit Fixtures in `tests/fixtures/project_side_files/` (`bp_summary_v2.json`, `bp_model_tables.json`; nie in den Vault schreiben).

### 2d. Datenvertrag C – `bp_model_tables.json` (neben `bp_summary.json`, Dashboard liest nur)
- `{version, model_file, generated, note, sheets[]}`; Sheet: `{name, section (cover|outputs|inputs|calculations), title, subtitle, units_note, columns[{col, header}], rows[]}`, Reihenfolge Cover, Outputs, Scenarios, Inputs, Setups, Unit_Economics, Setup_Funding, Monthly, Annual.
- Zeile: `{row, type (section|header|note|data), cells {<col>: {v, d, bold?, kind?, key?, top_border?, link?}}, how?}`. Spalte D = Bezeichnung, E = Einheit, Rest = Werte (Bedeutung aus `columns[].header`).
  - `d` = von Excel formatierter Text (z. B. `(5,556)`, `15.0%`) – **immer `d` anzeigen, nie umformatieren**.
  - `kind`: input = blau, link = grün, calc = normal; `key` = gelber Hintergrund; `top_border` = Summenlinie; `link` = URL, `1 - Assumptions/xx.md` (Obsidian, relativ zur JSON) oder `#Sheet!A1` (springt zur Tabelle).
  - `how` = Formel in Klartext; `[Sheet: Bezeichnung]` bzw. `[Bezeichnung]` (gleiches Sheet) werden zu Links, die zur Zeile springen und sie kurz hervorheben (Abgleich über Sheet-Name + Bezeichnung in Spalte D).
- API: `GET /api/projects/{id}/bp-tables` (≈ 240 KB) – wird erst beim ersten Öffnen von "All model sheets" geladen (`useBpTables`), nicht Teil der Overview-Antwort. 404 ohne Datei, 422 bei ungültigem Inhalt.
- Anzeige: Gruppen Outputs (#1F3864) / Inputs (#808080) / Calculations (#8EA9DB) wie die Excel-Reiter, Cover als Intro, jedes Sheet einzeln aufklappbar, Suche über alle Bezeichnungen, "Expand all" / "Collapse all", Monthly mit fixierten Bezeichnungs-/Einheitsspalten und horizontalem Scrollen.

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

## Knowledge base (`3 - Knowledge`) — Datenvertrag D

### 1. Wo und wofür
- `<Projektordner>/3 - Knowledge/` sammelt das Wissen eines Projekts (heute `2 - Equity Research` und `7 - Learning`). Nur Projekte mit diesem Ordner bekommen auf `/projects/<Nr>` die Knowledge-Sektion (direkt nach der Fokus-Zeile, vor der Roadmap).
- **Chat-Claude schreibt, das Dashboard liest nur.** Keine Edit-Knöpfe, keine Schreib-API.
- Code: `modules/knowledge/store.py` (Parser, Cache nach mtime), API in `backend/api/projects.py`, Frontend `frontend/src/components/knowledge/`, Hook `useProjectKnowledge` (Query-Key `["knowledge", id]`), Pop-out `frontend/src/pages/workspaces/knowledge-map.tsx`. Tests: `python -m pytest tests/test_knowledge.py` (Fixtures `tests/fixtures/knowledge/`, nie der echte Vault).

### 2. Format
```
3 - Knowledge/
  _where_we_stand.md          # "# Where we stand" (Absätze, [[Links]]) + "# What to do next"
  _changelog.md               # "- YYYY-MM-DD: Text", neueste oben
  Topics/<Titel>.md           # ein Thema / Unterthema
  Hypotheses/<ID> <Titel>.md  # nur Equity Research (vorerst)
  Visuals/*.png               # Key Charts
```
- Topic-Frontmatter: `type: topic`, `area` (`equity-research` | `learning`), `title` (= Dateiname, vault-weit eindeutig), `parent` (optional `[[Hub]]`; fehlt = Hub), `takeaway`, `pinned`, `status` (`active` | `archived`), `updated`, `related[]`, `tickers[]`, `key_visual` (relativ zu `3 - Knowledge/`), `sources[] {path (relativ zu 1 - Home), label}`. Body: `## Key points`, optional `## Details`, `## Open questions`, `## My view`.
- Hypothesis-Frontmatter: `type: hypothesis`, `id` (z. B. `ER-H1`), `title`, `status` (`proposed` | `open` | `supported` | `weakened` | `rejected`), `origin` (`claude-proposed` | `david`), `updated`, `links[]`, `tickers[]`, `sources[]`. Body: `## Statement`, `## Evidence for`, `## Evidence against`, `## What would confirm or refute it`, `## My view`.
- "What to do next"-Zeile: `- [<Tag>] <Text> · [[<Topic>]]` (Topic-Teil optional). Tags: Research, Portfolio, Understand, Watch, Decide, Learn, Read, Listen. **Keine To-dos** — echte To-dos bleiben in `todos.json`.
- `My view`, die mit `_Not written yet` beginnt, gilt als leer.
- `[[Links]]` lösen per Titel/Dateiname über alle `3 - Knowledge`-Ordner auf (Learning ↔ Equity Research = Cross-Link, Klick wechselt das Projekt). Nicht auflösbare Links und kaputte Notizen erscheinen als Warnzeile, nie als Fehler.
- `status: archived` (z. B. "Old hypotheses from May 2026") = Lesestoff: kleiner grauer Knoten, eingeklappt unter "archive", nie "new", nie Standardauswahl. Nie als Hypothese behandeln.
- "new" = `updated` gleich dem neuesten Changelog-Datum. Ticker werden gegen `Watchlist.md` (`parse_watchlist_md`) geprüft; es gibt keine zweite Watchlist. Learning zeigt statt Watchlist-Links "reading now" aus `1 - Reading/Reading_List.md` (`## Reading now`, offene `- [ ] **Titel** — Autor`).
- Der alte `Hypothesis_Tracker.md` (Portfolio Management, Agent, H1–H5) ist ein anderes System: nicht lesen, nicht mergen, nicht ändern.

### 3. API und Anzeige
- `GET /api/projects/{id}/knowledge` → `{exists, area, last_update, changed_titles, where_we_stand, topics, hypotheses, graph {nodes, edges}, latest, archive, default_topic, watchlist_links | reading_now, warnings}`; `{exists: false}` ohne Ordner.
- `GET /api/projects/{id}/knowledge/visual?path=Visuals/x.png` → Bild (nur innerhalb `3 - Knowledge/`, kein `..`, keine absoluten Pfade, nur Bildendungen, sonst 400).
- Quellen öffnen über `POST /api/system/open` mit dem vault-relativen Pfad.
- Ausgewähltes Thema steht in der URL (`?topic=<Titel>`); Standard: erster gepinnter Hub, sonst das neueste Thema.
- Karte: React Flow (`@xyflow/react` 12) für Darstellung/Zoom/Pan + `d3-force`, einmal pro Datenstand bis zur Ruhe gerechnet (keine Bewegung beim Lesen). Auf der Seite nur Watchlist-Ticker als Pillen; im Pop-out alle (Filter).
- Pop-out: `/workspace/knowledge/<Nr>?topic=` (ohne AppShell), "Open map in new window" öffnet ihn mit 3440×1440 bzw. fokussiert ihn. Karte ~75 %, Detail rechts ~25 %, Suche (Enter wählt und zentriert), Filter, Fit to screen.

### 4. Pflege ("update knowledge" — Knowledge-Push durch Chat-Claude)
- Aktualisiert wird nur in bewussten Knowledge-Pushes: nach einer Research- oder Lese-Session sagt David "update knowledge" (oder Claude schlägt es vor). Dann: (1) neue Quelldatei in den Projektordner speichern, (2) Topic- und Hypothesis-Notizen anlegen/aktualisieren, (3) `_where_we_stand.md` neu schreiben, (4) eine Zeile oben in `_changelog.md` ergänzen. Zwischen Pushes ändert sich nichts.
- Vor jeder Änderung die aktuelle Fassung in einen `!old`-Unterordner desselben Ordners kopieren (Davids Vault-Regel). Nur Python-I/O (Vault I/O rules).
- Knopf "Update knowledge" (Knowledge-Kopf auf `/projects/<Nr>`, nur bei neuen Quellen): `GET /api/projects/{id}/knowledge/pending` listet Dateien im Projektordner (ohne `3 - Knowledge`, `!old`, `99 - System`, `_to_delete`, `_*.md`; Endungen md/pdf/txt/docx/html/csv/xlsx/pptx), deren mtime nach dem letzten Push liegt (neuestes Datum in `_changelog.md`; wurde der Changelog an diesem Tag geschrieben, zählt seine mtime, sonst das Tagesende) → Zeile "N new sources since DD.MM." (Klick = Liste, Datei öffnet im OS). `POST /api/projects/{id}/knowledge/update` startet einen Background-Run (`modules/knowledge/update.py`, `run_update`: `claude -p` im Projektordner mit Read/Glob/Grep + `python` via Bash, fester Prompt nach diesem Abschnitt, Liste der neuen Dateien) → sichtbar unter Background runs, Toast am Ende, Knowledge wird neu geladen. Ein Run pro Projekt (Lock `99 - System/.knowledge_update.lock`, verfällt nach 3 h oder wenn der Prozess weg ist; sonst 409). `?dry_run=1` liefert nur Prompt + Dateien. Ohne `claude`-CLI oder wenn der Start scheitert: To-do "Update knowledge: N new sources" (Projekt = Ordner, Notizen = Dateiliste) + Toast "Queued as a to-do – say 'update knowledge' in chat". Tests: `python -m pytest tests/test_knowledge_update.py`.
- "My view" enthält nur, was David selbst gesagt hat. Von Claude vorgeschlagene Hypothesen tragen `origin: claude-proposed` und `status: proposed`, bis David sie bestätigt.
- Keine Duplikate: Quellen werden verlinkt, nicht in Notizen kopiert; To-dos bleiben in `todos.json`; Ticker kommen aus den Notizen und werden gegen `Watchlist.md` geprüft.

### 5. v2 deep notes (`format: deep`)
- Zusätzliche Ordner: `3 - Knowledge/Data/<name>.chart.json` und `Data/<name>.scenario.json`. Excel-Modelle liegen außerhalb unter `<Projekt>/4 - Models/<name>.xlsx` (vault-relativ referenziert). Das Dashboard öffnet/parst kein xlsx; es zeigt nur eine Dateikarte, Klick öffnet die Datei im OS (`POST /api/system/open`, keine Endungs-Whitelist).
- **Claude schreibt die JSON-Dateien aus dem Excel-Modell jedes Mal neu, wenn es das Modell neu rechnet; das Dashboard rechnet nie.**
- Frontmatter (Topic und Hypothese) zusätzlich zu v1: `format: deep` (fehlt = v1, unverändertes Layout), `read_minutes`, `models[]` (Form wie `sources`), `reading[]` (max. 3: `path` oder `url`, `label`, `minutes`, `why`). `sources[]` darf `url`-Einträge haben (`kind: web`). Hypothesen zusätzlich: `probability` (Text, z. B. `"~60%"`), `kill_criteria[]`; Status- und "proposed by Claude"-Badges bleiben.
- Abschnitte: jede `## `-Überschrift wird ein Abschnitt, in Dateireihenfolge (`sections: [{title, slug, md}]`; Fences und Tabellen unverändert). Keine feste Liste. Sonderbehandlung nur für: `Short version` (immer offen, getönter Kasten), `Why it could be right` + `Why it could be wrong` direkt hintereinander (nebeneinander grün/rot, bei schmalem Panel gestapelt), `What it comes down to` (eine Liste, deren Punkte alle mit fettem Datum beginnen — Monat, Jahr oder Quartal, z. B. `**Jan 2027**` — wird Zeitleiste; der Rest normales Markdown), `My view` (immer zuletzt, grauer Kasten). Danach "Read this" (`reading`) und "Files" (`models`, darunter `sources`). Alle anderen Abschnitte einklappbar (Zustand pro Titel in localStorage). Oben eine Sticky-Navigation mit einer Pille pro Abschnitt.
- Markdown: GFM (Tabellen, Listen, Links, Zitate), `[[Wikilinks]]` wählen das Thema, `https://`-Links öffnen im Browser, `![alt](Visuals/x.png)` über den Visual-Endpunkt. Tabellenzellen mit `✓` / `~ ` (Tilde + Leerzeichen) / `✗` am Anfang = grüne / gelbe / rote Pille; `▲` / `▼` / `●` = grüner / roter / grauer Text.
- Chart-Block ` ```chart ` mit dem Pfad in der ersten Zeile (`Data/x.chart.json`). Spec: `{title, subtitle, type: bar|line|stacked-bar|area, x[], series[{name, values[]}], unit, highlight_x[], y_min, source, note}`. `source` ist Pflicht (fehlt → "source missing" in Warnfarbe).
- Scenario-Block ` ```scenario ` mit `Data/x.scenario.json`. Spec: `{title, model (vault-relativer xlsx-Pfad), run_date, default, scenarios[{id, label, assumptions[[k, v]], chart (Data/…chart.json), outputs[[k, v]]}], grid {title, row_label, rows[], col_label, cols[], values[][], unit, better: higher|lower, highlight [row, col]}}`. Anzeige: Umschalter pro Szenario (Annahmen, Chart, Outputs wechseln mit), darunter das Grid als Heat-Tabelle (rot → grün nach `better`, Basiszelle umrandet), Meta-Zeile "model: <Datei> · run <Datum>" (Klick öffnet Excel).
- Fehlende oder ungültige Chart-/Scenario-Referenzen (auch `chart` innerhalb eines Szenarios) → `warnings[]` und eine kurze Warnzeile im Panel, nie ein Fehler.
- API: `GET /api/projects/{id}/knowledge/data?path=Data/x.chart.json` → geparstes JSON (nur innerhalb `3 - Knowledge/`, kein `..`, keine absoluten Pfade, nur `.json`; 400 / 404, 422 bei ungültigem JSON).
- Anzeige: Pop-out bei Deep-Notes Karte 54 % / Panel 46 % (v1 bleibt 75/25; beide Breiten getrennt gemerkt), Knopf "Reading mode" = Panel 80 % mit zentrierter Lesespalte (~110 Zeichen), Esc oder Knopf zurück, gemerkt in localStorage. Deep-Notes haben auf der Karte einen Punkt nach dem Titel; Hover über ein Thema zeigt `takeaway`. Projektseite: derselbe `DeepTopicBody` in voller Breite. Code: `frontend/src/components/knowledge/deep/` (`KnowledgeMarkdown` mit react-markdown + remark-gfm; `ChatMarkdown` bleibt unverändert).
- Tests: `tests/test_knowledge.py` mit Fixtures in `tests/fixtures/knowledge_deep/` (werden über `tests/fixtures/knowledge/` gelegt; nie der echte Vault).

## Lebensplan v2 (`/workspace/lebensplan`)

- Spec: `AUFTRAG_Lebensplan_v2.md` + the interactive M-pages in `1 - Projects/4 - Career/1 - Career Plan/2 - Life Plan/` (`LIFEPLAN_PAGES_DIR`). Their JS is ported 1:1 to `modules/lifeplan/`: `tax.py` (DE/UK/CH/AE net), `career.py` (M6 ladders + moves, M4 paths), `nearterm.py` (M3 cash plan, M2 cars), `dream.py` (M1 `calc`), `founder.py` (M5), `timeline.py` (M6 `sim` + optional Excel purchases), `levers.py`, `today.py` (live M0 from the ledger), `v2.py` (one call for all sections). Pure compute, no I/O except `today.py` / `v2_store.py`.
- Storage: Excel stays the source for cells it has (house/car prices, monthly lines, buffer, withdrawal rate/tax, reserve months — the Dream tab edits the v1 draft). Everything else in `LIFEPLAN_DIR\lifeplan_v2.json` (`{version, updated, inputs, decisions[]}`; `.bak` + atomic write, unknown keys kept). Scenarios store `overrides` (Excel) + `v2_overrides` (vs. stored v2 inputs). Decisions are not part of scenarios.
- API: `GET /api/lifeplan/v2`, `POST /v2/compute {inputs, v2, levers}` (returns v1 result + v2), `PUT /v2/inputs`, `PUT /v2/decisions`, `GET /v2/pages/{name}` (serves M-pages). "Als Basis übernehmen" saves v2 and writes the Excel only if Excel inputs changed.
- Golden values (tests/test_lifeplan_v2.py) come from the M-pages at their defaults; if a page changes, port the change and update the test. Dev backend writes v2/scenarios to scratch files (`.claude/launch.json`).

## Project groups (`/projects`)
- Jede `_overview.md` hat im Frontmatter `group`: `Career`, `Capital · Investments`, `Capital · Business` oder `Life`. Reihenfolge und Namen: `PROJECT_GROUPS` in `core/config.py` (ohne/unbekannte Gruppe → Block "Other" am Ende). Vergleich tolerant (Groß/Klein, Trennzeichen).
- Backend: `parse_overview` liefert `group`; Karten (`GET /api/projects`) tragen `group` + `group_index`; `group_blocks()` / `projects_in_group()` in `modules/projects/overview.py`.
- Frontmatter mit ungültigem YAML (z. B. unquotiertes `: ` in `next_action`) wird zeilenweise als `key: value` gelesen (`load_frontmatter`), damit `status`/`group`/`order` nicht verloren gehen.
- `/projects`: ein Block pro Gruppe, darin Active/Waiting/Paused nach `order` ohne Statusüberschrift (Status = Pill), Done zugeklappt unten im Block. Drag & Drop nur innerhalb eines Blocks; die vier Filterkacheln gelten über alle Gruppen.

## Ideas hub (`/ideas`)
- Jede Idee = Ordner `1 - Projects/8 - Ideas/<Nr> - <Name>/` mit `MASTER.md` (übersprungen: `!old`, `99 - System`, `Others`). Template: Frontmatter `idea, status, group, one_liner, added, updated, next_step`, dann `# Name`, `## Short version`, beliebige `## <Datum> - <Thema>`-Abschnitte (Tabellen, ` ```chart ` → `Data/<x>.chart.json` im Ideenordner), `## Open questions`, `## Decision`.
- Status (Anzeigereihenfolge): `validating, inbox, paused, go, closed` (Labels Validating, Inbox, Paused, Go, Closed). Alte Werte werden gelesen als Alias (`exploring` → validating, `parked` → paused, `killed` → closed); geschrieben wird immer der neue Wert. Freitext (`status_from_text`): pause/park → paused, close/kill/drop → closed, validat/explor → validating. Einmal-Migration: `python scripts/migrate_idea_statuses.py` (Dry Run, `--apply` schreibt; vorher Kopie in `!old/`) — am 2026-12-11 gelaufen.
- Gruppen: `IDEA_GROUPS` in `core/config.py` (`Content & Media`, `Services`, `Products & Brands`, `Real Assets & Operations`), ohne/unbekannte `group` → `Other` (letzter Block). Vergleich tolerant wie bei Projekten. API liefert `group` + `group_index`.
- Alte MASTERs ohne Frontmatter: Status aus `**Status:**`, Kurzfassung aus `## TL;DR`, Daten aus `**Added:**` / `**Last reviewed:**`, nächster Schritt aus `## Next step`.
- Code `modules/projects/ideas_hub.py`, API in `backend/api/ideas.py`:
  - `GET /api/ideas/hub`, `GET /api/ideas/hub/{folder}` (voller MASTER + Dateien), `/data?path=` (JSON im Ideenordner), `/visual?path=` (Bilder).
  - `POST /api/ideas/hub {name, one_liner?, next_step?, group?}` legt `<nächste Nr> - <Name>/MASTER.md` mit Status `inbox` an (atomar).
  - `PATCH /api/ideas/hub/{folder}/status {status, reason?}`: frisch lesen → Kopie nach `<Idee>/!old/MASTER_<YYYYMMDD-HHMM>.md` → nur `status` + `updated` im Frontmatter ändern (Rest, Reihenfolge, Body bleiben; ohne Frontmatter wird eins aus den geparsten Feldern angelegt) → atomar. `paused` / `go` / `closed` brauchen `reason` (sonst 400) → Zeile `- YYYY-MM-DD - <Label>: <reason>` am Ende von `## Decision` (Abschnitt fehlt → wird am Ende angelegt). Unbekannter Status → 400.
  - `POST /api/ideas/hub/{folder}/promote` (nur Status `go`): SOP `99 - System/SOPs/Cross_Project_Protocol.md` Schritte 1–2 — `1 - Projects/<nächste Nr> - <Name>/99 - System/` mit den sechs Dateien aus `99 - System/Templates/Project/` (ohne `.template`; gefüllt: Name, Ordner, Datum, Beschreibung = one_liner, `group: Capital · Business`, status active; GOAL/STYLE/SUBFOLDERS bleiben als `{{…}}` für David). Danach `- YYYY-MM-DD - Project: [[1 - Projects/<Nr> - <Name>/99 - System/_overview|<Nr> - <Name>]]` unter `## Decision`. Nie überschreiben (409, auch wenn die Idee schon ein Projekt verlinkt). SOP-Schritte 3–6 bleiben manuell (Checkliste im Dialog).
  - `GET /api/ideas/overview` → `{updated, next_action, status_md}` aus `8 - Ideas/99 - System/_overview.md` (Fallback oberste Ebene; `status_md` = Abschnitt mit "Status" im Titel). Wirft nie.
- Optional `waiting_for` im Frontmatter (worauf eine pausierte Idee wartet) → API-Feld `waiting_for`, Zeile "after: …".
- Look (v3, 11.12.2026): Status überall als `StatusChip` / `StatusChipPicker` (`components/ui/status-chip.tsx`: Icon + Label in Satzschreibung, ohne Rahmen/Füllung; gilt auch für Projektkarten und Projektkopf). /ideas: Titel + Zusammenfassung, Pipeline-Leiste (Inbox → Validating → Paused → Go → Closed, Klick = Filter), Plan-Zeile (`next_action`, aufklappbar), "In focus" (nur dort erscheinen Validating-Ideen), Gruppenblöcke mit einzeiligen Zeilen. Aufgeklappt: Unterstrich-Tabs, `YYYY-MM-DD - ` aus Abschnittstiteln als Datum rechts, Status-Verlauf aus `## Decision` am Ende. Projektseite: ein flaches Panel "Ideas · n" (Leiste + Gruppen, kein In focus, kein Plan).
- UI: Komponente `frontend/src/components/ideas/ideas-hub.tsx` (`IdeasHub`), Seite `/ideas` (`pages/ideas.tsx`, Sidebar "ideas" unter planning), Hook `useIdeasHub.ts`. Auf der Ideas-Projektseite (`/projects/8`, erkannt über `is_ideas: true` in `read_overview`, wenn der Projektordner `IDEAS_PATH` ist; nie die Nummer fest verdrahten) als Panel "ideas" direkt unter "next action" mit `<IdeasHub compact />`: ohne Seitentitel und Pipeline note, Link "open ideas hub", Filter in `?ideasFilter=`. Aufbau: Kopf (Anzahl, expand/collapse all, "+ new idea" mit Gruppenwahl, Standard Other) → Kacheln Validating / Inbox / Paused / Closed (Filter über alle Blöcke, einer gleichzeitig, `?filter=`, "clear filter"; Closed nur sichtbar, wenn die Kachel aktiv ist, sonst zugeklappt "N closed" am Blockende) → "Now working on" (eine Karte pro `validating`, neueste zuerst; Klick klappt die Zeile auf und scrollt hin) → "Pipeline note" (zuklappbar, offen) → Gruppenblöcke `GRUPPE · n`, darin Validating, Inbox, Paused, Go, dann `updated` absteigend.
- Zeile: Status-Pill als Dropdown (Muster wie Projektkarte); Paused/Go/Closed öffnen einen Dialog mit Pflicht-Begründung; bei Go zusätzlich "Create project" (Bestätigung, danach Checkliste + Link). Go-Ideen ohne Projekt zeigen "create project…". Optimistisch mit Rollback; invalidiert `ideas-hub` + `ideas-overview`. Aufgeklappt: MASTER.md mit dem Deep-Note-Renderer (`MdSourceProvider` in `components/knowledge/deep/md-source.tsx`), Section-Nav, Dateien als File Cards; `project_link` → "Project: <Name>" auf `/projects/<id>`.
- Der alte 12-Stufen-Validator (`/api/ideas/{name}/…`, `idea_validator/runner.py`) bleibt im Backend, ist aber nicht mehr in der UI.
- Tests: `python -m pytest tests/test_ideas_hub.py` (nie der echte Vault).

## Focus (`focus.json`, Kopf von `/today`)
- `FOCUS_FILE` aus `core/config.py` = `OneDrive - Home - Projects - Career - Career Plan - Life Planocus.json` (Ordner = `LIFEPLAN_PAGES_DIR`). Format: `{ "updated": "YYYY-MM-DD", "focus": [ {id, title, statement, links: [{label, to}], links_auto_group?, link_label, link} ] }`. `to` = Dashboard-Route (beginnt mit `/`, Navigation in der App) oder Dateiname in `2 - Life Plan` (öffnet im OS). `links_auto_group` hängt pro Projekt mit diesem `group` einen Link an (Label = Projektname, `/projects/<Nr>`; ohne `8 - Ideas` und ohne schon verlinkte). Altes `link`/`link_label` = Fallback, wenn `links` fehlt. Max. 3 Einträge. David wählt die Aussagen selbst (Chat-Claude hat die Datei angelegt).
- Code: `modules/focus/store.py`, API `backend/api/focus.py`: `GET /api/focus` (fehlende Datei = leere Liste; liefert zusätzlich `open_path` pro Eintrag, `files` für die Link-Auswahl, `max_items`; abgeleitet, nie gespeichert), `PUT /api/focus {focus: [...]}` speichert die ganze Liste (frisch lesen → `focus.backup.json` → `updated` → atomar; unbekannte Keys bleiben; >3 Einträge, leere Aussage oder Pfad im `link` → 400). Tests: `python -m pytest tests/test_focus.py`.
- Anzeige (`frontend/src/components/today/focus-header.tsx`): ruhiger Kopf ganz oben auf `/today`, eine Spalte pro Eintrag (Label klein/grau/uppercase, Aussage groß, darunter eine ruhige Zeile kleiner Textlinks `Portfolio · Equity Research · Ideas · …` aus `resolved_links` der API: Routen navigieren in der App, Dateien öffnen über `POST /api/system/open`). Keine Karten/Rahmen/Icons; Stift beim Hover → Inline-Bearbeitung (Titel, Aussage, Link-Zeilen Label + Ziel mit Vorschlägen, "also link projects in" = `links_auto_group`). `PUT /api/focus`: fehlt `links`/`links_auto_group` im Request, bleibt der gespeicherte Wert; `null`/`""` entfernt ihn. Abgeleitete Felder (`open_path`, `resolved_links`, `groups`) werden nie gespeichert.

## Global rule from David
When a task genuinely needs original creative thinking (David's voice, his principles, his strategy), STOP and tell David to think in Miro or OneNote first, then come back. Do not produce the creative output for him.

## Tech stack
Python 3.12+, Streamlit, pandas, python-frontmatter, python-dotenv, watchdog. Claude Agent SDK to be added later.

## Run
`streamlit run dashboard/app.py`
