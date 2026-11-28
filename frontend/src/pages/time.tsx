import { useMemo, useState, type ReactNode } from "react"
import { ChevronLeft, ChevronRight, Settings2 } from "lucide-react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { Panel } from "@/components/ui/panel"
import { Button } from "@/components/ui/button"
import { Toggle } from "@/components/ui/toggle"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { AXIS_PROPS, CHART_COLORS, GRID_PROPS } from "@/components/charts/theme"
import { SessionsTable } from "@/components/time/sessions-table"
import { TimeSettingsDialog } from "@/components/time/settings-dialog"
import {
  fmtHours,
  projectName,
  useTimeKpis,
  useTimeSettings,
  useTimeSummary,
  type KpiBlock,
  type TimeRange,
} from "@/hooks/useTime"
import { cn } from "@/lib/utils"

const RANGE_LABEL: Record<TimeRange, string> = { week: "Week", month: "Month", year: "Year", all: "All" }
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const ddmm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`

/** Move the reference date one range unit back / forward. */
function shift(ref: string, range: TimeRange, dir: -1 | 1): string {
  const d = new Date(`${ref}T12:00:00`)
  if (range === "week") d.setDate(d.getDate() + 7 * dir)
  if (range === "month") d.setMonth(d.getMonth() + dir, 1)
  if (range === "year") d.setFullYear(d.getFullYear() + dir)
  return isoDay(d)
}

function rangeLabel(range: TimeRange, from: string | null, to: string | null, ref: string): string {
  if (range === "all") return "All time"
  if (range === "week" && from && to) return `${ddmm(from)}–${ddmm(to)}${to.slice(0, 4)}`
  const d = new Date(`${ref}T12:00:00`)
  if (range === "month") return d.toLocaleDateString("en-GB", { month: "long", year: "numeric" })
  return String(d.getFullYear())
}

/** ▲ / ▼ change line. */
function Delta({ now, prev, unit, label }: { now: number | null; prev: number | null; unit: string; label: string }) {
  if (now === null || prev === null) return <span className="text-text-label">– vs. {label}</span>
  const d = now - prev
  if (Math.abs(d) < 0.05) return <span className="text-text-label">= vs. {label}</span>
  return (
    <span className={d > 0 ? "text-success" : "text-danger"}>
      {d > 0 ? "▲" : "▼"} {Math.abs(d).toFixed(1)}
      {unit} vs. {label}
    </span>
  )
}

function KpiCard({ title, help, week, month }: { title: string; help?: string; week: ReactNode; month: ReactNode }) {
  return (
    <div className="panel flex flex-col gap-1.5">
      <span className="label">{title}</span>
      <div className="text-2xl font-semibold tabular-nums text-text">{week}</div>
      <div className="text-sm text-text-secondary">{month}</div>
      {help && <p className="mt-1 text-[11px] text-text-label">{help}</p>}
    </div>
  )
}

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v)} %`)
const top = (b: KpiBlock) => (b.top_project ? `${projectName(b.top_project.project)} · ${fmtHours(b.top_project.hours)}` : "–")

/**
 * /time — where the time goes: per project, and how much of it is Forward
 * (learning, getting better, real project work) vs. Admin. KPI row always
 * shows this week and this month; the charts have their own range switch.
 */
