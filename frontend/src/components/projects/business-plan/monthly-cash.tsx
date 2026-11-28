import { useState } from "react"
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Toggle } from "@/components/ui/toggle"
import { AXIS_PROPS, CHART_COLORS, GRID_PROPS } from "@/components/charts/theme"
import { CockpitTooltip } from "@/components/charts/cockpit-tooltip"
import type { BpSummary, Scenario } from "@/hooks/useProjectOverview"
import { BpBlock, DetailNote } from "./shared"
import { SCENARIOS, SCENARIO_LABEL, eur, keur } from "./format"

type Series = "closing_cash" | "cum_cash_flow"

const SERIES_LABEL: Record<Series, string> = {
  closing_cash: "month-end cash",
  cum_cash_flow: "cumulative cash flow",
}

/**
 * Block 6 — monthly cash over 24 months for all three scenarios (selected one
 * highlighted, the others thin grey), zero line and launch-month marker. The
 * toggle switches to the cumulative series the export provides
 * (`cum_cash_flow`); a cumulative net income series is not in the file and is
 * not computed here.
 */
export function MonthlyCash({ bp, scenario, setupId }: { bp: BpSummary; scenario: Scenario; setupId: number | undefined }) {
  const [series, setSeries] = useState<Series>("closing_cash")
  const monthly = bp.monthly
  const months = monthly?.[scenario]?.month ?? monthly?.base?.month
  if (!monthly || !months?.length) return null
  const has = (s: Series) => SCENARIOS.some((sc) => monthly[sc]?.[s]?.length)
  const data = months.map((m, i) => {
    const row: Record<string, string | number | undefined> = { month: m }
    for (const sc of SCENARIOS) row[sc] = monthly[sc]?.[series]?.[i]
    return row
  })
  const launch = bp.peak_funding?.bridge?.[scenario]?.launch_month ?? (scenario === "base" ? bp.setup?.launch_month_base : undefined)

  return (
    <BpBlock title="monthly cash, 24 months" meta={SCENARIO_LABEL[scenario]}>
      <DetailNote bp={bp} setupId={setupId} />
      <ResponsiveContainer width="100%" height={280}>
        <LineChart data={data} margin={{ top: 12, right: 12, bottom: 4, left: 4 }}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis dataKey="month" {...AXIS_PROPS} interval={2} tickFormatter={(m: string) => m.slice(2).replace("-", "/")} />
          <YAxis {...AXIS_PROPS} width={60} tickFormatter={(v: number) => keur(v)} />
          <ReferenceLine y={0} stroke={CHART_COLORS.axis} />
          {launch && months.includes(launch) && (
            <ReferenceLine
              x={launch}
              stroke={CHART_COLORS.warning}
              strokeDasharray="4 3"
              label={{ value: `launch ${launch}`, position: "insideTopRight", fill: CHART_COLORS.warning, fontSize: 10 }}
            />
          )}
          <Tooltip content={<CockpitTooltip valueFormatter={(v) => eur(v)} />} />
          {SCENARIOS.map((sc) => (
            <Line
              key={sc}
              type="monotone"
              dataKey={sc}
              name={SCENARIO_LABEL[sc]}
              stroke={sc === scenario ? CHART_COLORS.accent : "#A8A49B"}
              strokeWidth={sc === scenario ? 2.5 : 1}
              dot={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Toggle<Series>
          value={series}
          onChange={setSeries}
          options={(["closing_cash", "cum_cash_flow"] as Series[]).filter(has).map((s) => ({ value: s, label: SERIES_LABEL[s] }))}
        />
        <span className="text-[11px] text-text-label">
          thick line = {SCENARIO_LABEL[scenario].toLowerCase()}, grey = other scenarios
        </span>
      </div>
    </BpBlock>
  )
}
