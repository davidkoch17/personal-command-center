import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, ApiError } from "@/lib/api"
import { toast } from "@/lib/toast-store"

/**
 * Project overviews — every project folder's `_overview.md`, parsed by the
 * backend (`modules/projects/overview.py`). The dashboard only reads them and
 * makes two surgical writes: tick a checkbox, append an update line.
 */

export type OverviewStatus = "active" | "waiting" | "paused" | "done"

export interface ActivityEntry {
  date_raw: string
  date: string | null
  text: string
}

export interface ProjectOverviewCard {
  id: string
  name: string
  folder: string
  status: OverviewStatus | null
  next_action: string | null
  updated: string | null
  review_by: string | null
  open_count: number
  waiting_count: number
  last_activity: ActivityEntry | null
  last_file_change: string | null
  last_touch: string | null
  stale: boolean
  review_due: boolean
  exists: boolean
  /** Not-done tasks in todos.json with this project / how many are in the working session. */
  todo_open: number
  todo_session: number
  todo_waiting: number
  /** Not-done tasks whose "from" date is still ahead (not counted above). */
  todo_later?: number
  /** Tracked hours (time_log.json) this week / this month. */
  time_week_h?: number
  time_month_h?: number
  /** Sort position inside its status section (frontmatter `order`, steps of 10). */
  order: number | null
  /** Block on /projects (frontmatter `group`; "Other" when missing/unknown). */
  group?: string
  /** Position of that block (`PROJECT_GROUPS` order; "Other" last). */
  group_index?: number
  /** Newest `_handover.md` entry (null when there is none). */
  handover_latest: { date: string | null; key: string; heading: string } | null
}

export interface OpenItem {
  index: number
  line: number
  text: string
  checked: boolean
  waiting: boolean
  group: string | null
  group_note: string
}

export interface FilesTableRow {
  cells: string[]
  path: string | null
  vault_path: string | null
  is_dir: boolean
}

export interface RecentFile {
  rel_path: string
  name: string
  modified: string
  size: number
  path: string
  vault_path: string | null
}

export interface ProjectOverview {
  id: string
  name: string
  folder: string
  exists: boolean
  project: string | null
  status: OverviewStatus | null
  updated: string | null
  next_action: string | null
  review_by: string | null
  intro: { quote: string[]; nav: string[] }
  status_section: { markdown: string; current: string | null; next_action: string | null }
  open: OpenItem[]
  activity: ActivityEntry[]
  notes_md: string
  /** `## 🗺` roadmap: nested checklist (phases > steps), optional */
  roadmap_md?: string
  /** `## 📊` business plan summary (markdown), optional */
  plan_md?: string
  /** Optional frontmatter: open decision, project cash. */
  decision?: string | null
  decision_due?: string | null
  cash_balance?: number | null
  cash_as_of?: string | null
  cash_source?: string | null
  /** `_roadmap.json` (data contract A), null if missing or invalid (`roadmap_error`). */
  roadmap?: Roadmap | null
  roadmap_error?: string | null
  /** `08_Strategie_Konzept/bp_summary.json` (data contract B). */
  bp_summary?: BpSummary | null
  bp_summary_error?: string | null
  bp_model_path?: string | null
  bp_model_exists?: boolean
  /** Vault-relative folder of bp_summary.json (base for its relative .md sources). */
  bp_vault_dir?: string | null
  /** bp_model_tables.json sits next to bp_summary.json (fetch lazily via useBpTables). */
  bp_tables_available?: boolean
  files_table: { headers: string[]; rows: FilesTableRow[]; extra: string }
  updates: string[]
  titles: Record<string, string>
  overview_path: string
  overview_vault_path: string | null
  /** True for the ideas folder (8 - Ideas): the project page also shows the ideas hub. */
  is_ideas?: boolean
  recent_files: RecentFile[]
}

export function useProjectOverviews() {
  return useQuery({
    queryKey: ["project-overviews"],
    queryFn: () => api.get<ProjectOverviewCard[]>("/api/projects"),
  })
}

export function useProjectOverview(id: string | undefined) {
  return useQuery({
    queryKey: ["project-overview", id],
    queryFn: () => api.get<ProjectOverview>(`/api/projects/${id}`),
    enabled: !!id,
  })
}

function useInvalidate(id: string | undefined) {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: ["project-overview", id] })
    qc.invalidateQueries({ queryKey: ["project-overviews"] })
  }
}

