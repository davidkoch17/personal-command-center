import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { BookOpen, Maximize2, Search } from "lucide-react"
import { KnowledgeProvider, useKnowledge } from "@/components/knowledge/knowledge-context"
import { ALL_KINDS, KnowledgeGraph, type GraphFilter } from "@/components/knowledge/knowledge-graph"
import { useSelectNode, Warnings } from "@/components/knowledge/knowledge-section"
import { TopicDetail } from "@/components/knowledge/topic-detail"
import { useProjectKnowledge } from "@/hooks/useProjectKnowledge"
import { cn } from "@/lib/utils"

/**
 * Standalone knowledge map (`/workspace/knowledge/:id?topic=`), opened as its own
 * window from the project page and laid out for an ultrawide screen: toolbar,
 * map ~75 % width, detail panel ~25 % on the right (scrolls on its own). A v2
 * deep note gets map 54 % / panel 46 %; "Reading mode" widens the panel to 80 %.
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
const READING_KEY = "knowledge-popout-reading-mode"

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1"
  } catch {
    return false
  }
}

function writeFlag(key: string, on: boolean) {
  try {
    if (on) localStorage.setItem(key, "1")
    else localStorage.removeItem(key)
  } catch {
    /* not remembered */
  }
}

/**
 * Width of the right-hand detail panel, set by dragging the gap between map and
 * panel (null = default 25 %). Remembered in localStorage; double-click resets.
 */
function useResizablePanel(deep: boolean) {
  const rowRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  // deep notes and v1 notes remember their own width (default 46 % vs 25 %)
  const key = deep ? `${PANEL_KEY}-deep` : PANEL_KEY
  const load = (k: string) => {
    const v = Number(localStorage.getItem(k))
    return Number.isFinite(v) && v >= MIN_PANEL ? v : null
  }
  const [state, setState] = useState<{ key: string; w: number | null }>(() => ({ key, w: load(key) }))
  const panelW = state.key === key ? state.w : load(key)
  const setPanelW = (w: number | null) => setState({ key, w })

  useEffect(() => {
    if (state.key !== key) return
    if (state.w === null) localStorage.removeItem(key)
    else localStorage.setItem(key, String(Math.round(state.w)))
  }, [state, key])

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
  const deep = note?.format === "deep"
  const { rowRef, panelW, setPanelW, startDrag, dragging } = useResizablePanel(deep)
  const [reading, setReading] = useState(() => readFlag(READING_KEY))
  const panelRef = useRef<HTMLElement>(null)
  // a newly selected note starts at its top
  useEffect(() => {
    panelRef.current?.scrollTo({ top: 0 })
  }, [note?.title])
  const toggleReading = (on?: boolean) =>
    setReading((r) => {
      const next = on ?? !r
      writeFlag(READING_KEY, next)
      return next
    })

  useEffect(() => {
    if (!reading) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key === "Escape" && !e.defaultPrevented && !(t && /^(INPUT|TEXTAREA)$/.test(t.tagName))) toggleReading(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading])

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
          <button
            type="button"
            aria-pressed={reading}
            onClick={() => toggleReading()}
            title={reading ? "back to the map (Esc)" : "widen the panel for reading"}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-sm border px-2.5 text-xs font-medium",
              reading
                ? "border-accent bg-accent text-bg-panel"
                : "border-accent/50 bg-bg-panel text-accent hover:bg-accent/10",
            )}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Reading mode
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
          onPointerDown={(e) => {
            if (reading) toggleReading(false)
            startDrag(e)
          }}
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
          ref={panelRef}
          className="shrink-0 overflow-y-auto rounded-md border border-border bg-bg-panel px-4 pb-4"
          style={{ width: reading ? "80%" : panelW ?? (deep ? "46%" : "25%"), minWidth: MIN_PANEL }}
        >
          {/* no top padding on the scroller, so the sticky section nav sits flush at its top */}
          <div className={cn("pt-4", reading && "mx-auto max-w-[110ch]")}>
            <Warnings warnings={data.warnings} />
            <TopicDetail compact={!reading} />
          </div>
        </aside>
      </div>
    </div>
  )
}
