import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { AXIS_PROPS, CHART_COLORS, GRID_PROPS } from "@/components/charts/theme"
import type { BpSummary, Scenario } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"
import { BpBlock } from "./shared"
import { SCENARIOS, SCENARIO_LABEL, eur, keur, payback, signTone } from "./format"

const BAR_COLOR: Record<Scenario, string> = {
  worst: CHART_COLORS.danger,
  base: "#77756D",
  best: CHART_COLORS.success,
}

/**
 * Block 0 — set-ups compared: company result per month (`op`) for every set-up
 * × scenario, with peak funding need and payback underneath; the selected
 * set-up row and scenario column are highlighted. Plus a grouped bar chart.
 */
export function SetupsCompared({
  bp,
  scenario,
  setupId,
  onSelectSetup,
}: {
  bp: BpSummary
  scenario: Scenario
  setupId: number | undefined
  onSelectSetup: (id: number) => void
}) {
  const setups = bp.setups
  if (!setups?.length) return null
  const chart = setups.map((s) => ({
    name: `${s.id}`,
    label: s.label,
    worst: s.results.worst?.op,
    base: s.results.base?.op,
    best: s.results.best?.op,
  }))

  return (
    <BpBlock title="set-ups compared" meta="company result per month, steady state">
      <p className="mb-3 text-xs text-text-secondary">Scenarios change assumptions; set-ups change cars and who drives.</p>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className="px-2 py-1.5 text-left text-[11px] font-medium text-text-label">Set-up</th>
                {SCENARIOS.map((sc) => (
                  <th
                    key={sc}
                    scope="col"
                    className={cn(
                      "px-2 py-1.5 text-right text-[11px] font-medium text-text-label",
                      sc === scenario && "rounded-t-md bg-bg-panel-hover text-text",
                    )}
                  >
                    {SCENARIO_LABEL[sc]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {setups.map((s) => {
                const sel = s.id === setupId
                return (
                  <tr key={s.id} className={cn(sel && "bg-info/5")}>
                    <th scope="row" className={cn("border-t border-border px-2 py-2 text-left font-normal", sel && "border-l-2 border-l-info")}>
                      <button
                        type="button"
                        onClick={() => onSelectSetup(s.id)}
                        className={cn("text-left text-[13px] leading-snug hover:underline", sel ? "font-semibold text-text" : "text-text")}
                      >
                        <span className="mr-1 font-mono text-text-label">{s.id}</span>
                        {s.label}
                      </button>
                    </th>
                    {SCENARIOS.map((sc) => {
                      const r = s.results[sc]
                      return (
                        <td
                          key={sc}
                          className={cn(
                            "border-t border-border px-2 py-2 text-right align-top",
                            sc === scenario && "bg-bg-panel-hover",
                          )}
                        >
                          <div className={cn("font-mono text-sm font-semibold tabular-nums", signTone(r?.op))}>{eur(r?.op)}</div>
                          <div className="whitespace-nowrap font-mono text-[11px] leading-tight tabular-nums text-text-label">peak {keur(r?.peak_need)}</div>
                          <div className="whitespace-nowrap text-[11px] leading-tight text-text-label">payback {payback(r?.payback)}</div>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="min-w-0">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chart} margin={{ top: 8, right: 8, bottom: 4, left: 4 }}>
              <CartesianGrid {...GRID_PROPS} />
              <XAxis dataKey="name" {...AXIS_PROPS} interval={0} tickFormatter={(v: string) => `set-up ${v}`} />
              <YAxis {...AXIS_PROPS} width={56} tickFormatter={(v: number) => keur(v)} />
              <ReferenceLine y={0} stroke={CHART_COLORS.axis} />
              <Tooltip
                cursor={{ fill: "rgb(var(--color-bg-panel-hover))" }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null
                  return (
                    <div className="rounded-sm border border-border bg-bg-panel px-2.5 py-1.5 shadow-md">
                      <div className="mb-1 text-xs text-text-secondary">
                        {label} · {chart.find((c) => c.name === label)?.label}
                      </div>
                      {payload.map((e) => (
                        <div key={String(e.dataKey)} className="flex items-center gap-2 text-xs">
                          <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: e.color }} />
                          <span className="text-text-secondary">{e.name}</span>
                          <span className="ml-auto font-mono tabular-nums text-text">{eur(e.value as number)}</span>
                        </div>
                      ))}
                    </div>
                  )
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {SCENARIOS.map((sc) => (
                <Bar
                  key={sc}
                  dataKey={sc}
                  name={SCENARIO_LABEL[sc]}
                  fill={BAR_COLOR[sc]}
                  fillOpacity={sc === scenario ? 1 : 0.45}
                  isAnimationActive={false}
                  radius={[2, 2, 0, 0]}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </BpBlock>
  )
}
