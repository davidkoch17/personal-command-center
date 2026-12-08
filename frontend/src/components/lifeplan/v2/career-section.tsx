import { useState } from "react"
import { Bar, CartesianGrid, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { AXIS_PROPS, CHART_COLORS, CHART_SERIES, GRID_PROPS } from "@/components/charts/theme"
import { CockpitTooltip } from "@/components/charts/cockpit-tooltip"
import { cn } from "@/lib/utils"
import type { V2Result } from "@/hooks/useLifeplan"
import { NumField } from "../controls"
import { axisM, eurE, eurM } from "../format"
import { Card, DataTable, DetailsLink, SelectField, Toggle, ageText, type V2SectionProps } from "./common"

export const TRACK_OPTS: [string, string][] = [
  ["ib", "Investment banking"],
  ["pe", "Private equity"],
  ["corp", "Corporate M&A / family office"],
]
export const LOC_OPTS: [string, string][] = [
  ["de", "Germany"],
  ["uk", "London"],
  ["ch", "Zurich"],
  ["ae", "Dubai"],
]
const CEILING_OPTS: [string, string][] = [
  ["md", "to the top (MD / Partner)"],
  ["dir", "stall at Director / Principal"],
  ["vp", "stall at VP"],
]
const PATH_COLORS = [CHART_COLORS.accent, CHART_SERIES[2], CHART_SERIES[3], CHART_SERIES[4]]

/** Section 4: Career (M4 + M6). Moves feed the timeline; the M4 paths are a side-by-side check. */
export function CareerSection({ v2, setV2, pages, result }: V2SectionProps & { result: V2Result }) {
  const c = v2.plan.career
  const setC = (k: string) => (v: unknown) => setV2(["plan", "career", k], v)
  const setMove = (i: number, k: string) => (v: unknown) => setV2(["plan", "career", "moves", i, k], v)
  const [sel, setSel] = useState("ib")
  const paths = result.career.paths
  const selPath = paths.find((p) => p.key === sel) ?? paths[0]
  const stops: Record<string, number> = v2.paths.stops ?? {}
  const series = result.career.series.filter((r) => r.age <= 60)

  // M4 curves merged by age for one chart
  const curveData = (paths[0]?.curve ?? []).map((pt: { age: number }, i: number) => {
    const row: Record<string, number> = { age: pt.age }
    paths.forEach((p) => (row[p.key] = p.curve[i]?.net_worth))
    return row
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-secondary">
          Start: Evercore Frankfurt, banking ladder (Analyst 1 at 26). Add up to two moves; the yearly pay series replaces the Excel career table
          in the timeline unless "Excel career table" is chosen.
        </p>
        <div className="flex gap-3">
          <DetailsLink pages={pages} page="M4" />
          <DetailsLink pages={pages} page="M6" label="Moves" />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Career plan">
          <SelectField
            label="Pay series"
            value={c.plan}
            onChange={setC("plan")}
            options={[
              ["ladder", "Career ladder with moves"],
              ["excel", "Excel career table"],
            ]}
          />
          <SelectField label="How far you get" value={c.ceiling} onChange={setC("ceiling")} options={CEILING_OPTS} />
          <NumField label="Carry you actually get" kind="pts" value={c.carry_cut} onChange={setC("carry_cut")} />
          <NumField label="Years until carry is paid" kind="num" value={c.carry_delay} onChange={setC("carry_delay")} />
          {c.plan === "excel" && <p className="mt-1 text-[11px] text-text-label">Moves are ignored with the Excel table (Germany, no carry).</p>}
        </Card>
        {[0, 1].map((i) => {
          const m = c.moves[i]
          return (
            <Card key={i} title={`Move ${i + 1}`}>
              <Toggle label="On" checked={!!m.on} onChange={setMove(i, "on")} />
              <NumField label="At age" kind="age" value={m.age} onChange={setMove(i, "age")} disabled={!m.on} />
              <SelectField label="To" value={m.track} onChange={setMove(i, "track")} options={TRACK_OPTS} />
              <SelectField label="In" value={m.loc} onChange={setMove(i, "loc")} options={LOC_OPTS} />
              <NumField label="Entering at year of track" kind="num" value={m.level} onChange={setMove(i, "level")} disabled={!m.on} />
            </Card>
          )
        })}
      </div>

      <Card title="Your pay series (gross, net, carry, hours)">
        <ResponsiveContainer width="100%" height={280}>
          <ComposedChart data={series} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey="age" {...AXIS_PROPS} />
            <YAxis yAxisId="eur" tickFormatter={axisM} width={56} {...AXIS_PROPS} />
            <YAxis yAxisId="h" orientation="right" width={32} {...AXIS_PROPS} />
            <Tooltip content={<CockpitTooltip valueFormatter={(v: number) => (v > 200 ? eurE(v) : `${v} h`)} />} labelFormatter={(a) => `Age ${a}`} />
            <Legend wrapperStyle={{ fontSize: 11, color: CHART_COLORS.axis }} />
            <Bar yAxisId="eur" dataKey="gross" name="Gross" fill={CHART_SERIES[1]} isAnimationActive={false} />
            <Bar yAxisId="eur" dataKey="salary_net" name="Net" fill={CHART_COLORS.accent} isAnimationActive={false} />
            <Bar yAxisId="eur" dataKey="carry" name="Carry paid (after tax)" fill={CHART_SERIES[3]} isAnimationActive={false} />
            <Line yAxisId="h" dataKey="hours" name="Hours / week" stroke={CHART_COLORS.warning} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] text-text-label">Year by year</summary>
          <DataTable
            className="mt-2"
            head={["Age", "Year", "Role", "Gross", "Net", "Carry", "Hours"]}
            right={[3, 4, 5, 6]}
            rows={series.map((r) => [r.age, r.year, r.title || "–", eurE(r.gross), eurE(r.salary_net), r.carry ? eurE(r.carry) : "–", r.hours || "–"])}
          />
        </details>
      </Card>

      <Card title="Paths side by side (M4: fixed paths, salary only, no side business)">
        <div className="mb-2 grid gap-x-6 sm:grid-cols-3">
          <NumField label="Lifestyle creep for this check" kind="pts" value={v2.paths.creep} onChange={(v) => setV2(["paths", "creep"], v)} />
          <NumField label="Extra cost of living in London" kind="eur" value={v2.paths.london_extra} onChange={(v) => setV2(["paths", "london_extra"], v)} />
          <NumField label="Tax on carry" kind="pts" value={v2.paths.carry_tax} onChange={(v) => setV2(["paths", "carry_tax"], v)} />
        </div>
        <DataTable
          head={["Path", "Net worth 30", "35", "40", "45", `Free at ${eurM(result.career.free_lean_target)}`, "Free (then)", "Dream", "Hours to 40", "Chance"]}
          right={[1, 2, 3, 4, 5, 6, 7, 8, 9]}
          highlight={(i) => paths[i]?.key === sel}
          rows={paths.map((p, i) => [
            <button key="n" type="button" className="text-left hover:text-text" onClick={() => setSel(p.key)}>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-[2px]" style={{ background: PATH_COLORS[i] }} />
              {p.name}
              <div className="text-[10px] text-text-label">top stage: {p.top_stage}</div>
            </button>,
            eurM(p.nw["30"]),
            eurM(p.nw["35"]),
            eurM(p.nw["40"]),
            eurM(p.nw["45"]),
            ageText(p.lean_age),
            ageText(p.free_age),
            ageText(p.dream_age),
            Math.round(p.avg_hours),
            `${Math.round(p.odds * 100)} %`,
          ])}
        />
        <ResponsiveContainer width="100%" height={240} className="mt-3">
          <LineChart data={curveData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey="age" {...AXIS_PROPS} />
            <YAxis tickFormatter={axisM} width={56} {...AXIS_PROPS} />
            <Tooltip content={<CockpitTooltip valueFormatter={eurM} />} labelFormatter={(a) => `Age ${a}`} />
            {paths.map((p, i) => (
              <Line key={p.key} dataKey={p.key} name={p.name} stroke={PATH_COLORS[i]} strokeWidth={p.key === sel ? 3 : 1.5} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
        {selPath && (
          <>
            <div className="mt-3 text-[11px] font-medium tracking-wider text-text-label">{selPath.name}: stop here?</div>
            <DataTable
              className="mt-1"
              head={["Stage", "From age", "Base", "Bonus", "Carry / yr", "Net cash / yr", "Hours", "Chance", "Stop here"]}
              right={[1, 2, 3, 4, 5, 6, 7]}
              rows={(selPath.stages as Record<string, number | string>[]).map((s, i) => {
                const stop = stops[selPath.key] ?? 99
                const top = Math.min(stop, selPath.stages.length - 1)
                return [
                  <span key="s" className={cn(i > stop && "opacity-40")}>{s.name}</span>,
                  s.age,
                  eurE(s.base as number),
                  eurE(s.bonus as number),
                  s.carry ? eurE(s.carry as number) : "–",
                  eurE(s.net as number),
                  s.hours,
                  `${Math.round((s.odds as number) * 100)} %`,
                  <input
                    key="r"
                    type="radio"
                    name={`stop-${selPath.key}`}
                    checked={i === top}
                    onChange={() => setV2(["paths", "stops"], { ...stops, [selPath.key]: i })}
                  />,
                ]
              })}
            />
          </>
        )}
      </Card>
    </div>
  )
}
