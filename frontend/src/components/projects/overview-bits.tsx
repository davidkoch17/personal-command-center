import { Link } from "react-router-dom"
import { AlarmClock, Hourglass, MessageSquare } from "lucide-react"
import { getSeenHandover, setSeenHandover } from "@/hooks/useHandover"
import { Tag } from "@/components/ui/tag"
import { StatusDot, type StatusColor } from "@/components/ui/status-dot"
import { InlineMd } from "@/components/ui/inline-markdown"
import { cn } from "@/lib/utils"
import { ddmm, type OverviewStatus, type ProjectOverviewCard } from "@/hooks/useProjectOverview"

const STATUS_META: Record<OverviewStatus, { color: StatusColor; label: string }> = {
  active: { color: "success", label: "active" },
  waiting: { color: "warning", label: "waiting" },
  paused: { color: "muted", label: "paused" },
  done: { color: "accent", label: "done" },
}

/** Status pill for an `_overview.md` status (active / waiting / paused / done). */
export function OverviewStatusTag({ status }: { status: OverviewStatus | null }) {
  const meta = status ? STATUS_META[status] : undefined
  const color = meta?.color ?? "muted"
  return (
    <Tag variant={color === "muted" ? "muted" : (color as "success" | "warning" | "accent")}>
      <StatusDot color={color} />
      {meta?.label ?? status ?? "no status"}
    </Tag>
  )
}

/** Small "stale" / "review due" badges. */
export function AttentionBadges({ card }: { card: Pick<ProjectOverviewCard, "stale" | "review_due" | "review_by"> }) {
  return (
    <>
      {card.review_due && (
        <Tag variant="danger" title={`review_by ${card.review_by}`}>
          <AlarmClock className="h-3 w-3" />
          review due
        </Tag>
      )}
      {card.stale && (
        <Tag variant="warning" title="no activity and no file change for more than 21 days">
          <Hourglass className="h-3 w-3" />
          stale
        </Tag>
      )}
    </>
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

/** One project card on the /projects grid. */
export function ProjectOverviewCardView({ card }: { card: ProjectOverviewCard }) {
  const newHandover = hasNewHandover(card)
  return (
    <Link
      to={`/projects/${card.id}`}
      className={cn(
        "panel panel-hover flex flex-col gap-3 transition-colors",
        card.review_due && "border-danger/40",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium text-text">{card.name}</span>
        <OverviewStatusTag status={card.status} />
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
        <span title="to-dos in todos.json">
          {card.todo_open ?? 0} open · {card.todo_session ?? 0} this weekend
        </span>
        <span title="checkboxes in _overview.md" className="text-text-label">
          {card.open_count} items · {card.waiting_count} waiting
        </span>
        <span>last {ddmm(card.last_touch)}</span>
        {!card.exists && <span className="text-warning">no _overview.md</span>}
      </div>
      {(card.stale || card.review_due || newHandover) && (
        <div className="flex flex-wrap gap-1.5">
          {newHandover && (
            <Tag variant="accent" title={card.handover_latest?.heading}>
              <MessageSquare className="h-3 w-3" />
              new handover
            </Tag>
          )}
          <AttentionBadges card={card} />
        </div>
      )}
    </Link>
  )
}
