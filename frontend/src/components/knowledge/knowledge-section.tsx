import { useState } from "react"
import { AlertTriangle, ArrowUpRight, Maximize2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { InlineMd } from "@/components/ui/inline-markdown"
import { StatusDot } from "@/components/ui/status-dot"
import { ddmm } from "@/hooks/useProjectOverview"
import { openKnowledgeWindow, useProjectKnowledge } from "@/hooks/useProjectKnowledge"
import type { KnowledgeGraphNode, ProjectKnowledge } from "@/lib/types"
import { cn } from "@/lib/utils"
import { KnowledgeProvider, TopicLink, useKnowledge } from "./knowledge-context"
import { GraphLegend, KnowledgeGraph, nodeTitle } from "./knowledge-graph"
import { LatestTopics } from "./latest-topics"
import { TopicDetail } from "./topic-detail"

/**
 * Knowledge hub on a project page (only when the project has `3 - Knowledge/`).
 * Read-only: where we stand + what to do next, the map with latest topics, and
 * the detail box for the selected topic. Renders nothing when there is no folder.
 */
export function KnowledgeSection({ projectId }: { projectId: string }) {
  const { data } = useProjectKnowledge(projectId)
  if (!data?.exists) return null
  return (
    <KnowledgeProvider data={data} mode="page">
      <section aria-label="knowledge" className="space-y-5">
        <div className="panel border-accent/30">
          <KnowledgeHeader projectId={projectId} />
          <Warnings warnings={data.warnings} />
          <WhereWeStand />
        </div>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="panel flex flex-col">
            <div className="label mb-2">map · scroll to zoom · drag to pan · click a node</div>
            <PageGraph />
          </div>
          <div className="panel">
            <LatestTopics />
          </div>
        </div>
        <div className="panel">
          <TopicDetail />
        </div>
      </section>
    </KnowledgeProvider>
  )
}

function PageGraph() {
  const { data, note } = useKnowledge()
  const [fit, setFit] = useState(0)
  const onNode = useSelectNode()
  return (
    <>
      <div className="relative h-[560px] overflow-hidden rounded-sm border border-border/60 bg-bg/40">
        <KnowledgeGraph data={data} selectedTitle={note?.title ?? null} onSelectNode={onNode} fitSignal={fit} watchlistTickersOnly />
        <button
          type="button"
          onClick={() => setFit((f) => f + 1)}
          className="absolute right-2 top-2 rounded-sm border border-border bg-bg-panel px-2 py-1 text-[11px] text-text-secondary hover:text-accent"
          title="fit to view"
        >
          <Maximize2 className="mr-1 inline h-3 w-3" />
          fit
        </button>
      </div>
      <div className="mt-2">
        <GraphLegend learning={data.area === "learning"} />
      </div>
    </>
  )
}

/** Click on a map node → select it (tickers open their watchlist page, the centre does nothing). */
export function useSelectNode() {
  const { data, select } = useKnowledge()
  return (n: KnowledgeGraphNode) => {
    if (n.kind === "ticker" && n.ticker) {
      window.open(`/workspace/watchlist/${encodeURIComponent(n.ticker)}`, "_blank")
      return
    }
    const title = nodeTitle(n)
    if (!title) return
    select({ title, project_id: n.kind === "external" ? n.project_id ?? data.project_id : data.project_id })
  }
}

function KnowledgeHeader({ projectId }: { projectId: string }) {
  const { data, note } = useKnowledge()
  const { refetch, isFetching } = useProjectKnowledge(projectId)
  const n = data.changed_titles.length
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <StatusDot color="accent" />
        <span className="label">knowledge</span>
        <span className="font-mono text-xs text-text-label">
          {data.last_update ? `last update ${ddmm(data.last_update)} · ${n} ${n === 1 ? "topic" : "topics"} changed` : "no changelog yet"}
        </span>
        <button
          type="button"
          onClick={() => void refetch()}
          className="rounded-sm p-1 text-text-label hover:text-accent"
          title="reload from the vault"
          aria-label="refresh knowledge"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
        </button>
      </div>
      <Button variant="secondary" size="sm" onClick={() => openKnowledgeWindow(data.project_id, note?.title)}>
        <ArrowUpRight className="mr-1.5 h-3.5 w-3.5" />
        Open map in new window
      </Button>
    </div>
  )
}

export function Warnings({ warnings }: { warnings: ProjectKnowledge["warnings"] }) {
  const [open, setOpen] = useState(false)
  if (!warnings.length) return null
  return (
    <div className="mb-3 text-xs text-warning">
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1.5 hover:underline">
        <AlertTriangle className="h-3.5 w-3.5" />
        {warnings.length} {warnings.length === 1 ? "note has a problem" : "problems in the knowledge notes"} · {open ? "hide" : "show"}
      </button>
      {open && (
        <ul className="mt-1 space-y-0.5 pl-5 font-code text-[11px] text-text-secondary">
          {warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

const TAG_STYLE: Record<string, string> = {
  portfolio: "bg-warning/10 text-warning",
  watch: "bg-text-label/10 text-text-secondary",
  read: "bg-text-label/10 text-text-secondary",
  listen: "bg-text-label/10 text-text-secondary",
  decide: "bg-text-label/10 text-text-secondary",
}

function WhereWeStand() {
  const { data } = useKnowledge()
  const w = data.where_we_stand
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <div className="label mb-1.5">where we stand</div>
        {w.paragraphs_md.length ? (
          <div className="space-y-2.5 text-sm leading-relaxed text-text">
            {w.paragraphs_md.map((p, i) => (
              <p key={i}>
                <InlineMd text={p} />
              </p>
            ))}
          </div>
        ) : (
          <p className="text-sm text-text-label">not written yet</p>
        )}
      </div>
      <div>
        <div className="label mb-1.5">what to do next</div>
        {w.next.length ? (
          <ul className="space-y-2 text-sm">
            {w.next.map((n, i) => (
              <li key={i} className="flex items-start gap-2">
                <span
                  className={cn(
                    "mt-px shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] font-medium",
                    TAG_STYLE[n.tag.toLowerCase()] ?? "bg-accent/10 text-accent",
                  )}
                >
                  {n.tag}
                </span>
                <span className="text-text">
                  <InlineMd text={n.text} />
                  {n.topic_ref ? (
                    <>
                      <span className="text-text-label"> · </span>
                      <TopicLink refTo={n.topic_ref} className="text-xs" />
                    </>
                  ) : n.topic ? (
                    <span className="text-xs text-text-label"> · {n.topic}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-label">nothing listed</p>
        )}
        <p className="mt-3 text-[11px] text-text-label">Research directions, not to-dos. Your to-dos stay in the project's to-do list.</p>
      </div>
    </div>
  )
}
