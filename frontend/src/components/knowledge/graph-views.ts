import type { KnowledgeGraphEdge, KnowledgeGraphNode, ProjectKnowledge } from "@/lib/types"

export type KnowledgeGraphData = ProjectKnowledge["graph"]

/** Hub (top-level topic) of every sub-topic node id, following parent chains. */
function hubOf(graph: KnowledgeGraphData): Map<string, string> {
  const parent = new Map<string, string>()
  for (const e of graph.edges) if (e.kind === "tree" && e.source !== "root") parent.set(e.target, e.source)
  const out = new Map<string, string>()
  for (const id of parent.keys()) {
    let cur = id
    const seen = new Set<string>()
    while (parent.has(cur) && !seen.has(cur)) {
      seen.add(cur)
      cur = parent.get(cur)!
    }
    out.set(id, cur)
  }
  return out
}

function dedupe(edges: KnowledgeGraphEdge[]): KnowledgeGraphEdge[] {
  const seen = new Set<string>()
  const out: KnowledgeGraphEdge[] = []
  for (const e of edges) {
    if (e.source === e.target) continue
    const key = [e.source, e.target].sort().join("|")
    if (seen.has(key)) continue
    seen.add(key)
    out.push(e)
  }
  return out
}

/**
 * The page map: only the key topics (hubs), hypotheses and the centre, so it
 * stays readable. Links from or to a sub-topic are drawn to its hub instead;
 * sub-topics themselves are listed under the map. No tickers, no archive.
 */
export function keyTopicsGraph(graph: KnowledgeGraphData): KnowledgeGraphData {
  const hub = hubOf(graph)
  const keep = (n: KnowledgeGraphNode) =>
    n.kind === "root" ||
    n.kind === "hypothesis" ||
    n.kind === "external" ||
    (n.kind === "topic" && n.role === "hub")
  const nodes = graph.nodes.filter(keep)
  const ids = new Set(nodes.map((n) => n.id))
  const lift = (id: string) => hub.get(id) ?? id
  const edges = dedupe(
    graph.edges
      .filter((e) => e.kind !== "ticker" && e.kind !== "archive")
      .filter((e) => !(e.kind === "tree" && e.source !== "root"))
      // only direct links between key topics; sub-topic cross-links would turn into a web
      .filter((e) => e.kind === "hypothesis" || e.kind === "tree" || (ids.has(e.source) && ids.has(e.target)))
      .map((e) => ({ ...e, source: lift(e.source), target: lift(e.target) }))
      .filter((e) => ids.has(e.source) && ids.has(e.target)),
  )
  // externals only stay if something on the page still links to them
  const linked = new Set(edges.flatMap((e) => [e.source, e.target]))
  return { nodes: nodes.filter((n) => n.kind !== "external" || linked.has(n.id)), edges }
}

/** The pop-out map: every topic, sub-topic and hypothesis; tickers live in the text instead. */
export function fullGraph(graph: KnowledgeGraphData): KnowledgeGraphData {
  const nodes = graph.nodes.filter((n) => n.kind !== "ticker")
  const ids = new Set(nodes.map((n) => n.id))
  return { nodes, edges: graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) }
}

/**
 * Whether "new" markers carry information: when most notes changed in the last
 * update (e.g. the very first push) every node would get a dot, so show none.
 */
export function showNewMarkers(data: ProjectKnowledge): boolean {
  const live = data.topics.filter((t) => !t.archived).length + data.hypotheses.length
  return data.changed_titles.length > 0 && data.changed_titles.length <= live / 2
}
