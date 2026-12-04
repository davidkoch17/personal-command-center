import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { Maximize2, Search } from "lucide-react"
import { KnowledgeProvider, useKnowledge } from "@/components/knowledge/knowledge-context"
import { ALL_KINDS, KnowledgeGraph, type GraphFilter } from "@/components/knowledge/knowledge-graph"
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
  ["topics", "key topics"],
  ["subtopics", "sub-topics"],
  ["hypotheses", "hypotheses"],
]

const MIN_PANEL = 320
const MIN_MAP = 400
const PANEL_KEY = "knowledge-popout-panel-w"

/**
 * Width of the right-hand detail panel, set by dragging the gap between map and
 * panel (null = default 25 %). Remembered in localStorage; double-click resets.
 */
function useResizablePanel() {
  const rowRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [panelW, setPanelW] = useState<number | null>(() => {
    const v = Number(localStorage.getItem(PANEL_KEY))
    return Number.isFinite(v) && v >= MIN_PANEL ? v : null
  })

  useEffect(() => {
    if (panelW === null) localStorage.removeItem(PANEL_KEY)
    else localStorage.setItem(PANEL_KEY, String(Math.round(panelW)))
  }, [panelW])

  function startDrag(e: React.PointerEvent) {
    const row = rowRef.current
    if (!row || e.button !== 0) return
    e.preventDefault()
    const rect = row.getBoundingClientRect()
    const padRight = parseFloat(getComputedStyle(row).paddingRight) || 0
    setDragging(true)
    const prevSelect = document.body.style.userSelect
    document.body.style.userSelect = "none"
    const move = (ev: PointerEvent) => {
      const w = rect.right - padRight - ev.clientX - 8 // 8 = half the handle
      const max = rect.width - MIN_MAP
      setPanelW(Math.max(MIN_PANEL, Math.min(max, w)))
    }
    const up = () => {
      setDragging(false)
      document.body.style.userSelect = prevSelect
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  return { rowRef, panelW, setPanelW, startDrag, dragging }
}

function MapWindow() {
  const { data, note } = useKnowledge()
  const onNode = useSelectNode()
  const [filter, setFilter] = useState<GraphFilter>(ALL_KINDS)
  const [query, setQuery] = useState("")
  const [fit, setFit] = useState(0)
  const [focus, setFocus] = useState<{ id: string | null; n: number }>({ id: null, n: 0 })
  const learning = data.area === "learning"
  const { rowRef, panelW, setPanelW, startDrag, dragging } = useResizablePanel()

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return data.graph.nodes.filter(
      (n) => n.kind !== "root" && n.kind !== "ticker" && n.label.toLowerCase().includes(q),
    )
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
            {FILTER_LABELS.filter(([k]) => !(learning && k === "hypotheses")).map(([k, label]) => (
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

      <div ref={rowRef} className="flex min-h-0 flex-1 p-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-border bg-bg-panel">
            <KnowledgeGraph
              data={data}
              selectedTitle={note?.title ?? null}
              onSelectNode={onNode}
              view="full"
              scale={1.45}
              filter={filter}
              search={query}
              fitSignal={fit}
              focusId={focus.id}
              focusSignal={focus.n}
            />
          </div>
        </div>
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="drag to resize the detail panel"
          title="drag to resize · double-click to reset"
          onPointerDown={startDrag}
          onDoubleClick={() => setPanelW(null)}
          className={cn(
            "group flex w-4 shrink-0 cursor-col-resize touch-none items-center justify-center",
            dragging && "cursor-col-resize",
          )}
        >
          <span
            className={cn(
              "h-12 w-1 rounded-full bg-border transition-colors group-hover:bg-accent",
              dragging && "bg-accent",
            )}
          />
        </div>
        <aside
          className="shrink-0 overflow-y-auto rounded-md border border-border bg-bg-panel p-4"
          style={{ width: panelW ?? "25%", minWidth: MIN_PANEL }}
        >
          <Warnings warnings={data.warnings} />
          <TopicDetail compact />
        </aside>
      </div>
    </div>
  )
}
