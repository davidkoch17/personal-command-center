import { useQuery } from "@tanstack/react-query"
import { useCallback } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { api, API_BASE } from "@/lib/api"
import type { KnowledgeNote, KnowledgeRef, ProjectKnowledge } from "@/lib/types"

/**
 * Knowledge base of one project (`<project>/3 - Knowledge/`, Datenvertrag D),
 * parsed by `modules/knowledge/store.py`. Read-only: the dashboard never writes
 * knowledge notes. Shared by the project page and the pop-out map window.
 */
export function useProjectKnowledge(id: string | undefined) {
  return useQuery({
    queryKey: ["knowledge", id],
    queryFn: () => api.get<ProjectKnowledge>(`/api/projects/${encodeURIComponent(id ?? "")}/knowledge`),
    enabled: !!id,
    staleTime: 3 * 60_000,
    refetchOnWindowFocus: true,
  })
}

/** URL of a key visual (path relative to `3 - Knowledge/`). */
export function knowledgeVisualUrl(projectId: string, path: string): string {
  return `${API_BASE}/api/projects/${encodeURIComponent(projectId)}/knowledge/visual?path=${encodeURIComponent(path)}`
}

/** Find a topic or hypothesis of this project by title (case-insensitive) or hypothesis id. */
export function findNote(data: ProjectKnowledge | undefined, title: string | null | undefined): KnowledgeNote | null {
  if (!data || !title) return null
  const t = title.trim().toLowerCase()
  return (
    data.topics.find((n) => n.title.toLowerCase() === t) ??
    data.hypotheses.find((n) => n.title.toLowerCase() === t || n.id.toLowerCase() === t) ??
    null
  )
}

/**
 * The selected topic lives in the URL (`?topic=<title>`) so a link can open a
 * topic directly. `select(ref)` stays on this page for the same project and
 * navigates to the other project's page (or pop-out) for a cross-area link.
 */
export function useTopicSelection(projectId: string, mode: "page" | "popout") {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const selected = params.get("topic")

  const select = useCallback(
    (ref: Pick<KnowledgeRef, "title" | "project_id">) => {
      if (ref.project_id !== projectId) {
        const base = mode === "popout" ? "/workspace/knowledge" : "/projects"
        navigate(`${base}/${ref.project_id}?topic=${encodeURIComponent(ref.title)}`)
        return
      }
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          next.set("topic", ref.title)
          return next
        },
        { replace: true },
      )
    },
    [projectId, mode, navigate, setParams],
  )
  return { selected, select }
}

const openWindows = new Map<string, Window>()

/** Open the ultrawide pop-out map window for a project, or focus it if it is already open. */
export function openKnowledgeWindow(projectId: string, topic?: string | null) {
  const existing = openWindows.get(projectId)
  if (existing && !existing.closed) {
    existing.focus()
    return
  }
  const url = `/workspace/knowledge/${encodeURIComponent(projectId)}${topic ? `?topic=${encodeURIComponent(topic)}` : ""}`
  const w = window.open(url, `knowledge-${projectId}`, "popup,width=3440,height=1440")
  if (w) {
    openWindows.set(projectId, w)
    w.focus()
  }
}

/**
 * A chart / scenario spec from `3 - Knowledge/Data/` (Datenvertrag D v2),
 * parsed by the backend. Precomputed by Claude from the Excel model; the
 * dashboard never calculates.
 */
export function useKnowledgeData<T>(projectId: string, path: string | null | undefined) {
  return useQuery({
    queryKey: ["knowledge-data", projectId, path],
    queryFn: () =>
      api.get<T>(
        `/api/projects/${encodeURIComponent(projectId)}/knowledge/data?path=${encodeURIComponent(path ?? "")}`,
      ),
    enabled: !!path,
    staleTime: 3 * 60_000,
    retry: false,
  })
}