/** Flip one ✅ checkbox. Sends index + text so a concurrent edit can't tick the wrong line. */
export function useToggleOverviewItem(id: string | undefined) {
  const invalidate = useInvalidate(id)
  return useMutation({
    mutationFn: (item: Pick<OpenItem, "index" | "text">) =>
      api.post<{ ok: boolean; checked: boolean }>(`/api/projects/${id}/toggle`, item),
    onSettled: invalidate,
  })
}

/** Append `- DD.MM. HH:MM – text` to the 💬 Updates inbox. */
export function useAppendOverviewUpdate(id: string | undefined) {
  const invalidate = useInvalidate(id)
  return useMutation({
    mutationFn: (text: string) =>
      api.post<{ ok: boolean; line: string }>(`/api/projects/${id}/update`, { text }),
    onSuccess: invalidate,
  })
}

export const OVERVIEW_STATUSES: OverviewStatus[] = ["active", "waiting", "paused", "done"]

// --- `_roadmap.json` (data contract A) -----------------------------------------
export type RoadmapStepStatus = "done" | "in_progress" | "open" | "blocked" | "skipped"

export interface RoadmapStep {
  id?: string
  title: string
  phase?: string | null
  workstream?: string | null
  status?: RoadmapStepStatus
  due?: string | null
  todo_id?: string | null
  notes?: string | null
  /** One sentence each, shown as bullets in the detail card. */
  what?: string | null
  why?: string | null
  status_note?: string | null
  /** Vault doc relative to the project folder, optionally "#Heading". */
  doc?: string | null
}

export type PhaseState = "done" | "current" | "future"

export interface Roadmap {
  version?: number
  updated?: string
  /** `done` / `total` / `state` are derived by the backend from the steps (never stored). */
  phases: { id: string; title: string; timing?: string; gate?: string | null; done: number; total: number; state: PhaseState }[]
  workstreams: { id: string; title: string; doc?: string | null }[]
  steps: RoadmapStep[]
  alternative: { title: string; steps: RoadmapStep[] } | null
  current_phase: string | null
  progress: { phases_done: number; phases: number; steps_done: number; steps: number }
}

// --- `bp_summary.json` (data contract B) ---------------------------------------
export type Scenario = "worst" | "base" | "best"

export type ScenarioValues<T = number | string> = Partial<Record<Scenario, T>>

/** One step of a waterfall: `total` steps are levels, the others are changes. */
export interface BpWaterfallStep {
  label: string
  value: number
  total?: boolean
}

export interface BpSetupResult {
  contrib?: number
  op?: number
  cash_upfront?: number
  peak_need?: number
  payback?: number | string
  ni24?: number
  hours_w?: number
  netrev_h?: number
  fte?: number
}

/**
 * Business plan summary (`bp_summary.json`). Version 1 = KPI tiles + criteria;
 * version 2 (data contract B v2) adds everything below `criteria`. Every field
 * except `kpis` is optional so a v1 file still renders. All numbers come from
 * the Excel model — the dashboard never computes business numbers.
 */
export interface BpSummary {
  version?: number
  updated?: string
  status?: "draft" | "reviewed" | string
  model_version?: string
  model_file?: string
  /** Path relative to the JSON file (opens in Obsidian). */
  audit_doc?: string
  currency?: string
  setup?: {
    active_setup?: number
    label?: string
    cars?: number
    financing?: string
    drivers?: string
    launch_month_base?: string
  }
  verdict?: { headline?: string; one_liner?: string; recommendation?: string }
  kpis: { id: string; label: string; unit?: string; values: ScenarioValues }[]
  criteria: { label: string; kpi: string; op: ">=" | ">" | "<=" | "<" | "=="; threshold: number }[]
  takeaways?: { title: string; text: string }[]
  why_it_fails?: string[]
  what_would_need_to_happen?: { item: string; effect: string }[]
  key_drivers?: string[]
  assumptions?: {
    key: string
    section: string
    label: string
    unit?: string
    worst?: number | string | null
    base?: number | string | null
    best?: number | string | null
    comment?: string | null
    /** https URL, or a path relative to the JSON file (opens in Obsidian). */
    source?: string | null
  }[]
  unit_economics?: {
    per_car_month?: { key: string; label: string; unit?: string; values: ScenarioValues }[]
    waterfall_per_online_hour?: Partial<Record<Scenario, BpWaterfallStep[]>>
  }
  sensitivity?: {
    title?: string
    wages: number[]
    rows: { fare_h: number; contrib: number[] }[]
    plan_fare_h_base?: number
  }
  monthly?: Partial<
    Record<
      Scenario,
      {
        month: string[]
        revenue?: number[]
        ebitda?: number[]
        net_income?: number[]
        closing_cash?: number[]
        cum_cash_flow?: number[]
      }
    >
  >
  levers?: {
    label: string
    changes?: Record<string, unknown>
    contrib_per_car?: number
    company_result_month?: number
    peak_need?: number
  }[]
  open_questions?: string[]
  setups?: { id: number; label: string; cars?: number; results: Partial<Record<Scenario, BpSetupResult>> }[]
  peak_funding?: {
    definition?: string
    not_to_confuse?: string
    bridge?: Partial<Record<Scenario, { launch_month?: string; lowest_cash_month?: string; steps: BpWaterfallStep[] }>>
  }
  model_flow?: { step: string; text: string }[]
  [extra: string]: unknown
}

