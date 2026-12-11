import { useMemo, useState, type ReactNode } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { ArrowRight, ChevronRight, FileText, Lightbulb, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Panel } from "@/components/ui/panel"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { ErrorState } from "@/components/ui/error-state"
import { StatusDot } from "@/components/ui/status-dot"
import { IDEA_STATUS_META, StatusChip, StatusChipPicker } from "@/components/ui/status-chip"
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

/** Pipeline order of the strip (Inbox → Validating → Paused → Go → Closed). */
const STRIP: IdeaStatus[] = ["inbox", "validating", "paused", "go", "closed"]

/** Bar colour of each strip segment (existing tokens only). */
const BAR: Record<IdeaStatus, string> = {
  inbox: "bg-text-label",
  validating: "bg-info",
  paused: "bg-warning",
  go: "bg-success",
  closed: "bg-text-disabled",
}

/** Words in the header summary line ("1 in focus · 6 paused"). */
const SUMMARY_WORD: Record<IdeaStatus, string> = {
  validating: "in focus",
  inbox: "inbox",
  paused: "paused",
  go: "go",
  closed: "closed",
}

/** "today" or "dd.mm." (from an ISO date). */
function shortDate(iso: string | null): string | null {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return null
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  return iso!.slice(0, 10) === today ? "today" : `${m[3]}.${m[2]}.`
}

