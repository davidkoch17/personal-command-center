import { Fragment, useMemo, useState, type ReactNode } from "react"
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import {
  Baby,
  Briefcase,
  Car,
  Flag,
  Heart,
  Home,
  Music,
  Plane,
  Store,
  type LucideIcon,
} from "lucide-react"
import { AXIS_PROPS, CHART_COLORS, CHART_SERIES, GRID_PROPS } from "@/components/charts/theme"
import { CockpitTooltip } from "@/components/charts/cockpit-tooltip"
import { cn } from "@/lib/utils"
import type { Decision, OverviewEvent, TimelineRow, V2Result } from "@/hooks/useLifeplan"
import { axisM, eurE, eurM } from "../format"
import { Card } from "./common"
import { purchaseAgeText } from "./purchases-card"

const FROM_AGE = 26
const TO_AGE = 75
// plot area offsets of the main chart, shared by markers and lanes so they line up
const PLOT_LEFT = 60
const PLOT_RIGHT = 16

export const TAB_LABELS: Record<string, string> = {
  overview: "Overview",
  today: "Today",
  next: "Next 3 years",
  dream: "Dream life",
  career: "Career",
  company: "Own company",
  timeline: "Timeline",
  levers: "Levers",
  decisions: "Decisions",
}

const legendText = (v: string) => <span style={{ color: CHART_COLORS.axis }}>{v}</span>

const xPct = (age: number) => ((age - FROM_AGE) / (TO_AGE - FROM_AGE)) * 100

/** Small "from <tab>" link. */
function FromLink({ tab, onOpenTab }: { tab: string; onOpenTab: (t: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpenTab(tab)}
      className="text-[10px] text-text-label underline-offset-2 hover:text-accent hover:underline"
    >
      from {TAB_LABELS[tab] ?? tab}
    </button>
  )
}

