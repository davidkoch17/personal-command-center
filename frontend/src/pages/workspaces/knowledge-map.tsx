import { useMemo, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { Maximize2, Search } from "lucide-react"
import { KnowledgeProvider, useKnowledge } from "@/components/knowledge/knowledge-context"
import { ALL_KINDS, GraphLegend, KnowledgeGraph, type GraphFilter } from "@/components/knowledge/knowledge-graph"
import { useSelectNode, Warnings } from "@/components/knowledge/knowledge-section"
import { TopicDetail } from "@/components/knowledge/topic-detail"
import { useProjectKnowledge } from "@/hooks/useProjectKnowledge"
import { cn } from "@/lib/utils"

/**
 * Standalone knowledge map (`/workspace/knowledge/:id?topic=`), opened as its own
 * window from the project page and laid out for an ultrawide screen: toolbar,
 * map ~75 % width, detail panel ~25 % on the right (scrolls on its own).
 */
export function KnowledgeMap() {
  const { id } = useParams<{ id: string }>()
  const { data, isLoading, isError, error } = useProjectKnowledge(id)

  if (isLoading) {
    return <Centre>loading knowledge…</Centre>
  }
  if (isError) {
    return <Centre>could not load knowledge for project {id}: {String(error)}</Centre>
  }
  if (!data?.exists) {
    return <Centre>project {id} has no 3 - Knowledge folder.</Centre>
  }
  return (
    <KnowledgeProvider data={data} mode="popout">
      <MapWindow />
    </KnowledgeProvider>
  )
}

function Centre({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg">
      <span className="font-mono text-sm text-text-secondary">{children}</span>
    </div>
  )
}

const FILTER_LABELS: [keyof GraphFilter, string][] = [
  ["topics", "topics"],
  ["hypotheses", "hypotheses"],
  ["tickers", "tickers"],
]

function MapWindow() {
  const { data, note } = useKnowledge()
  const onNode = useSelectNode()
  const [filter, setFilter] = useState<GraphFilter>(ALL_KINDS)
  const [query, setQuery] = useState("")
  const [fit, setFit] = useState(0)
  const [focus, setFocus] = useState<{ id: string | null; n: number }>({ id: null, n: 0 })
  const learning = data.area === "learning"

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return data.graph.nodes.filter((n) => n.kind !== "root" && n.label.toLowerCase().includes(q))
  }, [query, data])

  function enter() {
    const first = matches[0]
    if (!first) return
    onNode(first)
    setFocus((f) => ({ id: first.id, n: f.n + 1 }))
  }

  return (
    <div className="flex h-screen flex-col bg-bg text-text">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-2.5">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-semibold">
            {data.name} <span className="font-normal text-text-secondary">· knowledge map</span>
          </h1>
          <Link to={`/projects/${data.project_id}`} target="_blank" className="font-mono text-xs text-text-label hover:text-accent">
            project page ↗
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-text-label" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") enter()
                if (e.key === "Escape") setQuery("")
              }}
              placeholder="Search topics (Enter selects)"
              className="h-8 w-64 rounded-sm border border-border bg-bg-panel pl-7 pr-2 text-sm text-text placeholder:text-text-label focus:border-border-focus focus:outline-none"
              aria-label="search topics"
            />
            {query && (
              <span className="ml-2 font-mono text-[11px] text-text-label">
                {matches.length} {matches.length === 1 ? "match" : "matches"}
              </span>
            )}
          </label>
          <div className="flex items-center gap-1 rounded-sm border border-border bg-bg-panel p-0.5" role="group" aria-label="filter">
            {FILTER_LABELS.filter(([k]) => !(learning && k !== "topics")).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={filter[k]}
                onClick={() => setFilter((f) => ({ ...f, [k]: !f[k] }))}
                className={cn(
                  "rounded-sm px-2 py-1 text-xs",
                  filter[k] ? "bg-accent/10 text-accent" : "text-text-label line-through",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setFit((f) => f + 1)}
            className="flex h-8 items-center gap-1.5 rounded-sm border border-border bg-bg-panel px-2.5 text-xs text-text-secondary hover:text-accent"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fit to screen
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-4 p-4">
        <div className="flex min-w-0 basis-3/4 flex-col">
          <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-border bg-bg-panel">
            <KnowledgeGraph
              data={data}
              selectedTitle={note?.title ?? null}
              onSelectNode={onNode}
              scale={1.45}
              filter={filter}
              search={query}
              fitSignal={fit}
              focusId={focus.id}
              focusSignal={focus.n}
            />
          </div>
          <div className="mt-2">
            <GraphLegend learning={learning} />
          </div>
        </div>
        <aside className="min-w-[320px] basis-1/4 overflow-y-auto rounded-md border border-border bg-bg-panel p-4">
          <Warnings warnings={data.warnings} />
          <TopicDetail compact />
        </aside>
      </div>
    </div>
  )
}