/** One cell of a model table: `d` is Excel's own formatted text — always display it as is. */
export interface BpTableCell {
  v?: unknown
  d?: string | null
  bold?: boolean
  /** input = blue typed assumption, calc = formula, link = pulled from another sheet. */
  kind?: "input" | "calc" | "link" | "url" | string
  /** Yellow switch / threshold cell. */
  key?: boolean
  top_border?: boolean
  /** URL, `1 - Assumptions/xx.md` (relative to the JSON folder) or `#Sheet!A1`. */
  link?: string
}

export interface BpTableRow {
  row: number
  type: "section" | "header" | "note" | "data" | string
  cells: Record<string, BpTableCell>
  /** The row's formula in plain English; references written as `[Sheet: Label]` or `[Label]`. */
  how?: string
}

export interface BpTableSheet {
  name: string
  section: "cover" | "outputs" | "inputs" | "calculations" | string
  title?: string
  subtitle?: string
  units_note?: string
  columns: { col: string; header: string | null }[]
  rows: BpTableRow[]
}

/** Data contract C: `bp_model_tables.json`, every Excel sheet as a table. */
export interface BpModelTables {
  version?: number
  model_file?: string
  generated?: string
  note?: string
  sheets: BpTableSheet[]
}

/** Lazy: fetched only once `enabled` turns true (first open of "All model sheets"). */
export function useBpTables(projectId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["bp-tables", projectId],
    queryFn: () => api.get<BpModelTables>(`/api/projects/${projectId}/bp-tables`),
    enabled: !!projectId && enabled,
    staleTime: 5 * 60_000,
  })
}

export interface ProjectReorderItem {
  id: string
  order: number
  status?: OverviewStatus
}

function apiDetail(err: unknown): string | undefined {
  if (err instanceof ApiError) {
    try {
      return JSON.parse(err.message).detail ?? err.message
    } catch {
      return err.message
    }
  }
  return err instanceof Error ? err.message : undefined
}

/**
 * Optimistically patch the project cards, save, roll back with a toast on
 * failure. Used by drag and drop and the status pill.
 */
function useOptimisticProjects<V>(
  send: (vars: V) => Promise<unknown>,
  patch: (cards: ProjectOverviewCard[], vars: V) => ProjectOverviewCard[],
  failMsg: string,
) {
  const qc = useQueryClient()
  const mutation = useMutation({ mutationFn: send })
  return (vars: V) => {
    void qc.cancelQueries({ queryKey: ["project-overviews"] })
    const previous = qc.getQueryData<ProjectOverviewCard[]>(["project-overviews"])
    if (previous) qc.setQueryData(["project-overviews"], patch(previous, vars))
    mutation.mutate(vars, {
      onError: (err) => {
        if (previous) qc.setQueryData(["project-overviews"], previous)
        toast.error(failMsg, apiDetail(err))
      },
      onSettled: () => {
        qc.invalidateQueries({ queryKey: ["project-overviews"] })
        qc.invalidateQueries({ queryKey: ["project-overview"] })
      },
    })
  }
}

