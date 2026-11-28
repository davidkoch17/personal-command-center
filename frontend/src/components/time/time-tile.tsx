import { Link } from "react-router-dom"
import { ArrowRight } from "lucide-react"
import { h1 } from "@/components/time/goal-bar"
import { cn } from "@/lib/utils"
import {
  fmtHours,
  fmtShortClock,
  projectName,
  useActiveTimer,
  useLiveSeconds,
  useTimeKpis,
  useTimeSummary,
} from "@/hooks/useTime"

/**
 * Fifth tile on /projects: this week's hours (large), this month's below, a thin
 * bar of this week split by project colour, and the running timer. A link to
 * /time, not a filter.
 */
export function TimeTile() {
  const kpis = useTimeKpis()
  const k = kpis.data
  const week = useTimeSummary("week")
  const timer = useActiveTimer()
  const active = timer.data?.active ?? null
  const seconds = useLiveSeconds(active, timer.dataUpdatedAt)
  const meta = week.data?.project_meta ?? {}
  const parts = (week.data?.per_project ?? []).filter((p) => p.hours > 0)
  const total = parts.reduce((n, p) => n + p.hours, 0)

  return (
    <Link
      to="/time"
      className="panel group flex flex-col gap-1 text-left transition-colors hover:border-border-focus hover:bg-bg-panel-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      title="open time tracking"
    >
      <span className="label flex items-center justify-between">
        Time
        <ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
      <span className="text-lg font-semibold tabular-nums text-text">
        {!k ? "…" : h1(k.week.hours)}
        {k && <span className="text-sm font-normal text-text-label"> / {h1(k.goals.weekly_total_effective_h)} h</span>}
        <span className="ml-1 text-[11px] font-normal text-text-label">this week</span>
      </span>
      {k && (
        <span className="text-[11px] tabular-nums text-text-label">
          {h1(k.month.hours)} / {h1(k.goals.monthly_total_effective_h)} h this month
          <span> · Forward </span>
          <span className={cn(k.week.forward_pct !== null && (k.week.forward_pct >= k.goals.forward_pct_target ? "text-success" : "text-warning"))}>
            {k.week.forward_pct === null ? "–" : `${Math.round(k.week.forward_pct)} %`}
          </span>
          <span> / {Math.round(k.goals.forward_pct_target)} %</span>
        </span>
      )}
      <span className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-border" aria-label="this week by project">
        {total > 0 &&
          parts.map((p) => (
            <span
              key={p.project}
              title={`${projectName(p.project)} ${fmtHours(p.hours)}`}
              style={{ width: `${(p.hours / total) * 100}%`, background: meta[p.project]?.color ?? "#999" }}
            />
          ))}
      </span>
      {active && (
        <span className="mt-0.5 truncate text-[11px] text-accent">
          Now: {projectName(active.project)} <span className="font-mono tabular-nums">{fmtShortClock(seconds)}</span>
        </span>
      )}
    </Link>
  )
}
