import { cn } from "@/lib/utils"
import type { GoalStatus } from "@/hooks/useTime"

/** Bar / text colour per goal status: green reached, amber behind pace, accent on track, grey no goal. */
export const GOAL_TONE: Record<GoalStatus, { bar: string; text: string; label: string }> = {
  reached: { bar: "bg-success", text: "text-success", label: "reached" },
  behind: { bar: "bg-warning", text: "text-warning", label: "behind pace" },
  on_track: { bar: "bg-accent", text: "text-text-secondary", label: "on track" },
  none: { bar: "bg-text-label/50", text: "text-text-label", label: "no goal" },
}

/** Hours with at most one decimal, no trailing ".0" ("3.5", "5", "21.5"). */
export function h1(v: number): string {
  return String(+v.toFixed(1))
}

/**
 * Mini progress bar "actual / goal". Goal 0 = no goal: no bar, just the hours.
 * The tick marks the expected position (goal × share of the period elapsed).
 */
export function GoalBar({
  actual,
  goal,
  status,
  expected,
  className,
}: {
  actual: number
  goal: number
  status: GoalStatus
  expected?: number
  className?: string
}) {
  const tone = GOAL_TONE[status]
  if (goal <= 0) {
    return (
      <span className={cn("font-mono text-xs tabular-nums text-text-label", className)}>
        {actual > 0 ? `${h1(actual)} h` : "–"}
      </span>
    )
  }
  const pct = Math.min(100, (actual / goal) * 100)
  const mark = expected !== undefined ? Math.min(100, (expected / goal) * 100) : null
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)} title={`${tone.label}${expected !== undefined ? ` · pace ${h1(expected)} h` : ""}`}>
      <span className="relative h-1.5 min-w-[3rem] flex-1 overflow-hidden rounded-full bg-border">
        <span className={cn("block h-full rounded-full", tone.bar)} style={{ width: `${pct}%` }} />
        {mark !== null && mark > 0 && mark < 100 && (
          <span className="absolute top-0 h-full w-px bg-text-secondary/60" style={{ left: `${mark}%` }} aria-hidden />
        )}
      </span>
      <span className={cn("shrink-0 font-mono text-xs tabular-nums", tone.text)}>
        {h1(actual)} / {h1(goal)} h
      </span>
    </span>
  )
}
