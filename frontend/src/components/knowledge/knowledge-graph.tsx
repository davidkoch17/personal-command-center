import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  BaseEdge,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useInternalNode,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react"
import "@xyflow/react/dist/base.css"
import { computeLayout, type NodeBox } from "./graph-layout"
import { fullGraph, keyTopicsGraph, showNewMarkers } from "./graph-views"
import { useTheme } from "@/hooks/useTheme"
import type { KnowledgeEdgeKind, KnowledgeGraphNode, ProjectKnowledge } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Which node kinds are visible (the pop-out toolbar toggles them). */
export interface GraphFilter {
  topics: boolean
  subtopics: boolean
  hypotheses: boolean
}

export const ALL_KINDS: GraphFilter = { topics: true, subtopics: true, hypotheses: true }

const FIT_OPTIONS = { padding: 0.08, duration: 300 }

interface Props {
  data: ProjectKnowledge
  /** Title of the selected topic / hypothesis. */
  selectedTitle: string | null
  onSelectNode: (n: KnowledgeGraphNode) => void
  /** "key" = key topics + hypotheses (the page), "full" = every topic (the pop-out). */
  view?: "key" | "full"
  /** 1 on the page, larger in the pop-out (bigger text in nodes). */
  scale?: number
  filter?: GraphFilter
  /** Lower-case search text: matching nodes are highlighted. */
  search?: string
  /** Bump to re-fit the view. */
  fitSignal?: number
  /** Node id to centre on; bump `focusSignal` to re-trigger. */
  focusId?: string | null
  focusSignal?: number
  className?: string
}

interface KNodeData extends Record<string, unknown> {
  node: KnowledgeGraphNode
  box: NodeBox
  scale: number
  area: string
  selected: boolean
  dim: boolean
  match: boolean
  showNew: boolean
}

type KNode = Node<KNodeData, "k">
type KEdge = Edge<{ kind: KnowledgeEdgeKind; area: string; dim: boolean; hot: boolean }, "k">

/** "ER-H1 Permitted power is the scarce asset" → "ER-H1 Permitted power …" (full title on hover). */
export function shortHypLabel(n: KnowledgeGraphNode): string {
  const words = (n.title ?? n.label).split(/\s+/)
  const head = words.slice(0, 3).join(" ")
  return `${n.hyp_id ? n.hyp_id + " " : ""}${head}${words.length > 3 ? " …" : ""}`
}

/** Title of the note behind a node (null for root / tickers). */
export function nodeTitle(n: KnowledgeGraphNode): string | null {
  return n.kind === "topic" || n.kind === "hypothesis" || n.kind === "external" ? n.title ?? null : null
}

function visible(n: KnowledgeGraphNode, f: GraphFilter): boolean {
  if (n.kind === "hypothesis") return f.hypotheses
  if (n.kind === "topic" && n.role !== "hub") return f.subtopics
  if (n.kind === "topic" || n.kind === "external") return f.topics
  return true
}

export function KnowledgeGraph(props: Props) {
  return (
    <ReactFlowProvider>
      <GraphInner {...props} />
    </ReactFlowProvider>
  )
}

