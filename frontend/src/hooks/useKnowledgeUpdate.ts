import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { api, ApiError } from "@/lib/api"
import { toast } from "@/lib/toast-store"
import type { RunStatus } from "@/lib/types"

/** One source file newer than the last knowledge push. */
export interface PendingSource {
  path: string // vault-relative (for POST /api/system/open)
  rel: string // relative to the project folder
  name: string
  mtime: string
}

export interface KnowledgePending {
  exists: boolean
  last_update: string | null
  cutoff: string | null
  files: PendingSource[]
  total?: number
  running: { run_id?: string; pid?: number; started_at?: string } | null
}

type StartResult =
  | { mode: "run"; run_id: string; files: PendingSource[] }
  | { mode: "todo"; todo: { id: string; title: string }; files: PendingSource[] }

const key = (id: string) => ["knowledge-pending", id] as const

function errDetail(err: unknown): string | undefined {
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
 * New source files since the last knowledge push (`GET …/knowledge/pending`).
 * Polls every 5 s while an update run holds the project's lock; when the run
 * ends it toasts the outcome and reloads the knowledge base.
 */
export function useKnowledgePending(id: string) {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: key(id),
    queryFn: () => api.get<KnowledgePending>(`/api/projects/${encodeURIComponent(id)}/knowledge/pending`),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    refetchInterval: (q) => (q.state.data?.running ? 5000 : false),
  })

  const running = query.data?.running ?? null
  const lastRun = useRef<string | null>(null)
  useEffect(() => {
    if (running) {
      lastRun.current = running.run_id ?? lastRun.current ?? "?"
      return
    }
    const finished = lastRun.current
    if (!finished) return
    lastRun.current = null
    void qc.invalidateQueries({ queryKey: ["knowledge", id] })
    void qc.invalidateQueries({ queryKey: ["runs"] })
    if (finished === "?") return
    api
      .get<RunStatus>(`/api/runs/${finished}`)
      .then((s) => {
        if (s.status === "completed") toast.success("knowledge updated", "changed topics now show “updated today”")
        else if (s.status === "cancelled") toast.show("knowledge update cancelled")
        else toast.error("knowledge update failed", s.error ?? s.detail ?? undefined)
      })
      .catch(() => toast.show("knowledge update finished"))
  }, [running, id, qc])

  return query
}

/** Start a knowledge push (`POST …/knowledge/update`). */
export function useStartKnowledgeUpdate(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.post<StartResult>(`/api/projects/${encodeURIComponent(id)}/knowledge/update`),
    onSuccess: (res) => {
      if (res.mode === "todo") {
        toast.show("Queued as a to-do – say 'update knowledge' in chat", { detail: res.todo.title })
        void qc.invalidateQueries({ queryKey: ["todos"] })
      } else {
        toast.show("knowledge update started", { detail: "progress under Background runs" })
        void qc.invalidateQueries({ queryKey: ["runs"] })
      }
      void qc.invalidateQueries({ queryKey: key(id) })
    },
    onError: (err) => {
      toast.error("could not start the knowledge update", errDetail(err))
      void qc.invalidateQueries({ queryKey: key(id) })
    },
  })
}
