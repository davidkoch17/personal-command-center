import { useMemo, useState, type ReactNode } from "react"
import { Link, useSearchParams } from "react-router-dom"
import * as SelectPrimitive from "@radix-ui/react-select"
import { ArrowRight, ChevronDown, ChevronRight, FileText, Lightbulb, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { ErrorState } from "@/components/ui/error-state"
import { Select, SelectContent, SelectItem } from "@/components/ui/select"
import { StatusDot, type StatusColor } from "@/components/ui/status-dot"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { buildBlocks } from "@/components/knowledge/deep/deep-topic-body"
import { FileCard } from "@/components/knowledge/deep/file-card"
import { KnowledgeMarkdown } from "@/components/knowledge/deep/knowledge-markdown"
import { MdSourceProvider, type MdSource } from "@/components/knowledge/deep/md-source"
import { RightWrongColumns } from "@/components/knowledge/deep/right-wrong-columns"
import { Section } from "@/components/knowledge/deep/section"
import { SectionNav, type NavItem } from "@/components/knowledge/deep/section-nav"
import { ShortVersion } from "@/components/knowledge/deep/short-version"
import { Timeline } from "@/components/knowledge/deep/timeline"
import {
  IDEA_GROUP_OTHER,
  IDEA_GROUPS,
  IDEA_STATUS_LABEL,
  IDEA_STATUSES,
  REASON_REQUIRED,
  ideaDataPath,
  ideaVisualUrl,
  useCreateHubIdea,
  useIdeaDetail,
  useIdeasHub,
  useIdeasOverview,
  usePromoteIdea,
  useSetIdeaStatus,
  type IdeaStatus,
  type IdeaSummary,
  type PromoteResult,
} from "@/hooks/useIdeasHub"
import { openInOs } from "@/lib/open-in-os"
import type { KnowledgeSection } from "@/lib/types"
import { cn } from "@/lib/utils"

const STATUS_COLOR: Record<IdeaStatus, StatusColor> = {
  validating: "accent",
  inbox: "muted",
  paused: "warning",
  go: "success",
  closed: "danger",
}

/** Tile filters, one at a time, kept in `?filter=`. */
const TILE_STATUSES: IdeaStatus[] = ["validating", "inbox", "paused", "closed"]

/** "updated today", "updated 1 day ago", "updated 12 days ago" (from an ISO date). */
function daysAgo(iso: string | null): string | null {
  if (!iso) return null
  const then = new Date(`${iso.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(then.getTime())) return null
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((today.getTime() - then.getTime()) / 86_400_000)
  if (days <= 0) return "updated today"
  return `updated ${days} ${days === 1 ? "day" : "days"} ago`
}

function ddmmyyyy(iso: string | null): string | null {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : null
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "s"

const rowId = (folder: string) => `idea-row-${slugify(folder)}`

/** Validating, Inbox, Paused, Go, Closed; then newest `updated` first. */
function byStatusThenUpdated(a: IdeaSummary, b: IdeaSummary): number {
  return (
    IDEA_STATUSES.indexOf(a.status) - IDEA_STATUSES.indexOf(b.status) ||
    (b.updated ?? "").localeCompare(a.updated ?? "") ||
    a.folder.localeCompare(b.folder)
  )
}

/** A pending status change that needs a reason (Paused / Go / Closed). */
interface PendingChange {
  idea: IdeaSummary
  status: IdeaStatus
}

/**
 * Ideas hub — works like /projects: filter tiles, "Now working on" (every
 * Validating idea), the pipeline note from `8 - Ideas/99 - System/_overview.md`,
 * then one block per group (`IDEA_GROUPS`, Other last). Each row has a status
 * dropdown (Paused / Go / Closed ask for a reason that goes under `## Decision`;
 * Go can also create the project) and expands in place to the MASTER.md,
 * rendered with the knowledge-hub deep-note renderer, plus the idea's files.
 *
 * Used full-page on /ideas and `compact` inside the Ideas project page
 * (`/projects/<Nr>` when the API says `is_ideas`): no page title and no
 * pipeline note (the project page shows the status), "open ideas hub" link,
 * and the tile filter lives in `?ideasFilter=` so it never clashes with the
 * project page's own query params.
 */
export function IdeasHub({ compact = false }: { compact?: boolean }) {
  const filterKey = compact ? "ideasFilter" : "filter"
  const { data, isLoading, isError, refetch } = useIdeasHub()
  const setStatus = useSetIdeaStatus()
  const [params, setParams] = useSearchParams()
  const [newOpen, setNewOpen] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [pending, setPending] = useState<PendingChange | null>(null)
  const [promoteFor, setPromoteFor] = useState<IdeaSummary | null>(null)
  const ideas = useMemo(() => data ?? [], [data])

  const raw = params.get(filterKey)
  const filter = raw && (TILE_STATUSES as string[]).includes(raw) ? (raw as IdeaStatus) : null
  const toggleFilter = (s: IdeaStatus) =>
    setParams(
      (cur) => {
        const p = new URLSearchParams(cur)
        if (filter === s) p.delete(filterKey)
        else p.set(filterKey, s)
        return p
      },
      { replace: true },
    )

  const counts = useMemo(() => {
    const c = Object.fromEntries(IDEA_STATUSES.map((s) => [s, 0])) as Record<IdeaStatus, number>
    for (const i of ideas) c[i.status] += 1
    return c
  }, [ideas])

  const shown = useMemo(() => (filter ? ideas.filter((i) => i.status === filter) : ideas), [ideas, filter])

  const blocks = useMemo(() => {
    const names = [...IDEA_GROUPS, IDEA_GROUP_OTHER] as string[]
    return names
      .map((group) => {
        const inGroup = shown.filter((i) => (names.includes(i.group) ? i.group : IDEA_GROUP_OTHER) === group)
        inGroup.sort(byStatusThenUpdated)
        // Without a filter, Closed ideas sit in a collapsed toggle at the bottom of the block.
        const closed = filter ? [] : inGroup.filter((i) => i.status === "closed")
        const main = filter ? inGroup : inGroup.filter((i) => i.status !== "closed")
        return { group, main, closed, total: inGroup.length }
      })
      .filter((b) => b.total > 0)
  }, [shown, filter])

  const working = useMemo(
    () =>
      ideas
        .filter((i) => i.status === "validating")
        .sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? "") || a.folder.localeCompare(b.folder)),
    [ideas],
  )

  const toggle = (folder: string) =>
    setOpen((cur) => {
      const next = new Set(cur)
      if (next.has(folder)) next.delete(folder)
      else next.add(folder)
      return next
    })

  const visibleFolders = useMemo(() => blocks.flatMap((b) => b.main.map((i) => i.folder)), [blocks])
  const allOpen = visibleFolders.length > 0 && visibleFolders.every((f) => open.has(f))

  /** "Now working on" card: open the row (clearing a filter that hides it) and scroll to it. */
  function jumpTo(idea: IdeaSummary) {
    if (filter && filter !== idea.status) toggleFilter(filter)
    setOpen((cur) => new Set(cur).add(idea.folder))
    window.setTimeout(() => {
      document.getElementById(rowId(idea.folder))?.scrollIntoView({ behavior: "smooth", block: "start" })
    }, 60)
  }

  function onStatusPick(idea: IdeaSummary, status: IdeaStatus) {
    if (status === idea.status) return
    if (REASON_REQUIRED.includes(status)) setPending({ idea, status })
    else setStatus.mutate({ folder: idea.folder, status })
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-3">
          {compact ? (
            <Link to="/ideas" className="inline-flex items-center gap-1 font-mono text-xs text-text-secondary hover:text-accent">
              open ideas hub <ArrowRight className="h-3 w-3" />
            </Link>
          ) : (
            <h1 className="page-title">ideas</h1>
          )}
          {!isLoading && <span className="font-mono text-xs text-text-secondary">{ideas.length} in 8 - Ideas</span>}
        </div>
        <div className="flex items-center gap-3">
          {visibleFolders.length > 0 && (
            <button
              type="button"
              onClick={() => setOpen(allOpen ? new Set() : new Set(visibleFolders))}
              className="font-mono text-xs text-text-secondary hover:text-accent"
            >
              {allOpen ? "collapse all" : "expand all"}
            </button>
          )}
          <Button onClick={() => setNewOpen(true)}>+ new idea</Button>
        </div>
      </div>

      {/* Key figures — click to filter (one at a time) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {TILE_STATUSES.map((s) => (
          <Tile
            key={s}
            label={IDEA_STATUS_LABEL[s]}
            value={isLoading ? "…" : String(counts[s])}
            sub={s === "closed" ? "hidden unless selected" : undefined}
            pressed={filter === s}
            onClick={() => toggleFilter(s)}
          />
        ))}
      </div>

      {filter && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <span>
            showing <span className="text-text">{IDEA_STATUS_LABEL[filter]}</span> · {shown.length} of {ideas.length}{" "}
            ideas
          </span>
          <button
            type="button"
            onClick={() => toggleFilter(filter)}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-bg-panel px-2 py-0.5 hover:border-border-focus hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <X className="h-3 w-3" /> clear filter
          </button>
        </div>
      )}

      {isError && <ErrorState message="could not load ideas. is the backend running?" onRetry={() => refetch()} />}

      {!isLoading && !isError && working.length > 0 && <NowWorkingOn ideas={working} onOpen={jumpTo} />}

      {!compact && <PipelineNote />}

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : isError ? null : ideas.length === 0 ? (
        <EmptyState icon={Lightbulb} message="no ideas yet. start one with “+ new idea”." />
      ) : blocks.length === 0 ? (
        <EmptyState message="no idea matches this filter" />
      ) : (
        <div className="space-y-8">
          {blocks.map((b) => (
            <GroupBlock key={b.group} group={b.group} count={b.total} closed={b.closed}
              renderRow={(idea) => (
                <IdeaRow
                  key={idea.folder}
                  idea={idea}
                  open={open.has(idea.folder)}
                  onToggle={() => toggle(idea.folder)}
                  onStatus={(s) => onStatusPick(idea, s)}
                  onPromote={() => setPromoteFor(idea)}
                />
              )}
            >
              {b.main}
            </GroupBlock>
          ))}
        </div>
      )}

      <NewIdeaDialog open={newOpen} onOpenChange={setNewOpen} />
      <ReasonDialog pending={pending} onClose={() => setPending(null)} onPromote={setPromoteFor} />
      <PromoteDialog idea={promoteFor} onClose={() => setPromoteFor(null)} />
    </div>
  )
}

function Tile({
  label,
  value,
  sub,
  pressed,
  onClick,
}: {
  label: string
  value: string
  sub?: string
  pressed: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      title={pressed ? "click to clear the filter" : `show only: ${label}`}
      className={cn(
        "panel flex cursor-pointer flex-col gap-1 text-left transition-colors hover:border-border-focus hover:bg-bg-panel-hover",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        pressed && "border-accent bg-accent-soft hover:bg-accent-soft",
      )}
    >
      <span className="label">{label}</span>
      <span className="text-lg font-semibold tabular-nums text-text">{value}</span>
      {sub && <span className="text-[11px] text-text-label">{sub}</span>}
    </button>
  )
}

function ideaSource(folder: string): MdSource {
  return {
    key: `idea:${folder}`,
    dataPath: (p) => ideaDataPath(folder, p),
    visualUrl: (p) => ideaVisualUrl(folder, p),
    renderWikilink: ideaWikilink,
  }
}

/** One card per Validating idea, newest first. Click = open its row below. */
function NowWorkingOn({ ideas, onOpen }: { ideas: IdeaSummary[]; onOpen: (idea: IdeaSummary) => void }) {
  return (
    <section aria-label="now working on" className="space-y-2">
      <h2 className="text-[11px] font-medium uppercase tracking-widest text-text-label">Now working on</h2>
      <div className={cn("grid gap-3", ideas.length > 1 && "lg:grid-cols-2")}>
        {ideas.map((idea) => (
          <div
            key={idea.folder}
            role="button"
            tabIndex={0}
            onClick={() => onOpen(idea)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                onOpen(idea)
              }
            }}
            className="panel panel-hover cursor-pointer space-y-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-medium text-text">{idea.name}</span>
              <StatusTag status={idea.status} />
              {idea.updated && <span className="ml-auto text-[11px] text-text-label">{daysAgo(idea.updated)}</span>}
            </div>
            {idea.one_liner && <p className="text-[13px] text-text-secondary">{idea.one_liner}</p>}
            {idea.short_version && (
              <MdSourceProvider source={ideaSource(idea.folder)}>
                <ShortVersion id={`now-${slugify(idea.folder)}`} md={idea.short_version} />
              </MdSourceProvider>
            )}
            {idea.next_step && (
              <p className="text-[13px] text-text">
                <span className="label mr-1.5">next</span>
                {idea.next_step}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

/** `next_action` + the `## Status` section of the Ideas project overview. Open by default. */
function PipelineNote() {
  const { data } = useIdeasOverview()
  const [open, setOpen] = useState(true)
  if (!data || (!data.next_action && !data.status_md)) return null
  return (
    <section aria-label="pipeline note" className="panel space-y-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        <ChevronRight className={cn("h-4 w-4 text-text-secondary transition-transform", open && "rotate-90")} />
        <span className="text-[11px] font-medium uppercase tracking-widest text-text-label">Pipeline note</span>
        {data.updated && (
          <span className="ml-auto text-[11px] text-text-label">updated {ddmmyyyy(data.updated)}</span>
        )}
      </button>
      {open && (
        <div className="space-y-2 pl-5">
          {data.next_action && <p className="text-[14px] font-semibold text-text">{data.next_action}</p>}
          {data.status_md && <KnowledgeMarkdown md={data.status_md} className="text-[13px] text-text-secondary" />}
        </div>
      )}
    </section>
  )
}

function GroupBlock({
  group,
  count,
  closed,
  renderRow,
  children,
}: {
  group: string
  count: number
  closed: IdeaSummary[]
  renderRow: (idea: IdeaSummary) => ReactNode
  children: IdeaSummary[]
}) {
  const [showClosed, setShowClosed] = useState(false)
  return (
    <section aria-label={`${group}, ${count} ideas`} className="space-y-3">
      <h2 className="flex items-baseline gap-2 border-b border-border pb-1.5 text-[11px] font-medium uppercase tracking-widest text-text-label">
        {group}
        <span className="font-mono normal-case tracking-normal text-text-label/80">· {count}</span>
      </h2>
      {children.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-border bg-bg-panel">{children.map(renderRow)}</div>
      )}
      {closed.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowClosed((o) => !o)}
            aria-expanded={showClosed}
            className="flex items-center gap-1 text-[12px] text-text-label hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", showClosed && "rotate-90")} />
            {closed.length} closed
          </button>
          {showClosed && (
            <div className="overflow-hidden rounded-lg border border-border bg-bg-panel opacity-80">
              {closed.map(renderRow)}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

const PILL_CLASS: Record<StatusColor, string> = {
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  danger: "border-danger/30 bg-danger/10 text-danger",
  accent: "border-accent-dim/40 bg-accent-soft text-text",
  invest: "border-border bg-bg text-text-secondary",
  muted: "border-border bg-bg text-text-secondary",
}

/** Read-only status pill (cards). */
function StatusTag({ status }: { status: IdeaStatus }) {
  const color = STATUS_COLOR[status]
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider",
        PILL_CLASS[color],
      )}
    >
      <StatusDot color={color} />
      {IDEA_STATUS_LABEL[status]}
    </span>
  )
}

/** Status pill that is also a dropdown (same pattern as the project card pill). */
function IdeaStatusPicker({ status, onChange }: { status: IdeaStatus; onChange: (s: IdeaStatus) => void }) {
  const color = STATUS_COLOR[status]
  return (
    // Stops clicks (also from the portalled menu, which bubbles through React) from toggling the row.
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className="inline-flex">
      <Select value={status} onValueChange={(v) => v !== status && onChange(v as IdeaStatus)}>
        <SelectPrimitive.Trigger
          aria-label={`status: ${IDEA_STATUS_LABEL[status]} — change`}
          className={cn(
            "inline-flex min-h-[26px] items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 hover:brightness-95",
            PILL_CLASS[color],
          )}
        >
          <StatusDot color={color} />
          {IDEA_STATUS_LABEL[status]}
          <ChevronDown className="h-3 w-3 opacity-70" />
        </SelectPrimitive.Trigger>
        <SelectContent>
          {IDEA_STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              {IDEA_STATUS_LABEL[s]}
              {REASON_REQUIRED.includes(s) ? " …" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  )
}

function IdeaRow({
  idea,
  open,
  onToggle,
  onStatus,
  onPromote,
}: {
  idea: IdeaSummary
  open: boolean
  onToggle: () => void
  onStatus: (s: IdeaStatus) => void
  onPromote: () => void
}) {
  const updated = daysAgo(idea.updated)
  return (
    <div id={rowId(idea.folder)} className="scroll-mt-20 border-b border-border last:border-0">
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault()
            onToggle()
          }
        }}
        aria-expanded={open}
        className={cn(
          "flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-bg-panel-hover",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50",
          open && "bg-bg-panel-hover",
        )}
      >
        <ChevronRight
          className={cn("mt-1 h-4 w-4 shrink-0 text-text-label transition-transform", open && "rotate-90")}
        />
        <span className="min-w-0 flex-1 space-y-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-medium text-text">{idea.name}</span>
            <IdeaStatusPicker status={idea.status} onChange={onStatus} />
            {idea.project_link && (
              <Link
                to={idea.project_link.to}
                onClick={(e) => e.stopPropagation()}
                className="text-[11px] text-success hover:underline"
              >
                → project {idea.project_link.name}
              </Link>
            )}
            {idea.status === "go" && !idea.project_link && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onPromote()
                }}
                className="text-[11px] text-success hover:underline"
              >
                create project…
              </button>
            )}
          </span>
          {(idea.one_liner || idea.short_version) && (
            <span className="line-clamp-2 block text-[13px] text-text-secondary">
              {idea.one_liner || firstLine(idea.short_version)}
            </span>
          )}
          {idea.next_step && (
            <span className="block text-[12px] text-text-label">
              <span className="font-medium uppercase tracking-wide">next</span> · {idea.next_step}
            </span>
          )}
          {updated && <span className="block text-[11px] text-text-label sm:hidden">{updated}</span>}
        </span>
        {updated && <span className="hidden shrink-0 text-[11px] text-text-label sm:block">{updated}</span>}
      </div>
      {open && (
        <div className="border-t border-border px-4 pb-5 pt-3">
          <IdeaBody folder={idea.folder} />
        </div>
      )}
    </div>
  )
}

function firstLine(md: string | null): string {
  return (md ?? "").split(/\r?\n/).find((l) => l.trim())?.replace(/^[-*>#\s]+/, "") ?? ""
}

/** `[[1 - Projects/<Nr> - …]]` → link to the project page; anything else → grey text. */
function ideaWikilink(target: string, children: ReactNode): ReactNode {
  const m = target.match(/^\s*1 - Projects\/(\d+)\s+-\s+/)
  if (m) {
    return (
      <Link to={`/projects/${Number(m[1])}`} className="text-accent underline decoration-accent/30 underline-offset-2">
        {children}
      </Link>
    )
  }
  return (
    <span className="text-text-secondary" title={target}>
      {children}
    </span>
  )
}

/** The expanded idea: MASTER.md sections (deep-note renderer) + the folder's files. */
function IdeaBody({ folder }: { folder: string }) {
  const { data, isLoading, isError } = useIdeaDetail(folder)
  const source = useMemo<MdSource>(() => ideaSource(folder), [folder])
  const prefix = `idea-${slugify(folder)}`
  const sections = useMemo<KnowledgeSection[]>(
    () => {
      const raw = data?.sections ?? []
      // Old MASTERs: "## TL;DR" plays the short version (unless there is one).
      const hasShort = raw.some((s) => s.title.trim().toLowerCase() === "short version")
      return raw.map((s, i) => ({
        title: !hasShort && /^tl;?dr$/i.test(s.title.trim()) ? "Short version" : s.title,
        md: s.md,
        slug: `${prefix}-${i}-${slugify(s.title)}`,
      }))
    },
    [data, prefix],
  )
  const blocks = useMemo(() => buildBlocks(sections), [sections])
  const filesId = `${prefix}-files`
  const nav = useMemo<NavItem[]>(() => {
    const items = blocks.map((b) => ({ id: b.id, label: b.kind === "pair" ? "Right / wrong" : b.s.title }))
    if (data?.files.length) items.push({ id: filesId, label: "Files" })
    return items
  }, [blocks, data?.files.length, filesId])

  if (isLoading) return <Skeleton className="h-40" />
  if (isError || !data) return <p className="text-sm text-danger">could not load this idea.</p>

  return (
    <MdSourceProvider source={source}>
      <article className="space-y-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-text-label">
          {data.added && <span>added {data.added}</span>}
          {data.status_raw && data.status_raw.toLowerCase() !== data.status && <span>status: {data.status_raw}</span>}
          {data.project_link && (
            <Link to={data.project_link.to} className="inline-flex items-center gap-1 font-medium text-success hover:underline">
              Project: {data.project_link.name} <ArrowRight className="h-3 w-3" />
            </Link>
          )}
          <button
            type="button"
            onClick={() => void openInOs(data.master_path)}
            className="inline-flex items-center gap-1 hover:text-accent"
          >
            <FileText className="h-3 w-3" /> open MASTER.md
          </button>
        </div>

        {!data.has_master ? (
          <p className="text-sm text-text-label">this folder has no MASTER.md yet.</p>
        ) : blocks.length === 0 ? (
          <p className="text-sm text-text-label">MASTER.md has no sections yet.</p>
        ) : (
          <>
            {nav.length > 1 && <SectionNav items={nav} />}
            {blocks.map((b) => {
              switch (b.kind) {
                case "short":
                  return b.s.md ? (
                    <ShortVersion key={b.id} id={b.id} md={b.s.md} />
                  ) : (
                    <Section key={b.id} id={b.id} title={b.s.title}>
                      <p className="text-sm text-text-label">empty</p>
                    </Section>
                  )
                case "pair":
                  return (
                    <Section key={b.id} id={b.id} title={`${b.right.title} / ${b.wrong.title}`}>
                      <RightWrongColumns right={b.right.md} wrong={b.wrong.md} />
                    </Section>
                  )
                case "timeline":
                  return (
                    <Section key={b.id} id={b.id} title={b.s.title}>
                      <Timeline md={b.s.md} />
                    </Section>
                  )
                default:
                  return (
                    <Section key={b.id} id={b.id} title={b.s.title}>
                      {b.s.md ? <KnowledgeMarkdown md={b.s.md} /> : <p className="text-sm text-text-label">empty</p>}
                    </Section>
                  )
              }
            })}
          </>
        )}

        {data.files.length > 0 && (
          <Section id={filesId} title="Files">
            <div className="grid gap-2 sm:grid-cols-2">
              {data.files.map((f) => (
                <FileCard key={f.path ?? f.name} item={{ ...f, folder: f.folder ?? f.mtime.slice(0, 10) }} />
              ))}
            </div>
          </Section>
        )}
      </article>
    </MdSourceProvider>
  )
}


/** Reason for Paused / Go / Closed (required). Go can also go straight on to "Create project". */
function ReasonDialog({
  pending,
  onClose,
  onPromote,
}: {
  pending: PendingChange | null
  onClose: () => void
  onPromote: (idea: IdeaSummary) => void
}) {
  const setStatus = useSetIdeaStatus()
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const label = pending ? IDEA_STATUS_LABEL[pending.status] : ""

  function close() {
    setReason("")
    setError(null)
    onClose()
  }

  async function confirm(thenPromote: boolean) {
    if (!pending) return
    const why = reason.trim()
    if (!why) {
      setError("Add a one-line reason")
      return
    }
    const { idea, status } = pending
    close()
    try {
      await setStatus.mutateAsync({ folder: idea.folder, status, reason: why })
      if (thenPromote) onPromote({ ...idea, status })
    } catch {
      // toast + rollback happen in the hook
    }
  }

  return (
    <Dialog open={!!pending} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {pending?.idea.name} → {label}
          </DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void confirm(false)
          }}
        >
          <div>
            <div className="label mb-1">reason</div>
            <Input
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
                setError(null)
              }}
              placeholder={`why ${label.toLowerCase()}? (one line)`}
              autoFocus
            />
            {error && <p className="mt-1 text-[12px] text-danger">{error}</p>}
          </div>
          <p className="text-[12px] text-text-label">
            Saved in MASTER.md under <span className="font-mono">## Decision</span> as “date - {label}: reason”.
          </p>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={close}>
              cancel
            </Button>
            {pending?.status === "go" && (
              <Button type="button" variant="secondary" disabled={!reason.trim()} onClick={() => void confirm(true)}>
                Create project
              </Button>
            )}
            <Button type="submit" disabled={!reason.trim()}>
              Confirm
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Confirm → create the project folder from the templates → show the manual SOP steps. */
function PromoteDialog({ idea, onClose }: { idea: IdeaSummary | null; onClose: () => void }) {
  const promote = usePromoteIdea()
  const [result, setResult] = useState<PromoteResult | null>(null)

  function close() {
    setResult(null)
    promote.reset()
    onClose()
  }

  return (
    <Dialog open={!!idea} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{result ? "project created" : `create a project from ${idea?.name ?? ""}?`}</DialogTitle>
        </DialogHeader>
        {result ? (
          <div className="space-y-3 text-sm">
            <p className="text-text-secondary">
              <span className="font-mono text-text">1 - Projects/{result.folder}/99 - System/</span> has the six standard
              files, and the idea’s Decision links the project.
            </p>
            <div>
              <div className="label mb-1">still to do by hand</div>
              <ul className="space-y-1">
                {result.manual_steps.map((s) => (
                  <li key={s} className="flex gap-2 text-[13px] text-text">
                    <span aria-hidden className="mt-[3px] h-3 w-3 shrink-0 rounded-sm border border-border" />
                    {s}
                  </li>
                ))}
              </ul>
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={close}>
                close
              </Button>
              <Button asChild>
                <Link to={result.to} onClick={close}>
                  open project <ArrowRight className="ml-1 h-3.5 w-3.5" />
                </Link>
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="text-text-secondary">
              Creates <span className="font-mono text-text">1 - Projects/&lt;next Nr&gt; - {idea?.name}/</span> with the
              standard 99 - System files (group Capital · Business, status active). Nothing existing is overwritten.
            </p>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={close}>
                cancel
              </Button>
              <Button
                type="button"
                disabled={!idea || promote.isPending}
                onClick={() => idea && promote.mutate(idea.folder, { onSuccess: setResult })}
              >
                {promote.isPending ? "creating…" : "Create project"}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function NewIdeaDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const create = useCreateHubIdea()
  const [name, setName] = useState("")
  const [oneLiner, setOneLiner] = useState("")
  const [nextStep, setNextStep] = useState("")
  const [group, setGroup] = useState<string>(IDEA_GROUP_OTHER)

  function reset() {
    setName("")
    setOneLiner("")
    setNextStep("")
    setGroup(IDEA_GROUP_OTHER)
  }

  function submit() {
    const trimmed = name.trim()
    if (!trimmed) return
    create.mutate(
      { name: trimmed, one_liner: oneLiner.trim(), next_step: nextStep.trim(), group },
      {
        onSuccess: () => {
          onOpenChange(false)
          reset()
        },
      },
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) reset()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>new idea</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <div>
            <div className="label mb-1">name</div>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Honey Premium" autoFocus />
          </div>
          <div>
            <div className="label mb-1">group</div>
            <select
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              className="h-9 w-full rounded-sm border border-border bg-bg px-2 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              {[...IDEA_GROUPS, IDEA_GROUP_OTHER].map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="label mb-1">one-liner (optional)</div>
            <Input value={oneLiner} onChange={(e) => setOneLiner(e.target.value)} placeholder="what it is in one sentence" />
          </div>
          <div>
            <div className="label mb-1">next step (optional)</div>
            <Input value={nextStep} onChange={(e) => setNextStep(e.target.value)} placeholder="the first thing to find out" />
          </div>
          <p className="text-[12px] text-text-label">
            Creates <span className="font-mono">8 - Ideas/&lt;next Nr&gt; - &lt;Name&gt;/MASTER.md</span> with status inbox.
          </p>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
