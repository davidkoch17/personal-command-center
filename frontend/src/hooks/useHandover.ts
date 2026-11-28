import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, ApiError } from "@/lib/api"
import { toast } from "@/lib/toast-store"

/**
 * Cross-project handover log — each project folder's `_handover.md`
 * (`modules/projects/handover.py`). Entries: `## YYYY-MM-DD – From → To (topic)`.
 */

export interface HandoverEntry {
  heading: string
  key: string // stable id: "date|heading"
  date: string | null
  from: string | null
  to: string | null
  topic: string | null
  body: string
  index: number
}

export interface HandoverInboxEntry extends HandoverEntry {
  project_id: string
  folder: string
  project_name: string
}

export interface ProjectHandover {
  intro: string
  entries: HandoverEntry[]
  exists: boolean
  path: string
  vault_path: string | null
}

export function useProjectHandover(id: string | undefined) {
  return useQuery({
    queryKey: ["project-handover", id],
    queryFn: () => api.get<ProjectHandover>(`/api/projects/${id}/handover`),
    enabled: !!id,
    refetchOnWindowFocus: true,
  })
}

/** Entries addressed `→ <to>` across all projects, last `days` days. */
export function useHandoverInbox(to = "Personal Admin", days = 14) {
  return useQuery({
    queryKey: ["handover-inbox", to, days],
    queryFn: () =>
      api.get<{ entries: HandoverInboxEntry[] }>(
        `/api/projects/handovers/inbox?to=${encodeURIComponent(to)}&days=${days}`,
      ),
    refetchOnWindowFocus: true,
  })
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

/** Add a note on top of this project's `_handover.md`. */
export function useAddHandover(id: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (note: { text: string; to?: string; topic?: string }) =>
      api.post<{ ok: boolean; heading: string }>(`/api/projects/${id}/handover`, note),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["project-handover", id] })
      qc.invalidateQueries({ queryKey: ["handover-inbox"] })
      qc.invalidateQueries({ queryKey: ["project-overviews"] })
    },
    onError: (err) => toast.error("could not add the note", detail(err)),
  })
}

// --- "new handover" badge: last seen newest entry per project (per browser) ---

const SEEN_PREFIX = "cc-handover-seen:"

export function getSeenHandover(projectId: string): string | null {
  try {
    return localStorage.getItem(SEEN_PREFIX + projectId)
  } catch {
    return null
  }
}

export function setSeenHandover(projectId: string, key: string): void {
  try {
    localStorage.setItem(SEEN_PREFIX + projectId, key)
  } catch {
    /* storage blocked — the badge just won't clear */
  }
}