function GraphInner({
  data,
  selectedTitle,
  onSelectNode,
  scale = 1,
  view = "key",
  filter = ALL_KINDS,
  search = "",
  fitSignal = 0,
  focusId = null,
  focusSignal = 0,
  className,
}: Props) {
  const { fitView, setCenter, getZoom } = useReactFlow()
  // React Flow tags its container "light"/"dark"; keep it in step with the app
  // theme, or the app's `.light` token block would apply inside a dark map.
  const { theme } = useTheme()
  const graph = useMemo(() => (view === "key" ? keyTopicsGraph(data.graph) : fullGraph(data.graph)), [data.graph, view])
  const area = data.area
  const showNew = useMemo(() => showNewMarkers(data), [data])

  // Layout once per data load / scale; positions are then fixed (no jitter while reading).
  const layout = useMemo(() => computeLayout(graph.nodes, graph.edges, scale), [graph, scale])

  // Top-left positions from the layout, plus nodes the user dragged (reset on a new layout).
  const base = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>()
    layout.forEach((p, id) => m.set(id, { x: p.x - p.box.w / 2, y: p.y - p.box.h / 2 }))
    return m
  }, [layout])
  const [dragged, setDragged] = useState<{ layout: typeof layout; pos: Map<string, { x: number; y: number }> }>({
    layout,
    pos: new Map(),
  })
  const moved = dragged.layout === layout ? dragged.pos : null
  const positions = useMemo(() => {
    if (!moved || !moved.size) return base
    const m = new Map(base)
    moved.forEach((p, id) => m.set(id, p))
    return m
  }, [base, moved])

  const [hover, setHover] = useState<string | null>(null)

  const shownIds = useMemo(
    () =>
      new Set(
        graph.nodes
          .filter((n) => visible(n, filter))
          .map((n) => n.id),
      ),
    [graph, filter],
  )
  const neighbours = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const e of graph.edges) {
      if (!m.has(e.source)) m.set(e.source, new Set())
      if (!m.has(e.target)) m.set(e.target, new Set())
      m.get(e.source)!.add(e.target)
      m.get(e.target)!.add(e.source)
    }
    return m
  }, [graph])

  const q = search.trim().toLowerCase()
  const lit = hover ? new Set([hover, ...(neighbours.get(hover) ?? [])]) : null

  const nodes: KNode[] = useMemo(
    () =>
      graph.nodes
        .filter((n) => shownIds.has(n.id) && positions.has(n.id))
        .map((n) => {
          const box = layout.get(n.id)!.box
          return {
            id: n.id,
            type: "k" as const,
            position: positions.get(n.id)!,
            width: box.w,
            height: box.h,
            draggable: true,
            selectable: false,
            data: {
              node: n,
              box,
              scale,
              area,
              selected: !!selectedTitle && nodeTitle(n) === selectedTitle && n.kind !== "external",
              dim: (!!lit && !lit.has(n.id)) || (!!q && !n.label.toLowerCase().includes(q)),
              match: !!q && n.label.toLowerCase().includes(q),
              showNew,
            },
          }
        }),
    [graph, shownIds, positions, layout, scale, area, selectedTitle, lit, q, showNew],
  )

  const edges: KEdge[] = useMemo(
    () =>
      graph.edges
        .filter((e) => shownIds.has(e.source) && shownIds.has(e.target))
        .map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          type: "k" as const,
          selectable: false,
          data: {
            kind: e.kind,
            area,
            hot: !!hover && (e.source === hover || e.target === hover),
            dim: (!!hover && e.source !== hover && e.target !== hover) || !!q,
          },
        })),
    [graph, shownIds, area, hover, q],
  )

  const onNodesChange = useCallback((changes: NodeChange<KNode>[]) => {
    const moves = changes.filter((c) => c.type === "position" && c.position)
    if (!moves.length) return
    setDragged((prev) => {
      const next = new Map(prev.layout === layout ? prev.pos : undefined)
      for (const c of moves) if (c.type === "position" && c.position) next.set(c.id, c.position)
      return { layout, pos: next }
    })
  }, [layout])

  // The first fit is React Flow's own (`fitView` prop, once nodes are measured);
  // re-fit on the "fit" button and when a refetch changes the layout.
  const firstLayout = useRef(layout)
  useEffect(() => {
    if (!fitSignal && layout === firstLayout.current) return
    const t = window.setTimeout(() => void fitView(FIT_OPTIONS), 60)
    return () => window.clearTimeout(t)
  }, [layout, fitSignal, fitView])

  useEffect(() => {
    if (!focusId || !focusSignal) return
    const p = positions.get(focusId)
    const box = layout.get(focusId)?.box
    if (!p || !box) return
    void setCenter(p.x + box.w / 2, p.y + box.h / 2, { zoom: Math.max(getZoom(), 1), duration: 400 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSignal])

  return (
    <div className={cn("knowledge-graph relative h-full w-full", className)}>
      <ReactFlow<KNode, KEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={onNodesChange}
        onNodeClick={(_, n) => onSelectNode(n.data.node)}
        onNodeMouseEnter={(_, n) => setHover(n.id)}
        onNodeMouseLeave={() => setHover(null)}
        colorMode={theme}
        fitView
        fitViewOptions={FIT_OPTIONS}
        minZoom={0.15}
        maxZoom={2.5}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }}
      />
    </div>
  )
}

