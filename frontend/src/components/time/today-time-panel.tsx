import { Link } from "react-router-dom"
import { Play } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { Skeleton } from "@/components/ui/skeleton"
import { ModePill } from "@/components/time/now-bar"
import {
  fmtClock,
  fmtHours,
  projectIdOf,
  projectName,
  useActiveTimer,
  useLiveSeconds,
  useStartTimer,
  useTimeGoals,
  useTimeKpis,
  useTimeSettings,
  useTimeSessions,
} from "@/hooks/useTime"
import { GoalBar } from "@/components/time/goal-bar"

/**
 * Today tile: today / this week / Forward %, the running timer (or the last
 * project worked on with "Start again"), and the three projects furthest below
 * their weekly target.
 */
export function TodayTimePanel() {
  const kpis = useTimeKpis()
  const settings = useTimeSettings()
  const goals = useTimeGoals()
  const sessions = useTimeSessions()
  const timer = useActiveTimer()
  const start = useStartTimer()
  const active = timer.data?.active ?? null
  const seconds = useLiveSeconds(active, timer.dataUpdatedAt)
  const last = sessions.data?.sessions[0]
  // Furthest behind pace this week: expected-by-now minus actual (not the absolute gap).
  const behind = (goals.data?.week.items ?? [])
    .filter((t) => t.status === "behind")
    .sort((a, b) => b.behind_h - a.behind_h)
    .slice(0, 3)
  const colorOf = (p: string) => settings.data?.project_meta[p]?.color
  const k = kpis.data

  return (
    <Panel title="time" statusDotColor={active ? "accent" : "muted"} meta={<Link to="/time" className="hover:text-text">time →</Link>}>
      {kpis.isLoading || !k ? (
        <Skeleton className="h-20" />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-text">
            Today <span className="font-mono font-semibold tabular-nums">{fmtHours(k.today_h)}</span>
            <span className="text-text-label"> · </span>
            this week <span className="font-mono font-semibold tabular-nums">{fmtHours(k.week.hours)}</span>
            <span className="font-mono text-text-label"> / {+k.goals.weekly_total_effective_h.toFixed(1)} h</span>
            <span className="text-text-label"> · </span>
            Forward <span className="font-mono font-semibold tabular-nums">{k.week.forward_pct === null ? "–" : `${Math.round(k.week.forward_pct)} %`}</span>
            <span className="font-mono text-text-label"> / {Math.round(k.goals.forward_pct_target)} %</span>
          </p>

          {active ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-accent/40 bg-accent-soft px-3 py-2 text-sm">
              <span className="h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden />
              <Link to={`/projects/${projectIdOf(active.project) ?? ""}`} className="font-medium text-text hover:underline">
                {projectName(active.project)}
              </Link>
              <ModePill mode={active.mode} />
              <span className="ml-auto font-mono tabular-nums text-text">{fmtClock(seconds)}</span>
            </div>
          ) : last ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-text-secondary">Last:</span>
              <span className="text-text">{projectName(last.project)}</span>
              <ModePill mode={last.mode} />
              <button
                type="button"
                onClick={() => start.mutate({ project: last.project, mode: last.mode })}
                disabled={start.isPending}
                className="ml-auto inline-flex items-center gap-1 rounded-sm border border-border px-2 py-0.5 text-xs text-text hover:border-border-focus"
              >
                <Play className="h-3 w-3" /> Start again
              </button>
            </div>
          ) : (
            <p className="text-xs text-text-label">No timer yet — start one on a project page.</p>
          )}

          {behind.length > 0 && (
            <div>
              <span className="label">furthest behind pace this week</span>
              <ul className="mt-1 space-y-1">
                {behind.map((t) => (
                  <li key={t.project} className="grid grid-cols-[minmax(0,1fr)_10rem] items-center gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorOf(t.project) }} />
                      <Link to={`/projects/${projectIdOf(t.project) ?? ""}`} className="truncate text-text hover:underline">
                        {projectName(t.project)}
                      </Link>
                    </span>
                    <GoalBar actual={t.actual_h} goal={t.target_h} status={t.status} expected={t.expected_h} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Panel>
  )
}