function ddmmyyyy(iso: string | null): string | null {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : null
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "11 Dec" (from an ISO date). */
function dayMonth(iso: string): string {
  const [, m, d] = iso.split("-")
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? m}`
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

/** Menu entries that ask for a reason get a trailing "…". */
const reasonSuffix = (s: IdeaStatus) => (REASON_REQUIRED.includes(s) ? " …" : "")

/**
 * Ideas hub (v3 look, v2 behaviour). Full page on /ideas: header with a quiet
 * summary line, the pipeline strip (filter, `?filter=`), the plan banner
 * (`next_action` of the Ideas overview), "In focus" (every Validating idea,
 * shown only there) and one block per group (`IDEA_GROUPS`, Other last) with
 * one-line rows. Each row has a status chip menu (Paused / Go / Closed ask for
 * a reason that goes under `## Decision`; Go can also create the project) and
 * expands in place to the MASTER.md, rendered with the deep-note renderer.
 *
 * `compact` (Ideas project page, `is_ideas`): one panel "Ideas · n" with the
 * strip and the group blocks only — no In focus card and no plan banner (the
 * page has its own Next Action) — and the filter in `?ideasFilter=`.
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
  const filter = raw && (STRIP as string[]).includes(raw) ? (raw as IdeaStatus) : null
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

  // On /ideas a Validating idea lives in "In focus" only (shown once per page).
  const showFocus = !compact && (!filter || filter === "validating")
  const focus = useMemo(
    () =>
      showFocus
        ? ideas
            .filter((i) => i.status === "validating")
            .sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? "") || a.folder.localeCompare(b.folder))
        : [],
    [ideas, showFocus],
  )

  const blocks = useMemo(() => {
    const names = [...IDEA_GROUPS, IDEA_GROUP_OTHER] as string[]
    const listed = ideas.filter(
      (i) => (filter ? i.status === filter : true) && !(!compact && i.status === "validating"),
    )
    return names
      .map((group) => {
        const inGroup = listed.filter((i) => (names.includes(i.group) ? i.group : IDEA_GROUP_OTHER) === group)
        inGroup.sort(byStatusThenUpdated)
        // Without a filter, Closed ideas sit in a collapsed "n closed" toggle at the end of the block.
        const closed = filter ? [] : inGroup.filter((i) => i.status === "closed")
        const main = filter ? inGroup : inGroup.filter((i) => i.status !== "closed")
        return { group, main, closed, total: inGroup.length }
      })
      .filter((b) => b.total > 0)
  }, [ideas, filter, compact])

  const toggle = (folder: string) =>
    setOpen((cur) => {
      const next = new Set(cur)
      if (next.has(folder)) next.delete(folder)
      else next.add(folder)
      return next
    })

  const visibleFolders = useMemo(
    () => [...focus.map((i) => i.folder), ...blocks.flatMap((b) => b.main.map((i) => i.folder))],
    [focus, blocks],
  )
  const allOpen = visibleFolders.length > 0 && visibleFolders.every((f) => open.has(f))

  function onStatusPick(idea: IdeaSummary, status: IdeaStatus) {
    if (status === idea.status) return
    if (REASON_REQUIRED.includes(status)) setPending({ idea, status })
    else setStatus.mutate({ folder: idea.folder, status })
  }

  const summary = STRIP.filter((s) => counts[s] > 0)
    .sort((a, b) => IDEA_STATUSES.indexOf(a) - IDEA_STATUSES.indexOf(b))
    .map((s) => `${counts[s]} ${SUMMARY_WORD[s]}`)
    .join(" · ")

  const expandToggle = visibleFolders.length > 0 && (
    <button
      type="button"
      onClick={() => setOpen(allOpen ? new Set() : new Set(visibleFolders))}
      className="text-[13px] text-text-secondary transition-colors duration-150 hover:text-accent"
    >
      {allOpen ? "collapse all" : "expand all"}
    </button>
  )

  const row = (idea: IdeaSummary) => (
    <IdeaRow
      key={idea.folder}
      idea={idea}
      open={open.has(idea.folder)}
      onToggle={() => toggle(idea.folder)}
      onStatus={(s) => onStatusPick(idea, s)}
      onPromote={() => setPromoteFor(idea)}
    />
  )

  const content = isError ? (
    <ErrorState message="could not load ideas. is the backend running?" onRetry={() => refetch()} />
  ) : isLoading ? (
    <div className="space-y-2">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-12" />
      ))}
    </div>
  ) : ideas.length === 0 ? (
    <EmptyState icon={Lightbulb} message="no ideas yet. start one with “+ new idea”." />
  ) : (
    <>
      <PipelineStrip counts={counts} total={ideas.length} filter={filter} onFilter={toggleFilter} flat={compact} />
      {filter && (
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-text-secondary">
          <span>
            Showing <span className="text-text">{IDEA_STATUS_LABEL[filter].toLowerCase()}</span> ideas
          </span>
          <button
            type="button"
            onClick={() => toggleFilter(filter)}
            className="inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 transition-colors duration-150 hover:bg-bg-panel-hover hover:text-text"
          >
            <X className="h-3 w-3" /> clear
          </button>
        </div>
      )}
      {!compact && <PlanBanner />}
      {focus.length > 0 && (
        <InFocus
          ideas={focus}
          open={open}
          onToggle={toggle}
          onStatus={onStatusPick}
          onPromote={setPromoteFor}
        />
      )}
      {blocks.length === 0 ? (
        focus.length === 0 && <EmptyState message="no idea matches this filter" />
      ) : (
        <div className={compact ? "space-y-6" : "space-y-8"}>
          {blocks.map((b) => (
            <GroupBlock key={b.group} group={b.group} count={b.total} closed={b.closed} flat={compact} renderRow={row}>
              {b.main}
            </GroupBlock>
          ))}
        </div>
      )}
    </>
  )

  const dialogs = (
    <>
      <NewIdeaDialog open={newOpen} onOpenChange={setNewOpen} />
      <ReasonDialog pending={pending} onClose={() => setPending(null)} onPromote={setPromoteFor} />
      <PromoteDialog idea={promoteFor} onClose={() => setPromoteFor(null)} />
    </>
  )

  if (compact) {
    return (
      <Panel
        title={`ideas · ${ideas.length}`}
        statusDotColor="accent"
        meta={
          <span className="flex items-center gap-4 font-sans text-[13px]">
            {expandToggle}
            <button
              type="button"
              onClick={() => setNewOpen(true)}
              className="text-text-secondary transition-colors duration-150 hover:text-accent"
            >
              + new idea
            </button>
            <Link to="/ideas" className="text-text-secondary transition-colors duration-150 hover:text-accent">
              open hub →
            </Link>
          </span>
        }
      >
        <div className="space-y-5">{content}</div>
        {dialogs}
      </Panel>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Ideas</h1>
          {!isLoading && summary && <p className="mt-0.5 text-[13px] text-text-secondary">{summary}</p>}
        </div>
        <div className="flex items-center gap-4">
          {expandToggle}
          <Button onClick={() => setNewOpen(true)}>+ new idea</Button>
        </div>
      </div>
      {content}
      {dialogs}
    </div>
  )
}

/**
 * Inbox → Validating → Paused → Go → Closed: label, count and a 2 px bar
 * (share of all ideas) per segment. Click filters; the active segment is
 * tinted and its bar runs full width. Scrolls sideways on narrow screens.
 */