// --- nodes ---------------------------------------------------------------------
const HANDLE_STYLE = { opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0, pointerEvents: "none" as const }

function Handles() {
  return (
    <>
      <Handle type="target" position={Position.Top} style={{ ...HANDLE_STYLE, top: "50%", left: "50%" }} isConnectable={false} />
      <Handle type="source" position={Position.Top} style={{ ...HANDLE_STYLE, top: "50%", left: "50%" }} isConnectable={false} />
    </>
  )
}

/** Opaque mix of a theme colour with the panel background (a lighter, still solid fill). */
function SOLID(v: string, amount: number): string {
  return `color-mix(in srgb, rgb(var(${v})) ${Math.round(amount * 100)}%, rgb(var(--color-bg-panel)))`
}

/** Colour family of a topic node: equity research = plum, learning = green-teal. */
function tint(area: string | undefined): string {
  return area === "learning" ? "--color-success" : "--color-invest"
}

const KnowledgeNode = memo(function KnowledgeNode({ data }: NodeProps<KNode>) {
  const { node: n, box, scale, selected, dim, match, showNew } = data
  const fs = (px: number) => `${px * scale}px`
  const base = cn(
    "relative flex h-full w-full cursor-pointer items-center justify-center whitespace-nowrap transition-opacity duration-150",
    dim && "opacity-20",
  )
  // solid fills everywhere: selection = outline in the text colour, search match = amber halo
  const ring = match
    ? "0 0 0 3px rgb(var(--color-warning) / 0.6)"
    : selected
      ? "0 0 0 2px rgb(var(--color-bg-panel)), 0 0 0 4.5px rgb(var(--color-text)), 0 3px 10px rgb(0 0 0 / 0.2)"
      : "0 1px 3px rgb(0 0 0 / 0.14)"
  const newDot =
    showNew && n.new ? (
      <span
        className="absolute -right-1 -top-1 rounded-full bg-info ring-2 ring-bg-panel"
        style={{ width: 8 * scale, height: 8 * scale }}
        title="new since last update"
      />
    ) : null

  if (n.kind === "root") {
    return (
      <div
        className={cn(base, "rounded-md bg-text font-semibold text-bg-panel")}
        style={{ fontSize: fs(13.5), boxShadow: ring }}
      >
        <Handles />
        {n.label}
      </div>
    )
  }

  if (n.kind === "hypothesis") {
    const d = 18 * scale
    return (
      <div className={cn(base, "justify-start gap-[6px]")} title={n.title}>
        <Handles />
        <span
          className="shrink-0 rotate-45 bg-warning"
          style={{
            width: d,
            height: d,
            marginLeft: (box.anchorX ?? 13) - d / 2,
            // proposed (not yet confirmed by David) = lighter solid amber
            background: n.proposed ? SOLID("--color-warning", 0.55) : undefined,
            boxShadow: ring,
          }}
        />
        <span
          className={cn("truncate rounded font-semibold", n.proposed ? "text-text" : "text-white")}
          style={{
            fontSize: fs(11.5),
            marginLeft: 4 * scale,
            padding: `${2 * scale}px ${7 * scale}px`,
            background: n.proposed ? SOLID("--color-warning", 0.55) : "rgb(var(--color-warning))",
            boxShadow: "0 1px 3px rgb(0 0 0 / 0.14)",
          }}
        >
          {shortHypLabel(n)}
        </span>
        {newDot}
      </div>
    )
  }

  if (n.kind === "external") {
    return (
      <div
        className={cn(base, "rounded-md bg-text-secondary font-medium text-white")}
        style={{ fontSize: fs(11), boxShadow: ring }}
        title={`${n.title} · other project`}
      >
        <Handles />
        {n.label} <span className="ml-1">↗</span>
      </div>
    )
  }

  // topic: hub / sub / archived
  const v = tint(n.area)
  if (n.role === "archived") {
    return (
      <div
        className={cn(base, "rounded text-text-secondary")}
        style={{ fontSize: fs(10), background: SOLID("--color-text-secondary", 0.25), boxShadow: ring }}
        title="archived · reading material only"
      >
        <Handles />
        {n.label}
      </div>
    )
  }
  const hub = n.role === "hub"
  return (
    <div
      className={cn(base, "rounded-md", hub ? "font-semibold text-white" : "font-medium text-text")}
      style={{
        fontSize: fs(hub ? 13 : 11.5),
        // key topics: full colour; sub-topics: lighter solid shade of the same colour
        background: hub ? `rgb(var(${v}))` : SOLID(v, 0.4),
        boxShadow: ring,
      }}
      title={n.takeaway ?? n.title}
    >
      <Handles />
      {n.label}
      {n.deep && (
        <span
          aria-label="deep note"
          className={cn("inline-block shrink-0 rounded-full", hub ? "bg-white" : "bg-text")}
          style={{ width: 7 * scale, height: 7 * scale, marginLeft: 6 * scale }}
        />
      )}
      {newDot}
    </div>
  )
})

