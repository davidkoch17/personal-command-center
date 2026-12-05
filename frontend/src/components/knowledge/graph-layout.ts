import {
  forceLink,
  forceManyBody,
  forceSimulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force"
import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/lib/types"

/** Rendered size of a node at scale 1 (the pop-out uses a larger scale). */
export interface NodeBox {
  w: number
  h: number
  /** x offset of the visual anchor (diamond centre) from the node's left edge; null = centre. */
  anchorX: number | null
}

const CHAR = { root: 8.6, hub: 7.9, sub: 6.9, small: 6.3, ticker: 7.4, hyp: 6.7 }

/** Estimate the box of a node from its label (no DOM measuring, so the layout runs once). */
export function nodeBox(n: KnowledgeGraphNode, scale: number): NodeBox {
  const len = n.label.length
  let w: number
  let h: number
  let anchorX: number | null = null
  switch (n.kind) {
    case "root":
      w = len * CHAR.root + 40
      h = 38
      break
    case "ticker":
      w = len * CHAR.ticker + 22
      h = 22
      break
    case "hypothesis": {
      const words = (n.title ?? n.label).split(/\s+/)
      const label = (n.hyp_id ? n.hyp_id.length + 1 : 0) + words.slice(0, 3).join(" ").length + (words.length > 3 ? 2 : 0)
      w = 26 + 6 + label * CHAR.hyp + 16 // + padding of the solid label pill
      h = 26
      anchorX = 13
      break
    }
    case "external":
      w = len * CHAR.small + 34
      h = 24
      break
    default:
      if (n.role === "hub") {
        w = len * CHAR.hub + 36
        h = 38
      } else if (n.role === "archived") {
        w = len * CHAR.small + 22
        h = 22
      } else {
        w = len * CHAR.sub + 26
        h = 28
      }
  }
  if (n.deep && n.kind === "topic") w += 14 // room for the "deep note" dot
  return { w: w * scale, h: h * scale, anchorX: anchorX === null ? null : anchorX * scale }
}

interface SimNode extends SimulationNodeDatum {
  id: string
  node: KnowledgeGraphNode
  box: NodeBox
}

type SimLink = SimulationLinkDatum<SimNode> & { kind: KnowledgeGraphEdge["kind"] }

/** Centre positions per node id (Obsidian-style organic layout, computed to rest). */
export function computeLayout(
  nodes: KnowledgeGraphNode[],
  edges: KnowledgeGraphEdge[],
  scale = 1,
): Map<string, { x: number; y: number; box: NodeBox }> {
  const s = scale
  const byId = new Map<string, SimNode>()
  for (const n of nodes) byId.set(n.id, { id: n.id, node: n, box: nodeBox(n, s) })

  // Seed positions: hubs evenly on a circle, everything else near what it hangs off.
  const parentOf = new Map<string, string>()
  const neighbours = new Map<string, string[]>()
  for (const e of edges) {
    if (e.kind === "tree") parentOf.set(e.target, e.source)
    neighbours.set(e.source, [...(neighbours.get(e.source) ?? []), e.target])
    neighbours.set(e.target, [...(neighbours.get(e.target) ?? []), e.source])
  }
  // Key topics are pinned evenly on an ellipse around the centre (tidy and
  // stable); connected hubs sit next to each other to keep lines short.
  const hubs = orderHubs(
    nodes.filter((n) => parentOf.get(n.id) === "root"),
    neighbours,
  )
  const hasSubs = [...parentOf.values()].some((p) => p !== "root")
  const R = (hasSubs ? 330 : 240) * s
  hubs.forEach((h, i) => {
    const a = (i / Math.max(hubs.length, 1)) * Math.PI * 2 - Math.PI / 2
    const sn = byId.get(h.id)!
    sn.x = sn.fx = Math.cos(a) * R * ASPECT_X
    sn.y = sn.fy = Math.sin(a) * R * ASPECT_Y
  })
  const root = byId.get("root")
  if (root) {
    root.x = root.fx = 0
    root.y = root.fy = 0
  }
  for (const sn of byId.values()) {
    if (sn.node.kind !== "hypothesis") continue
    const ps = (neighbours.get(sn.id) ?? []).map((id) => byId.get(id)).filter((p) => p?.x !== undefined)
    if (!ps.length) continue
    // outside the ring, in the direction of the topics it is about
    const mx = ps.reduce((a, p) => a + (p!.x ?? 0), 0) / ps.length
    const my = ps.reduce((a, p) => a + (p!.y ?? 0), 0) / ps.length
    const th = Math.atan2(my / ASPECT_Y, mx / ASPECT_X)
    sn.x = Math.cos(th) * R * 1.35 * ASPECT_X
    sn.y = Math.sin(th) * R * 1.35 * ASPECT_Y
  }
  const placed = (id: string) => byId.get(id)?.x !== undefined
  // children of hubs, then the rest (repeat so chains settle)
  for (let pass = 0; pass < 3; pass++) {
    let i = 0
    for (const sn of byId.values()) {
      if (sn.x !== undefined) continue
      const anchorId = parentOf.get(sn.id) ?? (neighbours.get(sn.id) ?? []).find(placed)
      const anchor = anchorId ? byId.get(anchorId) : undefined
      if (!anchor || anchor.x === undefined || anchor.y === undefined) continue
      const out = Math.atan2(anchor.y, anchor.x) + ((i++ % 5) - 2) * 0.45
      const dist = (sn.node.role === "archived" || sn.node.kind === "external" ? 200 : 110) * s
      sn.x = anchor.x + Math.cos(out) * dist
      sn.y = anchor.y + Math.sin(out) * dist
    }
  }
  let k = 0
  for (const sn of byId.values()) {
    if (sn.x === undefined) {
      const a = k++ * 2.4
      sn.x = Math.cos(a) * R * 1.8
      sn.y = Math.sin(a) * R * 1.8
    }
  }

  const simNodes = [...byId.values()]
  const links: SimLink[] = edges
    .filter((e) => byId.has(e.source) && byId.has(e.target))
    .map((e) => ({ source: e.source, target: e.target, kind: e.kind }))

  const dist: Record<SimLink["kind"], number> = {
    tree: 115, related: 220, cross: 150, archive: 170, hypothesis: 130, ticker: 60,
  }
  const strength: Record<SimLink["kind"], number> = {
    tree: 0.8, related: 0.02, cross: 0.3, archive: 0.25, hypothesis: 0.15, ticker: 0.6,
  }

  const sim = forceSimulation<SimNode>(simNodes)
    .force(
      "link",
      forceLink<SimNode, SimLink>(links)
        .id((d) => d.id)
        .distance((l) => {
          const src = l.source as SimNode
          return (src.id === "root" ? 250 : dist[l.kind]) * s
        })
        .strength((l) => strength[l.kind]),
    )
    .force("charge", forceManyBody<SimNode>().strength(-220 * s).distanceMax(420 * s))
    .force("collide", rectCollide(simNodes, 10 * s))
    .force(
      "ring",
      ellipseRadial(simNodes, (d) =>
        d.node.role === "archived" || d.node.kind === "external"
          ? { r: R * 1.45, k: 0.35 }
          : d.node.kind === "hypothesis"
            ? { r: R * 1.32, k: 0.5 }
            : null,
      ),
    )
    .stop()

  for (let i = 0; i < 450; i++) sim.tick()

  const out = new Map<string, { x: number; y: number; box: NodeBox }>()
  for (const sn of simNodes) out.set(sn.id, { x: sn.x ?? 0, y: sn.y ?? 0, box: sn.box })
  return out
}

/** Landscape canvas: rings are ellipses this much wider than tall. */
const ASPECT_X = 1.55
const ASPECT_Y = 0.85

/**
 * Collision for rectangles (labels are wide and short): overlapping boxes are
 * pushed apart along the axis with the smaller overlap, so rows pack tightly.
 */
function rectCollide(nodes: SimNode[], pad: number) {
  return () => {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]
        const dx = (b.x ?? 0) - (a.x ?? 0)
        const dy = (b.y ?? 0) - (a.y ?? 0)
        const ox = (a.box.w + b.box.w) / 2 + pad - Math.abs(dx)
        const oy = (a.box.h + b.box.h) / 2 + pad - Math.abs(dy)
        if (ox <= 0 || oy <= 0) continue
        const aFixed = a.fx != null
        const bFixed = b.fx != null
        const wa = aFixed ? 0 : bFixed ? 1 : 0.5
        const wb = bFixed ? 0 : aFixed ? 1 : 0.5
        if (ox < oy * 2.2) {
          const sx = dx === 0 ? (i % 2 ? 1 : -1) : Math.sign(dx)
          a.x = (a.x ?? 0) - sx * ox * wa
          b.x = (b.x ?? 0) + sx * ox * wb
        } else {
          const sy = dy === 0 ? (j % 2 ? 1 : -1) : Math.sign(dy)
          a.y = (a.y ?? 0) - sy * oy * wa
          b.y = (b.y ?? 0) + sy * oy * wb
        }
      }
    }
  }
}

