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
  /** Sort position inside its status section (frontmatter `order`, steps of 10). */
  order: number | null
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
  files_table: { headers: string[]; rows: FilesTableRow[]; extra: string }
  updates: string[]
  titles: Record<string, string>
  overview_path: string
  overview_vault_path: string | null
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

export interface BpSummary {
  version?: number
  updated?: string
  status?: "draft" | "reviewed" | string
  model_file?: string
  currency?: string
  kpis: { id: string; label: string; unit?: string; values: Partial<Record<Scenario, number>> }[]
  criteria: { label: string; kpi: string; op: ">=" | ">" | "<=" | "<" | "=="; threshold: number }[]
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
  return `obsidian://open?vault=David_Work_OS&file=${file}`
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