const NODE_TYPES = { k: KnowledgeNode }

// --- edges: straight / gently curved lines between node centres -----------------
function centre(node: ReturnType<typeof useInternalNode>) {
  if (!node) return null
  const p = node.internals.positionAbsolute
  const w = node.measured.width ?? node.width ?? 0
  const h = node.measured.height ?? node.height ?? 0
  const data = node.data as KNodeData | undefined
  const ax = data?.box.anchorX
  return { x: p.x + (ax ?? w / 2), y: p.y + h / 2 }
}

function edgeStyle(kind: KnowledgeEdgeKind, area: string): { stroke: string; dash?: string; width: number } {
  switch (kind) {
    case "tree":
      return { stroke: "rgb(var(--color-text-secondary) / 0.75)", width: 1.8 }
    case "related":
      return { stroke: `rgb(var(${tint(area)}) / 0.9)`, dash: "6 4", width: 1.6 }
    case "cross":
      return { stroke: "rgb(var(--color-text-secondary) / 0.8)", dash: "6 4", width: 1.5 }
    case "archive":
      return { stroke: "rgb(var(--color-text-label) / 0.8)", dash: "2 4", width: 1.2 }
    case "hypothesis":
      return { stroke: "rgb(var(--color-warning) / 0.95)", dash: "6 4", width: 1.6 }
    case "ticker":
      return { stroke: "rgb(var(--color-success) / 0.5)", width: 1 }
  }
}

function KnowledgeEdge({ id, source, target, data }: EdgeProps<KEdge>) {
  const a = centre(useInternalNode(source))
  const b = centre(useInternalNode(target))
  if (!a || !b || !data) return null
  const st = edgeStyle(data.kind, data.area)
  let path = `M ${a.x},${a.y} L ${b.x},${b.y}`
  if (data.kind !== "tree" && data.kind !== "ticker") {
    // cross-links bow slightly so they don't hide under tree edges
    const mx = (a.x + b.x) / 2
    const my = (a.y + b.y) / 2
    const dx = b.x - a.x
    const dy = b.y - a.y
    const k = 0.12
    path = `M ${a.x},${a.y} Q ${mx - dy * k},${my + dx * k} ${b.x},${b.y}`
  }
  return (
    <BaseEdge
      id={id}
      path={path}
      style={{
        stroke: st.stroke,
        strokeWidth: data.hot ? st.width + 1 : st.width,
        strokeDasharray: st.dash,
        opacity: data.dim ? 0.15 : 1,
        transition: "opacity 150ms",
      }}
    />
  )
}

const EDGE_TYPES = { k: KnowledgeEdge }
