import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, API_BASE, ApiError } from "@/lib/api"
import { toast } from "@/lib/toast-store"
import type { KnowledgeSource } from "@/lib/types"

/** Ideas hub: one folder per idea in `1 - Projects/8 - Ideas/` with a MASTER.md. */
export type IdeaStatus = "validating" | "inbox" | "paused" | "go" | "closed"
export const IDEA_STATUSES: IdeaStatus[] = ["validating", "inbox", "paused", "go", "closed"]
export const IDEA_STATUS_LABEL: Record<IdeaStatus, string> = {
  validating: "Validating",
  inbox: "Inbox",
  paused: "Paused",
  go: "Go",
  closed: "Closed",
}
/** Statuses that need a one-line reason (written under `## Decision`). */
export const REASON_REQUIRED: IdeaStatus[] = ["paused", "go", "closed"]
/** Group blocks on /ideas, in order (`IDEA_GROUPS` in core/config.py); "Other" last. */
export const IDEA_GROUPS = ["Content & Media", "Services", "Products & Brands", "Real Assets & Operations"] as const
export const IDEA_GROUP_OTHER = "Other"

export interface IdeasOverview {
  updated: string | null
  next_action: string | null
  status_md: string | null
}

export interface PromoteResult {
  id: string
  folder: string
  to: string
  path: string
  manual_steps: string[]
}

/** A file in the idea folder (same shape as the knowledge file cards, plus mtime). */
export interface IdeaFile extends KnowledgeSource {
  type: string
  size: number
  mtime: string
}

export interface IdeaSummary {
  folder: string
  name: string
  status: IdeaStatus
  /** The free text the status came from (old `**Status:**` line or frontmatter). */
  status_raw: string | null
  /** Canonical group from IDEA_GROUPS, or "Other". */
  group: string
  group_index: number
  one_liner: string | null
  added: string | null
  updated: string | null
  next_step: string | null
  /** Optional frontmatter: what a paused idea waits for. */
  waiting_for: string | null
  short_version: string | null
  sections: { title: string }[]
  /** `go` ideas whose `## Decision` links `[[1 - Projects/<Nr> - …]]`. */
  project_link: { id: string; name: string; to: string } | null
  has_master: boolean
  has_frontmatter: boolean
  master_path: string
  files: IdeaFile[]
}

export interface IdeaDetail extends Omit<IdeaSummary, "sections"> {
  content: string
  body: string
  sections: { title: string; md: string }[]
}

export function useIdeasHub() {
  return useQuery({
    queryKey: ["ideas-hub"],
    queryFn: () => api.get<IdeaSummary[]>("/api/ideas/hub"),
    refetchOnWindowFocus: true,
  })
}

export function useIdeaDetail(folder: string | null) {
  return useQuery({
    queryKey: ["ideas-hub", folder],
    queryFn: () => api.get<IdeaDetail>(`/api/ideas/hub/${encodeURIComponent(folder ?? "")}`),
    enabled: !!folder,
    refetchOnWindowFocus: true,
  })
}

/** API path of a JSON side file (``Data/x.chart.json``) inside an idea folder. */
export function ideaDataPath(folder: string, path: string): string {
  return `/api/ideas/hub/${encodeURIComponent(folder)}/data?path=${encodeURIComponent(path)}`
}

/** URL of an image inside an idea folder. */
export function ideaVisualUrl(folder: string, path: string): string {
  return `${API_BASE}/api/ideas/hub/${encodeURIComponent(folder)}/visual?path=${encodeURIComponent(path)}`
}

function detail(err: unknown): string | undefined {
  if (err instanceof ApiError) {
    try {
      return JSON.parse(err.message).detail ?? err.message
    } catch {
      return err.message
    }
  }
  return err instanceof Error ? err.message : undefined
}

/** "+ new idea": `<next Nr> - <Name>/MASTER.md` from the template, status inbox. */
export function useCreateHubIdea() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { name: string; one_liner?: string; next_step?: string; group?: string }) =>
      api.post<IdeaDetail>("/api/ideas/hub", body),
    onSuccess: (idea) => {
      qc.invalidateQueries({ queryKey: ["ideas-hub"] })
      toast.success("idea created", idea.folder)
    },
    onError: (err) => toast.error("could not create the idea", detail(err)),
  })
}

export function useIdeasOverview() {
  return useQuery({
    queryKey: ["ideas-overview"],
    queryFn: () => api.get<IdeasOverview>("/api/ideas/overview"),
    refetchOnWindowFocus: true,
  })
}

/**
 * Status dropdown: PATCH `status` (+ reason for Paused / Go / Closed).
 * Optimistic on the list, rolled back on error; refetches hub + overview.
 */
export function useSetIdeaStatus() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { folder: string; status: IdeaStatus; reason?: string }) =>
      api.patch<IdeaSummary>(`/api/ideas/hub/${encodeURIComponent(v.folder)}/status`, {
        status: v.status,
        reason: v.reason ?? null,
      }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ["ideas-hub"], exact: true })
      const prev = qc.getQueryData<IdeaSummary[]>(["ideas-hub"])
      if (prev) {
        qc.setQueryData<IdeaSummary[]>(
          ["ideas-hub"],
          prev.map((i) => (i.folder === v.folder ? { ...i, status: v.status } : i)),
        )
      }
      return { prev }
    },
    onError: (err, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(["ideas-hub"], ctx.prev)
      toast.error("could not change the status", detail(err))
    },
    onSuccess: (idea) => toast.success(`${idea.name} → ${IDEA_STATUS_LABEL[idea.status]}`),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["ideas-hub"] })
      qc.invalidateQueries({ queryKey: ["ideas-overview"] })
    },
  })
}

/** "Create project" for a Go idea (folder + 99 - System files from the templates). */
export function usePromoteIdea() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (folder: string) =>
      api.post<PromoteResult>(`/api/ideas/hub/${encodeURIComponent(folder)}/promote`, {}),
    onError: (err) => toast.error("could not create the project", detail(err)),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["ideas-hub"] })
      qc.invalidateQueries({ queryKey: ["ideas-overview"] })
      qc.invalidateQueries({ queryKey: ["project-overviews"] })
    },
  })
}
