import { useState } from "react"
import { AlertTriangle, ArrowUpRight, ChevronDown, ChevronRight, Loader2, RefreshCw, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { InlineMd } from "@/components/ui/inline-markdown"
import { StatusDot } from "@/components/ui/status-dot"
import { ddmm } from "@/hooks/useProjectOverview"
import { openKnowledgeWindow, useProjectKnowledge } from "@/hooks/useProjectKnowledge"
import { useKnowledgePending, useStartKnowledgeUpdate } from "@/hooks/useKnowledgeUpdate"
import { openInOs } from "@/lib/open-in-os"
import type { KnowledgeGraphNode, ProjectKnowledge } from "@/lib/types"
import { cn } from "@/lib/utils"
import { KnowledgeProvider, TopicLink, useKnowledge } from "./knowledge-context"
import { KnowledgeGraph, nodeTitle } from "./knowledge-graph"
import { LatestTopics, TOPIC_DETAIL_ID } from "./latest-topics"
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
            <PageGraph />
            <SubTopics />
          </div>
          <div className="panel">
            <LatestTopics />
          </div>
        </div>
        <div id={TOPIC_DETAIL_ID} className="panel scroll-mt-4">
          <TopicDetail />
        </div>
      </section>
    </KnowledgeProvider>
  )
}

function PageGraph() {
  const { data, note } = useKnowledge()
  const onNode = useSelectNode()
  return (
    <div className="relative h-[520px] overflow-hidden rounded-sm border border-border/60 bg-bg/40">
      <KnowledgeGraph data={data} view="key" selectedTitle={note?.title ?? null} onSelectNode={onNode} />
      <Button
        variant="secondary"
        size="sm"
        className="absolute right-2 top-2 z-10"
        onClick={() => openKnowledgeWindow(data.project_id, note?.title)}
        title="full map with every sub-topic, in its own window"
      >
        <ArrowUpRight className="mr-1.5 h-3.5 w-3.5" />
        Open map in new window
      </Button>
    </div>
  )
}

/** Sub-topics, grouped under their key topic (they are not drawn on the page map). */
function SubTopics() {
  const { data, note } = useKnowledge()
  const groups = data.topics
    .filter((t) => t.role === "hub" && !t.archived && t.children.length > 0)
    .map((h) => ({ hub: h, children: h.children.filter((c) => !c.archived) }))
  if (!groups.length) return null
  return (
    <div className="mt-4">
      <div className="label mb-2">sub-topics</div>
      <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
        {groups.map(({ hub, children }) => (
          <div key={hub.title} className="text-sm">
            <TopicLink
              refTo={hub}
              className={cn("font-semibold text-text no-underline hover:text-accent", note?.title === hub.title && "text-accent")}
            />
            <div className="mt-1 flex flex-wrap gap-1.5">
              {children.map((c) => (
                <TopicLink
                  key={c.title}
                  refTo={c}
                  className={cn(
                    "rounded-sm border px-2 py-0.5 text-xs no-underline",
                    note?.title === c.title
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-border bg-bg-panel text-text-secondary hover:border-accent/50 hover:text-text",
                  )}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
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
  const { data } = useKnowledge()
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
      <PendingSources projectId={projectId} />
    </div>
  )
}

/**
 * "N new sources since DD.MM." (click = file list) + "Update knowledge", which
 * starts a knowledge push in the background (or queues a to-do without claude).
 * Hidden when nothing is new and no update is running.
 */
function PendingSources({ projectId }: { projectId: string }) {
  const { data } = useKnowledgePending(projectId)
  const start = useStartKnowledgeUpdate(projectId)
  const [open, setOpen] = useState(false)
  if (!data?.exists) return null
  const n = data.total ?? data.files.length
  const running = !!data.running
  if (n === 0 && !running) return null
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <div className="flex basis-full flex-col gap-2 sm:basis-auto">
      <div className="flex flex-wrap items-center gap-3">
        {n > 0 && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-text"
          >
            <Chevron className="h-3.5 w-3.5" />
            {n} new {n === 1 ? "source" : "sources"}
            {data.last_update ? ` since ${ddmm(data.last_update)}` : ""}
          </button>
        )}
        {running ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-accent" title="see Background runs">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            updating knowledge…
          </span>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled={start.isPending}
            onClick={() => start.mutate()}
            title="read the new sources and update the topic pages (background run)"
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            Update knowledge
          </Button>
        )}
      </div>
      {open && n > 0 && (
        <ul className="max-h-56 space-y-0.5 overflow-y-auto text-xs">
          {data.files.map((f) => (
            <li key={f.path} className="flex items-baseline gap-2">
              <button
                type="button"
                onClick={() => void openInOs(f.path)}
                className="min-w-0 truncate text-left text-text-secondary hover:text-accent hover:underline"
                title={f.rel}
              >
                {f.rel}
              </button>
              <span className="ml-auto shrink-0 font-mono text-[11px] text-text-label">{ddmm(f.mtime.slice(0, 10))}</span>
            </li>
          ))}
          {n > data.files.length && <li className="text-text-label">… and {n - data.files.length} more</li>}
        </ul>
      )}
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
          <ul className="divide-y divide-border/60 text-sm">
            {w.next.map((n, i) => (
              <li key={i} className="grid grid-cols-[92px_minmax(0,1fr)] items-start gap-3 py-2 first:pt-0">
                <span
                  className={cn(
                    "rounded-sm px-1.5 py-0.5 text-center text-[11px] font-medium",
                    TAG_STYLE[n.tag.toLowerCase()] ?? "bg-accent/10 text-accent",
                  )}
                >
                  {n.tag}
                </span>
                <div className="min-w-0 leading-snug">
                  <p className="text-text">
                    <InlineMd text={n.text} />
                  </p>
                  {n.topic_ref ? (
                    <p className="mt-0.5 text-xs">
                      <span className="text-text-label">→ </span>
                      <TopicLink refTo={n.topic_ref} className="text-text-secondary no-underline hover:text-accent" />
                    </p>
                  ) : n.topic ? (
                    <p className="mt-0.5 text-xs text-text-label">→ {n.topic}</p>
                  ) : null}
                </div>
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