// --------------------------------------------------------------------------- KPIs
function KpiRow({ result, onOpenTab }: { result: V2Result; onOpenTab: (t: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
      {result.overview.kpis.map((k) => {
        let value: string
        let tone: string | undefined
        if (k.amount !== undefined) {
          value = eurM(k.amount)
          if (k.key === "low_liquid") {
            value += ` · ${k.age}`
            tone = (k.amount ?? 0) < 0 ? "text-danger" : undefined
          }
        } else {
          value = k.age == null ? "not by 75" : `age ${k.age}`
          tone = k.age == null ? "text-danger" : k.key.startsWith("free") || k.key === "dream" ? "text-success" : undefined
        }
        return (
          <div key={k.key} className="panel !p-3">
            <div className="mb-1 text-[11px] font-medium tracking-wider text-text-label">{k.label}</div>
            <div className={cn("font-mono text-lg font-semibold tabular-nums", tone)}>{value}</div>
            <FromLink tab={k.tab} onOpenTab={onOpenTab} />
          </div>
        )
      })}
    </div>
  )
}

// --------------------------------------------------------------------------- main chart + markers
const EVENT_ICON: Record<OverviewEvent["kind"], LucideIcon> = {
  career: Briefcase,
  move: Plane,
  business: Store,
  partner: Heart,
  child: Baby,
  purchase: Car,
  stop: Flag,
}

function eventIcon(e: OverviewEvent): LucideIcon {
  if (e.kind === "purchase") {
    if (e.key?.startsWith("house")) return Home
    if (e.key === "steinway") return Music
  }
  return EVENT_ICON[e.kind]
}

function MainChart({ result }: { result: V2Result }) {
  const rows = result.timeline.rows.filter((r) => r.age >= FROM_AGE && r.age <= TO_AGE)
  const dl = result.overview.dream_line
  const maxY = Math.max(...rows.map((r) => r.net_worth), dl.value)
  return (
    <ResponsiveContainer width="100%" height={340}>
      <ComposedChart data={rows} margin={{ top: 12, right: PLOT_RIGHT, left: 4, bottom: 0 }}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis
          dataKey="age"
          type="number"
          domain={[FROM_AGE, TO_AGE]}
          allowDecimals={false}
          ticks={[26, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75]}
          {...AXIS_PROPS}
        />
        <YAxis tickFormatter={axisM} width={56} domain={[0, Math.ceil(maxY * 1.05)]} {...AXIS_PROPS} />
        <ReferenceLine
          y={dl.value}
          stroke={CHART_COLORS.success}
          strokeDasharray="6 4"
          label={{ value: `${dl.label} ${axisM(dl.value)}`, position: "insideTopLeft", fill: CHART_COLORS.success, fontSize: 11 }}
        />
        <Tooltip
          content={<CockpitTooltip valueFormatter={eurE} />}
          labelFormatter={(a) => `Age ${a} (${2001 + Number(a)})`}
        />
        <Legend wrapperStyle={{ fontSize: 11 }} formatter={legendText} />
        <Line dataKey="net_worth" name="Net worth" stroke={CHART_COLORS.accent} strokeWidth={2.5} dot={false} isAnimationActive={false} />
        <Line dataKey="liquid" name="Liquid money" stroke={CHART_SERIES[4]} strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line
          dataKey="free_need"
          name="Free portfolio (spending then)"
          stroke={CHART_SERIES[2]}
          strokeWidth={1.5}
          strokeDasharray="4 3"
          dot={false}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

function Markers({ events, onOpenTab }: { events: OverviewEvent[]; onOpenTab: (t: string) => void }) {
  // stack events of the same age
  const byAge = new Map<number, OverviewEvent[]>()
  for (const e of events) {
    if (e.age < FROM_AGE || e.age > TO_AGE) continue
    byAge.set(e.age, [...(byAge.get(e.age) ?? []), e])
  }
  const depth = Math.max(1, ...[...byAge.values()].map((l) => l.length))
  return (
    <div className="relative" style={{ marginLeft: PLOT_LEFT, marginRight: PLOT_RIGHT, height: depth * 22 + 4 }}>
      {[...byAge.entries()].map(([age, list]) =>
        list.map((e, i) => {
          const Icon = eventIcon(e)
          const tip = `${e.age}: ${e.label}${e.detail ? ` · ${e.detail}` : ""} (opens ${TAB_LABELS[e.tab] ?? e.tab})`
          return (
            <button
              key={`${age}-${i}`}
              type="button"
              title={tip}
              aria-label={tip}
              onClick={() => onOpenTab(e.tab)}
              className={cn(
                "group absolute flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-bg-panel",
                "hover:z-10 hover:border-accent hover:text-accent",
                e.kind === "purchase" ? "text-warning" : e.kind === "stop" ? "text-danger" : "text-text-secondary",
              )}
              style={{ left: `${xPct(age)}%`, top: i * 22 }}
            >
              <Icon className="h-3 w-3" />
              <span className="pointer-events-none absolute left-1/2 top-6 hidden -translate-x-1/2 whitespace-nowrap rounded-sm border border-border bg-bg-panel px-2 py-1 text-[11px] text-text shadow-md group-hover:block">
                {tip}
              </span>
            </button>
          )
        }),
      )}
    </div>
  )
}

// --------------------------------------------------------------------------- lanes
const TONE: Record<string, string> = {
  de: CHART_SERIES[0],
  uk: CHART_SERIES[1],
  ch: CHART_SERIES[4],
  ae: CHART_SERIES[2],
  full: CHART_SERIES[1],
  part: CHART_SERIES[3],
  leave: CHART_SERIES[6],
  child: CHART_SERIES[7],
  side: CHART_SERIES[4],
  company: CHART_SERIES[0],
  home: CHART_SERIES[0],
  car: CHART_SERIES[2],
  work: CHART_SERIES[6],
  free: CHART_COLORS.success,
  stop: CHART_SERIES[9],
}
const LIGHT_TONES = new Set(["part", "leave", "work", "stop", "child"])

function Lanes({ result, onOpenTab }: { result: V2Result; onOpenTab: (t: string) => void }) {
  const locs = result.overview.locations
  return (
    <div className="space-y-1.5">
      {result.overview.lanes.map((lane) => {
        // homes and cars overlap (owned to 75): one sub-row each
        const multi = lane.key === "homes" || lane.key === "children"
        const subRows = multi ? lane.segments.map((s) => [s]) : [lane.segments]
        return (
          <div key={lane.key}>
            <button
              type="button"
              onClick={() => onOpenTab(lane.tab)}
              className="text-[10px] font-medium tracking-wider text-text-label hover:text-accent"
              style={{ marginLeft: PLOT_LEFT }}
            >
              {lane.label}
            </button>
            {subRows.length === 0 || lane.segments.length === 0 ? (
              <div className="text-[10px] text-text-label" style={{ marginLeft: PLOT_LEFT }}>
                none
              </div>
            ) : (
              subRows.map((segs, j) => (
                <div key={j} className="relative mb-0.5 h-4" style={{ marginLeft: PLOT_LEFT, marginRight: PLOT_RIGHT }}>
                  {segs.map((s, i) => {
                    const left = xPct(s.from - 0.5 < FROM_AGE ? FROM_AGE : s.from - 0.5)
                    const right = xPct(Math.min(TO_AGE, s.to + 0.5))
                    const tone = s.tone ?? "work"
                    const text = lane.key === "career" && s.loc ? `${s.label} · ${locs[s.loc] ?? s.loc}` : s.label
                    return (
                      <div
                        key={i}
                        title={`${text}: ${s.from}–${s.to}`}
                        className={cn(
                          "absolute top-0 h-4 overflow-hidden truncate rounded-[3px] px-1 text-[10px] leading-4",
                          LIGHT_TONES.has(tone) ? "text-text" : "text-white",
                        )}
                        style={{
                          left: `${left}%`,
                          width: `calc(${right - left}% - 2px)`,
                          background: TONE[tone] ?? CHART_SERIES[6],
                        }}
                      >
                        {text}
                      </div>
                    )
                  })}
                </div>
              ))
            )}
          </div>
        )
      })}
      <div className="flex flex-wrap gap-3 pt-1 text-[10px] text-text-label" style={{ marginLeft: PLOT_LEFT }}>
        <span>Career colour = location:</span>
        {Object.entries(locs).map(([k, l]) => (
          <span key={k} className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: TONE[k] }} />
            {l}
          </span>
        ))}
      </div>
    </div>
  )
}

// --------------------------------------------------------------------------- money in vs out
const IN_SERIES: [string, string, string][] = [
  ["salary", "David net (salary)", "#2F5D63"],
  ["carry", "Carry", "#1F3D42"],
  ["side", "Side business", "#4A7C80"],
  ["partner", "Partner net", "#6F9A9C"],
  ["child_benefit", "Child benefit", "#9DBDBE"],
  ["sales", "Sales (business / company)", CHART_COLORS.success],
]
const OUT_SERIES: [string, string, string][] = [
  ["base", "Base spending", "#5E5650"],
  ["creep", "Lifestyle creep", "#77756D"],
  ["location", "Location extra", "#A8A49B"],
  ["housing", "Housing (rent, then mortgage + upkeep)", "#B07E62"],
  ["cars", "Cars", "#C9A27A"],
  ["family", "Partner and children", "#C9C3B8"],
  ["purchases", "Purchases (cash out)", CHART_COLORS.warning],
]

function flowData(rows: TimelineRow[]) {
  return rows.map((r) => {
    const fin = r.flows?.in ?? {}
    const fout = r.flows?.out ?? {}
    const d: Record<string, number> = { age: r.age }
    let inSum = 0
    let outSum = 0
    for (const [k] of IN_SERIES) {
      d[`in_${k}`] = fin[k] ?? 0
      inSum += fin[k] ?? 0
    }
    const out: Record<string, number> = { ...fout, family: (fout.partner ?? 0) + (fout.children ?? 0) }
    for (const [k] of OUT_SERIES) {
      d[`out_${k}`] = -(out[k] ?? 0)
      outSum += out[k] ?? 0
    }
    d.net = inSum - outSum
    return d
  })
}

function FlowsChart({ result }: { result: V2Result }) {
  const data = useMemo(() => flowData(result.timeline.rows), [result])
  return (
    <ResponsiveContainer width="100%" height={340}>
      <ComposedChart data={data} margin={{ top: 8, right: PLOT_RIGHT, left: 4, bottom: 0 }} barCategoryGap={1} stackOffset="sign">
        <CartesianGrid {...GRID_PROPS} />
        <XAxis dataKey="age" {...AXIS_PROPS} interval={4} />
        <YAxis tickFormatter={axisM} width={56} {...AXIS_PROPS} />
        <ReferenceLine y={0} stroke={CHART_COLORS.axis} />
        <Tooltip
          content={<CockpitTooltip valueFormatter={eurE} />}
          labelFormatter={(a) => `Age ${a} (${2001 + Number(a)}) · out shown below zero`}
        />
        <Legend wrapperStyle={{ fontSize: 10 }} formatter={legendText} />
        {IN_SERIES.map(([k, l, c]) => (
          <Bar key={k} dataKey={`in_${k}`} name={l} stackId="in" fill={c} isAnimationActive={false} />
        ))}
        {OUT_SERIES.map(([k, l, c]) => (
          <Bar key={k} dataKey={`out_${k}`} name={l} stackId="in" fill={c} isAnimationActive={false} />
        ))}
        <Line dataKey="net" name="Net saving" stroke={CHART_COLORS.accent} strokeWidth={2} dot={false} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

// --------------------------------------------------------------------------- drivers
function effectText(d: { dream_age?: number | null; d_dream?: number | null; weight: number }, cur: number | null | undefined) {
  if (d.d_dream != null) {
    if (d.d_dream === 0) return { text: "no change", tone: "" }
    return {
      text: `${d.d_dream > 0 ? "+" : ""}${d.d_dream} years (dream ${d.dream_age})`,
      tone: d.d_dream < 0 ? "text-success" : "text-danger",
    }
  }
  if (d.dream_age != null && cur == null) return { text: `dream at ${d.dream_age} (now never)`, tone: "text-success" }
  if (d.dream_age == null && cur != null) return { text: "dream lost", tone: "text-danger" }
  return { text: "dream still not by 75", tone: "text-text-label" }
}

function Drivers({ result, onOpenTab }: { result: V2Result; onOpenTab: (t: string) => void }) {
  const cur = result.timeline.milestones.find((m) => m.key === "dream")?.age
  const drivers = result.overview.drivers
  if (!drivers.length) return <p className="text-xs text-text-label">Computing levers…</p>
  return (
    <div className="overflow-auto rounded border border-border">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border text-left text-text-label">
            <th className="px-2 py-1.5 font-medium">Driver</th>
            <th className="px-2 py-1.5 font-medium">Value now</th>
            <th className="px-2 py-1.5 font-medium">Lever tried</th>
            <th className="px-2 py-1.5 text-right font-medium">Effect on dream reached</th>
            <th className="px-2 py-1.5 text-right font-medium">Net worth at 50</th>
            <th className="px-2 py-1.5 font-medium">Source</th>
          </tr>
        </thead>
        <tbody>
          {drivers.map((d) => {
            const e = effectText(d, cur)
            return (
              <tr key={d.key} className="border-b border-border/50">
                <td className="px-2 py-1 text-text">{d.label}</td>
                <td className="px-2 py-1 text-text-secondary">{d.value}</td>
                <td className="px-2 py-1 text-text-secondary">{d.variation ?? "–"}</td>
                <td className={cn("whitespace-nowrap px-2 py-1 text-right font-mono tabular-nums", e.tone)}>{e.text}</td>
                <td
                  className={cn(
                    "whitespace-nowrap px-2 py-1 text-right font-mono tabular-nums",
                    (d.d_nw50 ?? 0) > 0 ? "text-success" : (d.d_nw50 ?? 0) < 0 ? "text-danger" : "text-text-label",
                  )}
                >
                  {d.d_nw50 ? `${d.d_nw50 > 0 ? "+" : "−"}${eurM(Math.abs(d.d_nw50))}` : "–"}
                </td>
                <td className="px-2 py-1">
                  <FromLink tab={d.tab} onOpenTab={onOpenTab} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// --------------------------------------------------------------------------- year by year
const IN_LABEL = Object.fromEntries(IN_SERIES.map(([k, l]) => [k, l]))
const OUT_LABEL: Record<string, string> = {
  ...Object.fromEntries(OUT_SERIES.map(([k, l]) => [k, l])),
  partner: "Partner living cost",
  children: "Children",
}

export function YearTable({ rows }: { rows: TimelineRow[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const head = ["Age", "Year", "Title", "Gross", "Net", "Partner", "Other income", "Spending", "Purchases", "Liquid", "Net worth", "Note"]
  return (
    <div className="mt-2 overflow-auto rounded border border-border">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border text-text-label">
            {head.map((h, j) => (
              <th key={h} className={cn("px-2 py-1.5 font-medium", j >= 3 && j <= 10 ? "text-right" : "text-left")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const other = r.carry + r.side + r.other
            const isOpen = open === r.age
            return (
              <Fragment key={r.age}>
                <tr
                  onClick={() => setOpen(isOpen ? null : r.age)}
                  className={cn(
                    "cursor-pointer border-b border-border/50 hover:bg-accent/5",
                    r.warning && "bg-danger/10 text-danger",
                  )}
                >
                  <td className="px-2 py-1">{r.age}</td>
                  <td className="px-2 py-1">{r.year}</td>
                  <td className="px-2 py-1 text-text-secondary">{r.title || "–"}</td>
                  {[r.gross, r.salary_net, r.partner_net, other, r.spending, r.purchases_out ?? 0, r.liquid, r.net_worth].map((v, j) => (
                    <td key={j} className="whitespace-nowrap px-2 py-1 text-right font-mono tabular-nums">
                      {v ? eurM(v) : "–"}
                    </td>
                  ))}
                  <td className="px-2 py-1 text-text-secondary">{[r.note, r.warning].filter(Boolean).join(", ")}</td>
                </tr>
                {isOpen && r.flows && (
                  <tr className="border-b border-border/50 bg-bg">
                    <td colSpan={head.length} className="px-2 py-2">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Breakdown title="Money in" values={r.flows.in} labels={IN_LABEL} />
                        <Breakdown title="Money out" values={r.flows.out} labels={OUT_LABEL} />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Breakdown({ title, values, labels }: { title: string; values: Record<string, number>; labels: Record<string, string> }) {
  const entries = Object.entries(values).filter(([, v]) => Math.abs(v) >= 1)
  const total = entries.reduce((s, [, v]) => s + v, 0)
  return (
    <div>
      <div className="mb-1 text-[11px] font-medium tracking-wider text-text-label">{title}</div>
      {entries.map(([k, v]) => (
        <div key={k} className="flex justify-between text-xs">
          <span className="text-text-secondary">{labels[k] ?? k}</span>
          <span className="font-mono tabular-nums">{eurE(v)}</span>
        </div>
      ))}
      <div className="mt-0.5 flex justify-between border-t border-border pt-0.5 text-xs font-semibold">
        <span>Total</span>
        <span className="font-mono tabular-nums">{eurE(total)}</span>
      </div>
    </div>
  )
}

// --------------------------------------------------------------------------- section
function Block({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <Card title={title} right={right}>
      {children}
    </Card>
  )
}

/** First tab: the whole plan at once, on the v2 timeline (same numbers as the header KPIs). */
export function OverviewSection({
  result,
  decisions,
  onOpenTab,
}: {
  result: V2Result
  decisions: Decision[]
  onOpenTab: (tab: string) => void
}) {
  const o = result.overview
  const next = decisions.filter((d) => d.status === "open").slice(0, 2)
  const rows = result.timeline.rows
  return (
    <div className="space-y-4">
      {/* 1. verdict */}
      <div className="panel border-l-4 border-l-accent">
        <p className="text-sm leading-relaxed text-text sm:text-base">{o.verdict}</p>
        {result.timeline.purchases_on && o.purchases.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {o.purchases.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => onOpenTab("timeline")}
                title={`${eurE(p.price)} · cash out ${eurE(p.equity)} · set in Timeline`}
                className={cn(
                  "rounded-sm border border-border px-2 py-0.5 text-[11px] hover:border-accent",
                  p.age == null ? "text-danger" : "text-text-secondary",
                )}
              >
                {p.label} · <span className="font-mono">{purchaseAgeText(p)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 2. KPIs */}
      <KpiRow result={result} onOpenTab={onOpenTab} />

      {/* 3 + 4. chart, markers, lanes (one horizontal scroller on small screens) */}
      <Block
        title="Net worth and liquid money, age 26–75"
        right={<span className="text-[10px] text-text-label">click a marker or lane to open the tab that sets it</span>}
      >
        <div className="overflow-x-auto">
          <div className="min-w-[720px]">
            <MainChart result={result} />
            <Markers events={o.events} onOpenTab={onOpenTab} />
            <div className="mt-2 border-t border-border pt-2">
              <Lanes result={result} onOpenTab={onOpenTab} />
            </div>
          </div>
        </div>
      </Block>

      {/* 5. money in vs out */}
      <Block title="Money in vs money out per year (out below zero, net saving as line)">
        <div className="overflow-x-auto">
          <div className="min-w-[720px]">
            <FlowsChart result={result} />
          </div>
        </div>
      </Block>

      {/* 6. where the numbers come from */}
      <Block title="Where the numbers come from (sorted by effect)">
        <Drivers result={result} onOpenTab={onOpenTab} />
      </Block>

      {/* 7. year by year */}
      <details className="panel">
        <summary className="cursor-pointer text-[11px] font-medium tracking-wider text-text-label">
          Year by year (click a row for the breakdown)
        </summary>
        <YearTable rows={rows} />
      </details>

      {/* 8. next checkpoints */}
      <Block title="Next checkpoints" right={<FromLink tab="decisions" onOpenTab={onOpenTab} />}>
        {next.length === 0 ? (
          <p className="text-xs text-text-label">No open checkpoints.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {next.map((d) => (
              <div key={d.id} className="rounded border border-border p-3 text-xs">
                <div className="mb-1 font-semibold text-text">{d.when}</div>
                <div className="mb-1 text-text">{d.check}</div>
                <div className="text-text-secondary">
                  <span className="text-success">Yes:</span> {d.if_yes}
                </div>
                <div className="text-text-secondary">
                  <span className="text-danger">No:</span> {d.if_no}
                </div>
              </div>
            ))}
          </div>
        )}
      </Block>
    </div>
  )
}
