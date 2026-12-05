import { useMemo } from "react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { AXIS_PROPS, CHART_COLORS } from "@/components/charts/theme"
import { useKnowledgeData } from "@/hooks/useProjectKnowledge"
import type { KnowledgeChartSpec } from "@/lib/types"
import { useKnowledge } from "../knowledge-context"

const ACCENT = "rgb(var(--color-accent))"
/** First series = accent; the rest are muted tints so the main series reads first. */
const SERIES_COLORS = [
  ACCENT,
  "rgb(var(--color-accent) / 0.4)",
  "rgb(var(--color-text-label))",
  "rgb(var(--color-warning) / 0.7)",
  "rgb(var(--color-invest) / 0.6)",
]
const color = (i: number) => SERIES_COLORS[i % SERIES_COLORS.length]

const fmt = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "–" : v.toLocaleString("de-DE", { maximumFractionDigits: 1 })

function withUnit(v: number | null | undefined, unit?: string): string {
  if (v == null) return "–"
  if (!unit) return fmt(v)
  if (unit === "$" || unit === "€") return `${unit}${fmt(v)}`
  if (unit === "%") return `${fmt(v)}%`
  return `${fmt(v)} ${unit}`
}

/** A ```chart block: loads `Data/<name>.chart.json` and draws it with recharts. */
export function ChartBlock({ path, compact = false }: { path: string; compact?: boolean }) {
  const { data: k } = useKnowledge()
  const q = useKnowledgeData<KnowledgeChartSpec>(k.project_id, path)
  if (q.isLoading) return <div className="h-40 animate-pulse rounded-sm bg-bg" aria-label="loading chart" />
  if (q.isError || !q.data) return <ChartProblem path={path} why={errorText(q.error)} />
  const problem = specProblem(q.data)
  if (problem) return <ChartProblem path={path} why={problem} />
  return <ChartView spec={q.data} compact={compact} />
}

export function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "")
  try {
    const detail = (JSON.parse(raw) as { detail?: string }).detail
    if (detail) return detail
  } catch {
    /* not JSON */
  }
  return raw || "could not load"
}

function ChartProblem({ path, why }: { path: string; why: string }) {
  return (
    <p className="rounded-sm border border-dashed border-warning/50 px-3 py-2 text-xs text-warning">
      chart <span className="font-code">{path}</span>: {why}
    </p>
  )
}

function specProblem(s: KnowledgeChartSpec): string | null {
  if (!Array.isArray(s.x) || !s.x.length) return "no x values"
  if (!Array.isArray(s.series) || !s.series.length) return "no series"
  return null
}