export function TimePage() {
  const kpis = useTimeKpis()
  const settings = useTimeSettings()
  const [range, setRange] = useState<TimeRange>("week")
  const [ref, setRef] = useState(() => isoDay(new Date()))
  const { data: s, isLoading } = useTimeSummary(range, ref)
  const week = useTimeSummary("week")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const meta = settings.data?.project_meta ?? s?.project_meta ?? {}
  const projects = Object.keys(meta)
  const color = (p: string) => meta[p]?.color ?? "#999"

  const weekly = useMemo(() => {
    const rows = s?.series.weekly_by_project ?? []
    const used = new Set<string>()
    rows.forEach((r) => Object.keys(r.projects).forEach((p) => used.add(p)))
    return {
      keys: projects.filter((p) => used.has(p)).concat([...used].filter((p) => !projects.includes(p))),
      data: rows.map((r) => ({ week: ddmm(r.week_start), ...r.projects })),
    }
  }, [s, projects])

  const k = kpis.data
  const heat = s?.series.heatmap ?? []
  const heatMax = Math.max(0, ...heat.flat())

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="page-title">time</h1>
        <Button variant="secondary" size="sm" onClick={() => setSettingsOpen(true)}>
          <Settings2 className="mr-1.5 h-3.5 w-3.5" /> Settings
        </Button>
      </div>

      {/* KPI row: always this week and this month */}
      {kpis.isLoading || !k ? (
        <Skeleton className="h-32" />
      ) : (
        <div className="grid gap-3 md:grid-cols-3">
          <KpiCard
            title="Time spent"
            week={
              <>
                {fmtHours(k.week.hours)} <span className="text-sm font-normal text-text-label">this week</span>
              </>
            }
            month={
              <span className="flex flex-col">
                <span>{fmtHours(k.month.hours)} this month</span>
                <span className="text-xs">
                  <Delta now={k.week.hours} prev={k.prev_week.hours} unit=" h" label="last week" /> ·{" "}
                  <Delta now={k.month.hours} prev={k.prev_month.hours} unit=" h" label="last month" />
                </span>
              </span>
            }
          />
          <KpiCard
            title="Forward %"
            help="Learning, getting better, real project work. Excludes admin."
            week={
              <>
                {pct(k.week.forward_pct)} <span className="text-sm font-normal text-text-label">this week</span>
              </>
            }
            month={
              <span className="flex flex-col">
                <span>{pct(k.month.forward_pct)} this month</span>
                <span className="text-xs">
                  <Delta now={k.week.forward_pct} prev={k.prev_week.forward_pct} unit=" pp" label="last week" /> ·{" "}
                  <Delta now={k.month.forward_pct} prev={k.prev_month.forward_pct} unit=" pp" label="last month" />
                </span>
              </span>
            }
          />
          <KpiCard
            title="Top project"
            week={<span className="text-lg">{top(k.week)} <span className="text-sm font-normal text-text-label">this week</span></span>}
            month={`${top(k.month)} this month`}
          />
        </div>
      )}

      {/* Target vs. actual, this week */}
      <Panel title="target vs. actual · this week" meta={week.data ? `${week.data.targets.days_left} day(s) left` : undefined}>
        {!week.data ? (
          <Skeleton className="h-24" />
        ) : week.data.targets.items.filter((t) => t.target_h > 0).length === 0 ? (
          <EmptyState message="no weekly targets set — add them in Settings" />
        ) : (
          <ul className="space-y-2">
            {week.data.targets.items
              .filter((t) => t.target_h > 0)
              .map((t) => {
                const share = Math.min(100, (t.actual_h / t.target_h) * 100)
                const behind = !t.reached && share < 50 && week.data!.targets.days_left < 2
                return (
                  <li key={t.project} className="grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-1.5 truncate text-text">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color(t.project) }} />
                      {projectName(t.project)}
                    </span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-border">
                      <span
                        className={cn("block h-full rounded-full", t.reached ? "bg-success" : behind ? "bg-warning" : "bg-accent")}
                        style={{ width: `${share}%` }}
                      />
                    </span>
                    <span className={cn("w-28 text-right font-mono text-xs tabular-nums", t.reached ? "text-success" : behind ? "text-warning" : "text-text-secondary")}>
                      {t.actual_h.toFixed(1)} / {t.target_h} h
                    </span>
                  </li>
                )
              })}
          </ul>
        )}
      </Panel>

      {/* Charts with their own range switch */}
      <div className="flex flex-wrap items-center gap-2">
        <Toggle<TimeRange>
          value={range}
          onChange={(r) => {
            setRange(r)
            setRef(isoDay(new Date()))
          }}
          options={(Object.keys(RANGE_LABEL) as TimeRange[]).map((r) => ({ value: r, label: RANGE_LABEL[r] }))}
        />
        <button
          type="button"
          onClick={() => setRef((r) => shift(r, range, -1))}
          disabled={range === "all"}
          aria-label="previous"
          className="rounded-sm border border-border p-1 text-text-secondary hover:text-text disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setRef((r) => shift(r, range, 1))}
          disabled={range === "all"}
          aria-label="next"
          className="rounded-sm border border-border p-1 text-text-secondary hover:text-text disabled:opacity-40"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <span className="text-sm text-text">{s ? rangeLabel(range, s.from, s.to, ref) : ""}</span>
        {s && (
          <span className="ml-auto text-xs text-text-secondary">
            {fmtHours(s.total_h)} · Forward {pct(s.forward_pct)} · {s.avg_h_per_active_day.toFixed(1)} h per active day
          </span>
        )}
      </div>

      {isLoading || !s ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="hours per week by project" meta="last 12 weeks">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={weekly.data} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
                <CartesianGrid {...GRID_PROPS} />
                <XAxis dataKey="week" {...AXIS_PROPS} interval={1} />
                <YAxis {...AXIS_PROPS} width={40} allowDecimals tickFormatter={(v: number) => `${+v.toFixed(1)} h`} />
                <Tooltip
                  cursor={{ fill: "rgb(var(--color-bg-panel-hover))" }}
                  formatter={(v: number, name: string) => [fmtHours(v), projectName(name)]}
                  contentStyle={{ fontSize: 12 }}
                />
                {weekly.keys.map((p) => (
                  <Bar key={p} dataKey={p} stackId="h" fill={color(p)} isAnimationActive={false} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </Panel>

          <Panel title="forward % per week" meta="last 12 weeks">
            <ResponsiveContainer width="100%" height={240}>
              <LineChart
                data={s.series.forward_pct_weekly.map((w) => ({ week: ddmm(w.week_start), pct: w.forward_pct, hours: w.hours }))}
                margin={{ top: 8, right: 12, bottom: 4, left: 0 }}
              >
                <CartesianGrid {...GRID_PROPS} />
                <XAxis dataKey="week" {...AXIS_PROPS} interval={1} />
                <YAxis {...AXIS_PROPS} width={40} domain={[0, 100]} tickFormatter={(v: number) => `${v} %`} />
                <Tooltip formatter={(v: number) => [`${Math.round(v)} %`, "Forward"]} contentStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="pct" stroke={CHART_COLORS.accent} strokeWidth={2} connectNulls dot={{ r: 2 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </Panel>

          <Panel title="forward vs. admin per project" meta={rangeLabel(range, s.from, s.to, ref)}>
            {s.per_project.length === 0 ? (
              <EmptyState message="no time in this range" />
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(160, s.per_project.length * 34 + 40)}>
                <BarChart
                  layout="vertical"
                  data={s.per_project.map((p) => ({ name: projectName(p.project), Forward: p.forward_h, Admin: p.admin_h }))}
                  margin={{ top: 4, right: 12, bottom: 4, left: 4 }}
                >
                  <CartesianGrid stroke={CHART_COLORS.grid} horizontal={false} />
                  <XAxis type="number" {...AXIS_PROPS} tickFormatter={(v: number) => `${+v.toFixed(1)} h`} />
                  <YAxis type="category" dataKey="name" {...AXIS_PROPS} width={130} interval={0} />
                  <Tooltip formatter={(v: number, n: string) => [fmtHours(v), n]} contentStyle={{ fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Forward" stackId="m" fill={CHART_COLORS.accent} isAnimationActive={false} barSize={16} />
                  <Bar dataKey="Admin" stackId="m" fill="#B8B4AB" isAnimationActive={false} barSize={16} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Panel>

          <Panel title="when I work" meta={`weekday × hour · ${rangeLabel(range, s.from, s.to, ref)}`}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-separate border-spacing-[2px] text-[10px]">
                <thead>
                  <tr>
                    <th />
                    {Array.from({ length: 24 }, (_, h) => (
                      <th key={h} className="font-normal text-text-label">
                        {h % 3 === 0 ? h : ""}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {heat.map((row, d) => (
                    <tr key={d}>
                      <th className="pr-1 text-left font-normal text-text-label">{WEEKDAYS[d]}</th>
                      {row.map((v, h) => (
                        <td
                          key={h}
                          title={`${WEEKDAYS[d]} ${h}:00 · ${fmtHours(v, 2)}`}
                          className="h-4 rounded-[2px]"
                          style={{ background: v > 0 && heatMax > 0 ? `rgb(var(--color-accent) / ${0.15 + (v / heatMax) * 0.85})` : "rgb(var(--color-bg-panel-hover))" }}
                        />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}

      <SessionsTable projects={projects} meta={meta} />
      <TimeSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  )
}