function PipelineStrip({
  counts,
  total,
  filter,
  onFilter,
  flat,
}: {
  counts: Record<IdeaStatus, number>
  total: number
  filter: IdeaStatus | null
  onFilter: (s: IdeaStatus) => void
  flat?: boolean
}) {
  return (
    <div
      role="group"
      aria-label="pipeline"
      className={cn(
        "overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        flat ? "-mx-1 border-y border-border" : "rounded-lg border border-border bg-bg-panel shadow-[var(--shadow-panel)]",
      )}
    >
      <div className="flex min-w-max sm:min-w-0">
        {STRIP.map((s, i) => {
          const n = counts[s]
          const active = filter === s
          const share = total ? Math.round((n / total) * 100) : 0
          return (
            <button
              key={s}
              type="button"
              onClick={() => onFilter(s)}
              aria-pressed={active}
              title={active ? "click to clear the filter" : `show only: ${IDEA_STATUS_LABEL[s]}`}
              className={cn(
                "relative min-w-[96px] flex-1 px-4 pb-3.5 pt-3 text-left transition-colors duration-150",
                i > 0 && "border-l border-border",
                active ? "bg-accent-soft" : "hover:bg-bg-panel-hover",
              )}
            >
              {i > 0 && (
                <span
                  aria-hidden
                  className="absolute -left-[7px] top-1/2 -translate-y-1/2 bg-bg-panel px-px text-[11px] leading-none text-text-label"
                >
                  →
                </span>
              )}
              <span className="label block">{IDEA_STATUS_LABEL[s]}</span>
              <span
                className={cn(
                  "mt-0.5 block font-mono text-2xl font-semibold tabular-nums",
                  n === 0 ? "text-text-disabled" : "text-text",
                )}
              >
                {n}
              </span>
              <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2px]">
                <span
                  className={cn("block h-full transition-[width] duration-150", BAR[s])}
                  style={{ width: active ? "100%" : `${share}%` }}
                />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** One line: info dot + "Plan: <next_action>", date on the right; chevron shows the Status section. */
function PlanBanner() {
  const { data } = useIdeasOverview()
  const [open, setOpen] = useState(false)
  if (!data || (!data.next_action && !data.status_md)) return null
  return (
    <section aria-label="plan" className="rounded-lg border border-border bg-bg-panel px-4 py-2.5 shadow-[var(--shadow-panel)]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        disabled={!data.status_md}
        className="flex w-full items-center gap-2.5 text-left"
      >
        <StatusDot color="accent" className="shrink-0 !bg-info" />
        <span className="min-w-0 flex-1 truncate text-[13.5px] text-text">
          <span className="text-text-secondary">Plan:</span> {data.next_action ?? "see status"}
        </span>
        {data.updated && (
          <span className="hidden shrink-0 font-mono text-[12px] text-text-label sm:inline">
            {shortDate(data.updated)}
          </span>
        )}
        {data.status_md && (
          <ChevronRight
            aria-hidden
            className={cn("h-4 w-4 shrink-0 text-text-label transition-transform duration-150", open && "rotate-90")}
          />
        )}
      </button>
      {open && data.status_md && (
        <div className="animate-[fade-in_150ms_ease-out] border-t border-border pb-1 pt-3 mt-2.5">
          <KnowledgeMarkdown md={data.status_md} className="text-[13px] text-text-secondary" />
        </div>
      )}
    </section>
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

/** Heading in the Panel-title style (dot + label + count, hairline below). */
function BlockHeading({ dot, label, count }: { dot: "info" | "muted"; label: string; count?: number }) {
  return (
    <h2 className="flex items-center gap-2 border-b border-border pb-2 normal-case">
      <StatusDot color="muted" className={dot === "info" ? "!bg-info" : undefined} />
      <span className="label">{label}</span>
      {count !== undefined && <span className="font-mono text-[11px] text-text-label">{count}</span>}
    </h2>
  )
}

/** Every Validating idea as a card; clicking the card opens its MASTER.md below. */
function InFocus({
  ideas,
  open,
  onToggle,
  onStatus,
  onPromote,
}: {
  ideas: IdeaSummary[]
  open: Set<string>
  onToggle: (folder: string) => void
  onStatus: (idea: IdeaSummary, s: IdeaStatus) => void
  onPromote: (idea: IdeaSummary) => void
}) {
  return (
    <section aria-label="in focus" className="space-y-3">
      <BlockHeading dot="info" label="in focus" />
      <div className="space-y-3">
        {ideas.map((idea) => {
          const isOpen = open.has(idea.folder)
          const meta = [
            idea.added ? `added ${shortDate(idea.added)}` : null,
            idea.updated ? `updated ${shortDate(idea.updated)}` : null,
            `${idea.sections.length} ${idea.sections.length === 1 ? "section" : "sections"}`,
            `${idea.files.length} ${idea.files.length === 1 ? "file" : "files"}`,
          ].filter(Boolean)
          return (
            <article key={idea.folder} id={rowId(idea.folder)} className="panel scroll-mt-20 !p-0">
              <div
                role="button"
                tabIndex={0}
                aria-expanded={isOpen}
                onClick={() => onToggle(idea.folder)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault()
                    onToggle(idea.folder)
                  }
                }}
                className="cursor-pointer space-y-3 rounded-lg p-4 transition-colors duration-150 hover:bg-bg-panel-hover/60 sm:p-5"
              >
                <div className="flex items-center gap-2">
                  <span className="min-w-0 truncate text-[17px] font-medium text-text">{idea.name}</span>
                  <StatusChipPicker
                    value={idea.status}
                    options={IDEA_STATUS_META}
                    onChange={(s) => onStatus(idea, s)}
                    suffix={reasonSuffix}
                  />
                  <ChevronRight
                    aria-hidden
                    className={cn(
                      "ml-auto h-4 w-4 shrink-0 text-text-label transition-transform duration-150",
                      isOpen && "rotate-90",
                    )}
                  />
                </div>
                {idea.one_liner && <p className="text-[13.5px] text-text-secondary">{idea.one_liner}</p>}
                {idea.short_version && (
                  <MdSourceProvider source={ideaSource(idea.folder)}>
                    <div className="border-l-2 border-info/60 pl-3">
                      <KnowledgeMarkdown md={idea.short_version} className="text-[13.5px] leading-relaxed text-text" />
                    </div>
                  </MdSourceProvider>
                )}
                {idea.next_step && (
                  <p className="text-[13.5px] text-text">
                    <span className="label mr-2">next</span>
                    {idea.next_step}
                  </p>
                )}
                <p className="font-mono text-[12px] text-text-label">{meta.join(" · ")}</p>
                {idea.status === "go" && !idea.project_link && <PromoteLink onPromote={() => onPromote(idea)} />}
              </div>
              {isOpen && (
                <div className="animate-[fade-in_150ms_ease-out] border-t border-border px-4 pb-5 pt-3 sm:px-5">
                  <IdeaBody folder={idea.folder} />
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}

function PromoteLink({ onPromote }: { onPromote: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onPromote()
      }}
      className="text-[12.5px] text-success hover:underline"
    >
      create project…
    </button>
  )
}

function GroupBlock({
  group,
  count,
  closed,
  flat,
  renderRow,
  children,
}: {
  group: string
  count: number
  closed: IdeaSummary[]
  flat?: boolean
  renderRow: (idea: IdeaSummary) => ReactNode
  children: IdeaSummary[]
}) {
  const [showClosed, setShowClosed] = useState(false)
  const list = flat ? "divide-y divide-border" : "divide-y divide-border overflow-hidden rounded-lg border border-border bg-bg-panel shadow-[var(--shadow-panel)]"
  return (
    <section aria-label={`${group}, ${count} ideas`} className="space-y-2.5">
      <BlockHeading dot="muted" label={group} count={count} />
      {children.length > 0 && <div className={list}>{children.map(renderRow)}</div>}
      {closed.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowClosed((o) => !o)}
            aria-expanded={showClosed}
            className="flex items-center gap-1 text-[12.5px] text-text-label transition-colors duration-150 hover:text-text"
          >
            <ChevronRight className={cn("h-3.5 w-3.5 transition-transform duration-150", showClosed && "rotate-90")} />
            {closed.length} closed
          </button>
          {showClosed && <div className={list}>{closed.map(renderRow)}</div>}
        </div>
      )}
    </section>
  )
}

/**
 * One idea, one line on desktop: chevron · name · status chip · one-liner ·
 * date. Second line only for Validating / Inbox / Go ("Next · …") or a paused
 * idea with `waiting_for` ("after: …"). Mobile: name + chip + date, one-liner below.
 */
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
  const date = shortDate(idea.updated)
  const oneLiner = idea.one_liner || firstLine(idea.short_version)
  const showNext = ["validating", "inbox", "go"].includes(idea.status) && !!idea.next_step
  const after = idea.status === "paused" ? idea.waiting_for : null
  return (
    <div id={rowId(idea.folder)} className="scroll-mt-20">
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
          "cursor-pointer px-3 py-2.5 transition-colors duration-150 hover:bg-bg-panel-hover sm:px-4",
          open && "bg-bg-panel-hover/70",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <ChevronRight
            aria-hidden
            className={cn("h-4 w-4 shrink-0 text-text-label transition-transform duration-150", open && "rotate-90")}
          />
          <span
            className={cn(
              "min-w-0 truncate text-[15px] font-medium sm:max-w-[40%] sm:shrink-0",
              idea.status === "paused" && "text-text-secondary",
              idea.status === "closed" && "text-text-label line-through",
              idea.status !== "paused" && idea.status !== "closed" && "text-text",
            )}
          >
            {idea.name}
          </span>
          <StatusChipPicker value={idea.status} options={IDEA_STATUS_META} onChange={onStatus} suffix={reasonSuffix} />
          {oneLiner && (
            <span className="hidden min-w-0 flex-1 truncate text-[13.5px] text-text-secondary sm:block">{oneLiner}</span>
          )}
          {idea.project_link && (
            <Link
              to={idea.project_link.to}
              onClick={(e) => e.stopPropagation()}
              className="hidden shrink-0 text-[12.5px] text-success hover:underline sm:inline"
            >
              project →
            </Link>
          )}
          {idea.status === "go" && !idea.project_link && (
            <span className="hidden shrink-0 sm:inline">
              <PromoteLink onPromote={onPromote} />
            </span>
          )}
          {date && <span className="ml-auto shrink-0 pl-2 font-mono text-[12px] text-text-label">{date}</span>}
        </div>
        {oneLiner && (
          <p className="mt-0.5 line-clamp-2 pl-6 text-[13px] text-text-secondary sm:hidden">{oneLiner}</p>
        )}
        {showNext && (
          <p className="mt-0.5 truncate pl-6 text-[12.5px] text-text-label">
            <span className="mr-1.5 font-medium">Next</span>· {idea.next_step}
          </p>
        )}
        {after && <p className="mt-0.5 truncate pl-6 text-[12.5px] text-text-label">after: {after}</p>}
      </div>
      {open && (
        <div className="animate-[fade-in_150ms_ease-out] border-t border-border px-4 pb-5 pt-3">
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

/** `2026-12-11 - Concept and origin` → title "Concept and origin", date "2026-12-11". */
function splitDatedTitle(title: string): { title: string; date: string | null } {
  const m = title.match(/^(\d{4}-\d{2}-\d{2})\s*[-–—:]\s*(.+)$/)
  return m ? { title: m[2].trim(), date: m[1] } : { title, date: null }
}

/** Status lines under `## Decision`: `- 2026-12-11 - Paused: reason` (also `Project: [[…]]`). */
const HISTORY_RE = /^\s*-\s*(\d{4}-\d{2}-\d{2})\s*-\s*(Validating|Inbox|Paused|Go|Closed|Project):\s*(.*)$/

interface HistoryEntry {
  date: string
  status: IdeaStatus | "project"
  text: string
}

/** Pull the dated status lines out of `## Decision`; the rest stays as the section text. */
function splitDecision(md: string): { rest: string; history: HistoryEntry[] } {
  const history: HistoryEntry[] = []
  const rest: string[] = []
  for (const line of md.split(/\r?\n/)) {
    const m = line.match(HISTORY_RE)
    if (m) history.push({ date: m[1], status: m[2].toLowerCase() as HistoryEntry["status"], text: m[3].trim() })
    else rest.push(line)
  }
  return { rest: rest.join("\n").trim(), history }
}

/** The expanded idea: MASTER.md sections (deep-note renderer), files, then the status history. */
function IdeaBody({ folder }: { folder: string }) {
  const { data, isLoading, isError } = useIdeaDetail(folder)
  const source = useMemo<MdSource>(() => ideaSource(folder), [folder])
  const prefix = `idea-${slugify(folder)}`
  const { sections, dates, history } = useMemo(() => {
    const raw = data?.sections ?? []
    // Old MASTERs: "## TL;DR" plays the short version (unless there is one).
    const hasShort = raw.some((s) => s.title.trim().toLowerCase() === "short version")
    const dates: Record<string, string> = {}
    let history: HistoryEntry[] = []
    const out: KnowledgeSection[] = []
    raw.forEach((s, i) => {
      const { title, date } = splitDatedTitle(
        !hasShort && /^tl;?dr$/i.test(s.title.trim()) ? "Short version" : s.title,
      )
      let md = s.md
      if (title.toLowerCase() === "decision") {
        const split = splitDecision(md)
        history = split.history
        md = split.rest
        if (!md) return // only status lines: shown as the history below
      }
      const slug = `${prefix}-${i}-${slugify(title)}`
      if (date) dates[`deep-${slug}`] = date
      out.push({ title, md, slug })
    })
    return { sections: out, dates, history }
  }, [data, prefix])
  const blocks = useMemo(() => buildBlocks(sections), [sections])
  const filesId = `${prefix}-files`
  const historyId = `${prefix}-history`
  const nav = useMemo<NavItem[]>(() => {
    const items = blocks.map((b) => ({ id: b.id, label: b.kind === "pair" ? "Right / wrong" : b.s.title }))
    if (data?.files.length) items.push({ id: filesId, label: "Files" })
    if (history.length) items.push({ id: historyId, label: "History" })
    return items
  }, [blocks, data?.files.length, filesId, history.length, historyId])

  if (isLoading) return <Skeleton className="h-40" />
  if (isError || !data) return <p className="text-sm text-danger">could not load this idea.</p>

  const aside = (id: string) => (dates[id] ? dayMonth(dates[id]) : undefined)

  return (
    <MdSourceProvider source={source}>
      <article className="space-y-5">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 font-mono text-[12px] text-text-label">
          {data.added && <span>added {ddmmyyyy(data.added)}</span>}
          {data.added && <span aria-hidden>·</span>}
          <button
            type="button"
            onClick={() => void openInOs(data.master_path)}
            className="inline-flex items-center gap-1 transition-colors duration-150 hover:text-accent"
          >
            <FileText className="h-3 w-3" /> Open MASTER.md
          </button>
          {data.project_link && (
            <>
              <span aria-hidden>·</span>
              <Link to={data.project_link.to} className="inline-flex items-center gap-1 text-success hover:underline">
                Project: {data.project_link.name} <ArrowRight className="h-3 w-3" />
              </Link>
            </>
          )}
          {data.status_raw && data.status_raw.toLowerCase() !== data.status && (
            <>
              <span aria-hidden>·</span>
              <span>status: {data.status_raw}</span>
            </>
          )}
        </div>

        {!data.has_master ? (
          <p className="text-sm text-text-label">this folder has no MASTER.md yet.</p>
        ) : blocks.length === 0 ? (
          <p className="text-sm text-text-label">MASTER.md has no sections yet.</p>
        ) : (
          <>
            {nav.length > 1 && <SectionNav items={nav} variant="tabs" />}
            {blocks.map((b) => {
              switch (b.kind) {
                case "short":
                  return b.s.md ? (
                    <ShortVersion key={b.id} id={b.id} md={b.s.md} />
                  ) : (
                    <Section key={b.id} id={b.id} title={b.s.title} aside={aside(b.id)}>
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
                    <Section key={b.id} id={b.id} title={b.s.title} aside={aside(b.id)}>
                      <Timeline md={b.s.md} />
                    </Section>
                  )
                default:
                  return (
                    <Section key={b.id} id={b.id} title={b.s.title} aside={aside(b.id)}>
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

        {history.length > 0 && (
          <Section id={historyId} title="History" collapsible={false}>
            <ol className="space-y-1.5">
              {history.map((h, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                  <span className="w-14 shrink-0 font-mono text-[12px] text-text-label">{dayMonth(h.date)}</span>
                  {h.status === "project" ? (
                    <span className="text-text-secondary">Project</span>
                  ) : (
                    <StatusChip meta={IDEA_STATUS_META[h.status]} className="!px-0" />
                  )}
                  <span className="min-w-0 flex-1 text-text-secondary">
                    {h.status === "project" ? <KnowledgeMarkdown md={h.text} className="inline [&_p]:inline" /> : h.text}
                  </span>
                </li>
              ))}
            </ol>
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