function ChartView({ spec, compact }: { spec: KnowledgeChartSpec; compact: boolean }) {
  const type = spec.type ?? "bar"
  const series = spec.series
  const highlight = new Set(spec.highlight_x ?? [])
  const rows = useMemo(
    () =>
      spec.x.map((x, i) => {
        const row: Record<string, string | number | null> = { x: String(x) }
        series.forEach((s, j) => {
          const v = s.values?.[i]
          row[`s${j}`] = typeof v === "number" ? v : null
        })
        return row
      }),
    [spec.x, series],
  )
  const longLabels = Math.max(...spec.x.map((x) => String(x).length)) > 14 && spec.x.length > 2
  const horizontal = (type === "bar" || type === "stacked-bar") && longLabels
  const stacked = type === "stacked-bar"
  const height = horizontal ? Math.max(140, spec.x.length * (series.length > 1 && !stacked ? 44 : 30) + 40) : compact ? 180 : 220
  const showLabels = (type === "bar" || type === "stacked-bar") && spec.x.length * series.length <= 16
  const yDomain: [number | string, number | string] = [spec.y_min ?? "auto", "auto"]
  const muted = (x: string) => highlight.size > 0 && !highlight.has(x)

  const tooltip = (
    <Tooltip
      cursor={{ fill: "rgb(var(--color-bg-panel-hover))" }}
      content={({ active, payload, label }) => {
        if (!active || !payload?.length) return null
        return (
          <div className="rounded-sm border border-border bg-bg-panel px-2.5 py-1.5 text-xs shadow-md">
            <div className="mb-0.5 text-text-secondary">{label}</div>
            {payload.map((p, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: p.color }} />
                <span className="text-text-secondary">{p.name}</span>
                <span className="ml-auto pl-3 font-mono tabular-nums text-text">
                  {withUnit(p.value as number, spec.unit)}
                </span>
              </div>
            ))}
          </div>
        )
      }}
    />
  )
  const grid = <CartesianGrid stroke={CHART_COLORS.grid} vertical={horizontal} horizontal={!horizontal} />
  const margin = { top: 16, right: horizontal ? 56 : 12, bottom: 4, left: 4 }

  let chart
  if (type === "line" || type === "area") {
    const Chart = type === "line" ? LineChart : AreaChart
    chart = (
      <Chart data={rows} margin={margin}>
        {grid}
        <XAxis dataKey="x" {...AXIS_PROPS} />
        <YAxis {...AXIS_PROPS} width={44} domain={yDomain} tickFormatter={(v: number) => fmt(v)} />
        {tooltip}
        {series.map((s, j) =>
          type === "line" ? (
            <Line
              key={j}
              dataKey={`s${j}`}
              name={s.name}
              stroke={color(j)}
              strokeWidth={j === 0 ? 2.5 : 1.75}
              dot={{ r: j === 0 ? 3 : 2 }}
              isAnimationActive={false}
              connectNulls
            />
          ) : (
            <Area
              key={j}
              dataKey={`s${j}`}
              name={s.name}
              stroke={color(j)}
              fill={color(j)}
              fillOpacity={j === 0 ? 0.25 : 0.12}
              isAnimationActive={false}
              stackId={undefined}
            />
          ),
        )}
      </Chart>
    )
  } else {
    chart = (
      <BarChart data={rows} margin={margin} layout={horizontal ? "vertical" : "horizontal"} barCategoryGap="22%">
        {grid}
        {horizontal ? (
          <>
            <XAxis type="number" {...AXIS_PROPS} domain={yDomain} tickFormatter={(v: number) => fmt(v)} />
            <YAxis
              type="category"
              dataKey="x"
              {...AXIS_PROPS}
              width={Math.min(230, Math.max(...spec.x.map((x) => String(x).length)) * 6.3 + 10)}
              interval={0}
            />
          </>
        ) : (
          <>
            <XAxis dataKey="x" {...AXIS_PROPS} interval={0} />
            <YAxis {...AXIS_PROPS} width={44} domain={yDomain} tickFormatter={(v: number) => fmt(v)} />
          </>
        )}
        {tooltip}
        {series.map((s, j) => (
          <Bar
            key={j}
            dataKey={`s${j}`}
            name={s.name}
            fill={color(j)}
            stackId={stacked ? "a" : undefined}
            isAnimationActive={false}
            radius={stacked ? 0 : 2}
            maxBarSize={horizontal ? 22 : 56}
          >
            {rows.map((r, i) => (
              <Cell key={i} fillOpacity={muted(String(r.x)) ? 0.45 : 1} />
            ))}
            {showLabels && (!stacked || j === series.length - 1) && (
              <LabelList
                dataKey={`s${j}`}
                position={stacked ? "inside" : horizontal ? "right" : "top"}
                style={{ fontSize: 10, fill: stacked ? "rgb(var(--color-bg-panel))" : "rgb(var(--color-text-secondary))" }}
                formatter={(v: number) => fmt(v)}
              />
            )}
          </Bar>
        ))}
      </BarChart>
    )
  }

  return (
    <figure className="rounded-sm border border-border bg-bg-panel px-3 pb-2.5 pt-3">
      {(spec.title || spec.subtitle) && (
        <figcaption className="mb-1.5">
          {spec.title && <div className="text-[13px] font-semibold text-text">{spec.title}</div>}
          {spec.subtitle && <div className="text-[12px] text-text-secondary">{spec.subtitle}</div>}
        </figcaption>
      )}
      {series.length > 1 && (
        <div className="mb-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-text-secondary">
          {series.map((s, j) => (
            <span key={j} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: color(j) }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <ResponsiveContainer width="100%" height={height}>
        {chart}
      </ResponsiveContainer>
      {spec.note && <p className="mt-1.5 text-[12px] leading-snug text-text-secondary">{spec.note}</p>}
      <p className={spec.source ? "mt-1 text-[11px] text-text-label" : "mt-1 text-[11px] text-warning"}>
        {spec.source ? `Source: ${spec.source}` : "source missing"}
      </p>
    </figure>
  )
}
