import { Tag } from "@/components/ui/tag"
import { cn } from "@/lib/utils"

/** Whole days from today (local time) to an ISO date; negative = overdue. */
export function daysUntil(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number)
  const target = new Date(y, m - 1, d)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((target.getTime() - today.getTime()) / 86_400_000)
}

/** "2026-12-03" → "Thu 03.12.2026". */
export function fullDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number)
  const wd = new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "short" })
  return `${wd} ${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")}.${y}`
}

/**
 * Compact due value for the card's right column: `today`, `5d`, `2d over`.
 * Overdue = red, ≤ 3 days = amber; the full date is in the tooltip.
 */
export function CompactDue({ due, done }: { due: string | null; done: boolean }) {
  if (!due) return null
  const days = daysUntil(due)
  const text = days === 0 ? "today" : days < 0 ? `${-days}d over` : `${days}d`
  return (
    <span
      title={`due ${fullDate(due)}`}
      className={cn(
        "whitespace-nowrap font-mono text-xs tabular-nums",
        done ? "text-text-label" : days < 0 ? "font-semibold text-danger" : days <= 3 ? "text-warning" : "text-text-secondary",
      )}
    >
      {text}
    </span>
  )
}

/** Due-date pill: overdue = danger (wine), ≤ `soonDays` (default 7) = warning (camel). */
export function DueTag({ due, done, soonDays = 7 }: { due: string | null; done: boolean; soonDays?: number }) {
  if (!due) return null
  const days = daysUntil(due)
  const rel = days === 0 ? "today" : days < 0 ? `${-days}d overdue` : `in ${days}d`
  const variant = done ? "muted" : days < 0 ? "danger" : days <= soonDays ? "warning" : "muted"
  return (
    <Tag variant={variant} className="font-mono normal-case tracking-normal">
      {rel} · {due}
    </Tag>
  )
}
