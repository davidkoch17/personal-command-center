import { Link } from "react-router-dom"
import { ArrowRight } from "lucide-react"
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
        {kpis.isLoading ? "…" : fmtHours(kpis.data?.week.hours ?? 0)}
        <span className="ml-1 text-[11px] font-normal text-text-label">this week</span>
      </span>
      <span className="text-[11px] text-text-label">{kpis.isLoading ? "" : `${fmtHours(kpis.data?.month.hours ?? 0, 0)} this month`}</span>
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