/** Pull selected nodes towards an ellipse around the centre (radius r, strength k). */
function ellipseRadial(nodes: SimNode[], target: (d: SimNode) => { r: number; k: number } | null) {
  return (alpha: number) => {
    for (const d of nodes) {
      const t = target(d)
      if (!t) continue
      const x = d.x ?? 0
      const y = d.y ?? 0
      const th = Math.atan2(y / ASPECT_Y, x / ASPECT_X)
      const tx = Math.cos(th) * t.r * ASPECT_X
      const ty = Math.sin(th) * t.r * ASPECT_Y
      d.vx = (d.vx ?? 0) + (tx - x) * t.k * alpha
      d.vy = (d.vy ?? 0) + (ty - y) * t.k * alpha
    }
  }
}

/** Greedy ring order: start with the best-connected hub, then always take the
 *  unplaced hub with most links to the previous one (ties: original order). */
function orderHubs(hubs: KnowledgeGraphNode[], neighbours: Map<string, string[]>): KnowledgeGraphNode[] {
  if (hubs.length < 3) return hubs
  const ids = new Set(hubs.map((h) => h.id))
  const links = (a: string, b: string) => (neighbours.get(a) ?? []).filter((x) => x === b).length
  const degree = (h: KnowledgeGraphNode) => (neighbours.get(h.id) ?? []).filter((x) => ids.has(x)).length
  const left = [...hubs]
  left.sort((a, b) => degree(b) - degree(a))
  const out = [left.shift()!]
  while (left.length) {
    const prev = out[out.length - 1].id
    let best = 0
    for (let i = 1; i < left.length; i++) if (links(prev, left[i].id) > links(prev, left[best].id)) best = i
    out.push(left.splice(best, 1)[0])
  }
  return out
}
