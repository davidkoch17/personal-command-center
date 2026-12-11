import { createContext, useContext, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useOptionalKnowledge } from "../knowledge-context"

/**
 * Where the deep-note renderer (`KnowledgeMarkdown`, chart / scenario blocks,
 * images) loads its side files from when it is used outside the knowledge hub
 * (e.g. an idea's MASTER.md on /ideas). Inside `<KnowledgeProvider>` without a
 * source, everything resolves against the project's `3 - Knowledge/` as before.
 */
export interface MdSource {
  /** Query-key namespace, e.g. `idea:<folder>`. */
  key: string
  /** API path (for `api.get`) of a JSON file such as `Data/x.chart.json`. */
  dataPath: (path: string) => string
  /** Absolute URL of an image referenced as `![](Visuals/x.png)`. */
  visualUrl: (path: string) => string
  /** Render a `[[wikilink]]` (default: plain grey text). */
  renderWikilink?: (target: string, children: ReactNode) => ReactNode
}

const Ctx = createContext<MdSource | null>(null)

export function MdSourceProvider({ source, children }: { source: MdSource; children: ReactNode }) {
  return <Ctx.Provider value={source}>{children}</Ctx.Provider>
}

export function useMdSource(): MdSource | null {
  return useContext(Ctx)
}

/** JSON side file of a chart / scenario block, from the md source or the project's knowledge folder. */
export function useDeepData<T>(path: string | null | undefined) {
  const src = useMdSource()
  const k = useOptionalKnowledge()
  const projectId = k?.data.project_id ?? ""
  const p = path ?? ""
  return useQuery({
    queryKey: src ? ["deep-data", src.key, p] : ["knowledge-data", projectId, p],
    queryFn: () =>
      api.get<T>(
        src
          ? src.dataPath(p)
          : `/api/projects/${encodeURIComponent(projectId)}/knowledge/data?path=${encodeURIComponent(p)}`,
      ),
    enabled: !!path && (!!src || !!k),
    staleTime: 3 * 60_000,
    retry: false,
  })
}