/** One drag and drop on /projects: new `order` (+ `status` when moved to another section). */
export function useReorderProjects() {
  return useOptimisticProjects(
    (items: ProjectReorderItem[]) => api.post("/api/projects/reorder", items),
    (cards, items) => {
      const byId = new Map(items.map((i) => [i.id, i]))
      return cards.map((c) => {
        const i = byId.get(c.id)
        return i ? { ...c, order: i.order, ...(i.status && { status: i.status }) } : c
      })
    },
    "could not save the new order — undone",
  )
}

export interface RoadmapStepPatch {
  stepId: string
  status: RoadmapStepStatus
  /** Omit to leave the note alone; "" clears it. */
  status_note?: string
}

function patchSteps(steps: RoadmapStep[], p: RoadmapStepPatch): RoadmapStep[] {
  return steps.map((s) =>
    s.id === p.stepId
      ? { ...s, status: p.status, ...(p.status_note !== undefined && { status_note: p.status_note || null }) }
      : s,
  )
}

/**
 * Set one `_roadmap.json` step's status on the project page. Optimistic (the
 * step icon flips at once), rolled back with a toast on error; afterwards the
 * overview (phase progress) and the to-dos (linked `todo_id`) are refetched.
 */
export function useSetRoadmapStep(projectId: string) {
  const qc = useQueryClient()
  const mutation = useMutation({
    mutationFn: ({ stepId, ...body }: RoadmapStepPatch) =>
      api.patch(`/api/projects/${projectId}/roadmap/steps/${encodeURIComponent(stepId)}`, body),
  })
  return (vars: RoadmapStepPatch) => {
    const key = { queryKey: ["project-overview"] }
    void qc.cancelQueries(key)
    const previous = qc.getQueriesData<ProjectOverview>(key)
    qc.setQueriesData<ProjectOverview>(key, (ov) =>
      ov?.roadmap && ov.id === projectId
        ? {
            ...ov,
            roadmap: {
              ...ov.roadmap,
              steps: patchSteps(ov.roadmap.steps, vars),
              alternative: ov.roadmap.alternative
                ? { ...ov.roadmap.alternative, steps: patchSteps(ov.roadmap.alternative.steps, vars) }
                : null,
            },
          }
        : ov,
    )
    mutation.mutate(vars, {
      onError: (err) => {
        for (const [k, data] of previous) qc.setQueryData(k, data)
        toast.error("could not save the roadmap step — undone", apiDetail(err))
      },
      onSettled: () => {
        qc.invalidateQueries({ queryKey: ["project-overview"] })
        qc.invalidateQueries({ queryKey: ["project-overviews"] })
        qc.invalidateQueries({ queryKey: ["todos"] })
      },
    })
  }
}

/** Change a project's status (status pill on the card or the project page). */
export function useSetProjectStatus() {
  return useOptimisticProjects(
    ({ id, status, order }: { id: string; status: OverviewStatus; order?: number }) =>
      api.patch(`/api/projects/${id}`, { status, ...(order !== undefined && { order }) }),
    (cards, v) => cards.map((c) => (c.id === v.id ? { ...c, status: v.status, ...(v.order !== undefined && { order: v.order }) } : c)),
    "could not change the status — undone",
  )
}

/**
 * `obsidian://` deep link for a vault-relative path. With `heading`, the file
 * parameter becomes `<path>%23<heading>` so Obsidian jumps to that heading.
 */
export function obsidianUrl(vaultPath: string, heading?: string | null): string {
  const file = encodeURIComponent(vaultPath) + (heading ? `%23${encodeURIComponent(heading)}` : "")
  return `obsidian://open?vault=${encodeURIComponent('1 - Home')}&file=${file}`
}

/** `obsidianUrl` for a doc relative to a project folder, e.g. `09_Roadmap/04_Vehicle.md#Choose a car`. */
export function obsidianDocUrl(projectVaultDir: string, doc: string): string {
  const i = doc.indexOf("#")
  const file = i === -1 ? doc : doc.slice(0, i)
  const heading = i === -1 ? null : doc.slice(i + 1).trim() || null
  return obsidianUrl(`${projectVaultDir.replace(/\/+$/, "")}/${file.replace(/^\/+/, "")}`, heading)
}

/** "2026-11-15" → "15.11." */
export function ddmm(iso: string | null | undefined): string {
  if (!iso) return "—"
  const [, m, d] = iso.slice(0, 10).split("-")
  return d && m ? `${d}.${m}.` : iso
}
