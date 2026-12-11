import type { ReactNode } from "react"
import { Link } from "react-router-dom"
import { AlarmClock, Hourglass, MessageSquare } from "lucide-react"
import { PROJECT_STATUS_META, StatusChip, StatusChipPicker } from "@/components/ui/status-chip"
import { getSeenHandover, setSeenHandover } from "@/hooks/useHandover"
import { fmtHours, fmtShortClock, useActiveTimer, useLiveSeconds } from "@/hooks/useTime"
import { InlineMd } from "@/components/ui/inline-markdown"
import { cn } from "@/lib/utils"
import { ddmm, type OverviewStatus, type ProjectOverviewCard } from "@/hooks/useProjectOverview"

/** Status chip for an `_overview.md` status (active / waiting / paused / done). */
export function OverviewStatusTag({ status }: { status: OverviewStatus | null }) {
  return <StatusChip meta={status ? PROJECT_STATUS_META[status] : undefined} />
}

/** Quiet "Review due" / "Stale" notes (icon + sentence case, no box), same family as the status chip. */
export function AttentionBadges({ card }: { card: Pick<ProjectOverviewCard, "stale" | "review_due" | "review_by"> }) {
  return (
    <>
      {card.review_due && (
        <span
          title={`review_by ${card.review_by}`}
          className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] leading-5 text-danger"
        >
          <AlarmClock aria-hidden className="h-[14px] w-[14px]" />
          Review due
        </span>
      )}
      {card.stale && (
        <span
          title="no activity and no file change for more than 21 days"
          className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] leading-5 text-warning"
        >
          <Hourglass aria-hidden className="h-[14px] w-[14px]" />
          Stale
        </span>
      )}
    </>
  )
}

/**
 * Status chip that is also a dropdown (card + project page header). Picking a
 * status writes `status` in the `_overview.md` frontmatter via the API.
 */
export function StatusPicker({
  status,
  onChange,
  className,
}: {
  status: OverviewStatus | null
  onChange: (s: OverviewStatus) => void
  className?: string
}) {
  return (
    <StatusChipPicker<OverviewStatus>
      value={status}
      options={PROJECT_STATUS_META}
      onChange={onChange}
      className={className}
    />
  )
}

/**
 * True when the newest `_handover.md` entry differs from the one last seen on
 * the project page. A project never seen in this browser starts as "seen", so
 * the badge only marks entries that arrive after that.
 */
function hasNewHandover(card: ProjectOverviewCard): boolean {
  const latest = card.handover_latest?.key
  if (!latest) return false
  const seen = getSeenHandover(card.id)
  if (seen === null) {
    setSeenHandover(card.id, latest)
    return false
  }
  return seen !== latest
}

/**
 * One project card on the /projects grid. The whole card opens the project
 * page (stretched link on the name); only the status pill and the drag handle
 * sit above that link and keep their own behaviour.
 */
export function ProjectOverviewCardView({
  card,
  handle,
  onStatusChange,
}: {
  card: ProjectOverviewCard
  handle?: ReactNode
  onStatusChange?: (s: OverviewStatus) => void
}) {
  const newHandover = hasNewHandover(card)
  const timer = useActiveTimer()
  const active = timer.data?.active ?? null
  const live = !!active && active.project === card.folder
  const seconds = useLiveSeconds(live ? active : null, timer.dataUpdatedAt)
  return (
    <div
      className={cn(
        "panel panel-hover group relative flex h-full flex-col gap-3 transition-colors focus-within:border-border-focus",
        card.review_due && "border-danger/40",
        live && "outline outline-2 outline-offset-0 outline-accent",
      )}
    >
      {live && (
        <span className="absolute -top-2.5 right-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-bg-panel px-2 py-0.5 text-[11px] font-medium text-accent shadow-sm">
          <span className={cn("h-1.5 w-1.5 rounded-full bg-accent", !active?.paused && "animate-pulse")} />
          Live · <span className="font-mono tabular-nums">{fmtShortClock(seconds)}</span>
        </span>
      )}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-1">
          {handle && <div className="relative z-10 -ml-1">{handle}</div>}
          <Link
            to={`/projects/${card.id}`}
            className="min-w-0 text-sm font-medium text-text after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:outline-none"
          >
            {card.name}
          </Link>
        </div>
        <div className="relative z-10 shrink-0">
          {onStatusChange ? (
            <StatusPicker status={card.status} onChange={onStatusChange} />
          ) : (
            <OverviewStatusTag status={card.status} />
          )}
        </div>
      </div>
      {card.next_action ? (
        <p className="line-clamp-3 text-sm text-text-secondary">
          <span className="label mr-1.5">next</span>
          <InlineMd text={card.next_action} />
        </p>
      ) : (
        <p className="text-sm text-text-label">no next action set</p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 font-mono text-xs text-text-secondary">
        <span title="from todos.json">
          {card.todo_open ?? 0} to-dos · {card.todo_session ?? 0} this weekend · {card.todo_waiting ?? 0} waiting
          {card.todo_later ? ` · ${card.todo_later} later` : ""}
        </span>
        <span title="tracked time (time_log.json)">{fmtHours(card.time_week_h ?? 0)} this week</span>
        <span className="ml-auto text-text-label">last {ddmm(card.last_touch)}</span>
        {!card.exists && <span className="text-warning">no _overview.md</span>}
      </div>
      {(card.stale || card.review_due || newHandover) && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {newHandover && (
            <span
              title={card.handover_latest?.heading}
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] leading-5 text-accent"
            >
              <MessageSquare aria-hidden className="h-[14px] w-[14px]" />
              New handover
            </span>
          )}
          <AttentionBadges card={card} />
        </div>
      )}
    </div>
  )
}