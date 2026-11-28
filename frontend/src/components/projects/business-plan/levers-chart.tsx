import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { AXIS_PROPS, CHART_COLORS } from "@/components/charts/theme"
import type { BpSummary } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"
import { BpBlock, DetailNote } from "./shared"
import { eur, isNum, signTone } from "./format"

/**
 * Block 8 — levers tested: company result per month for each lever (base row
 * stands out, negative red, positive green), plus a compact table.
 */
export function LeversChart({ bp, setupId }: { bp: BpSummary; setupId: number | undefined }) {
  const levers = bp.levers ?? []
  if (!levers.length) return null
  const data = levers.map((l, i) => ({ label: l.label, value: l.company_result_month, base: i === 0 }))
  const height = Math.max(200, data.length * 34 + 30)

  return (
    <BpBlock title="levers tested" meta="company result per month, base scenario">
      <DetailNote bp={bp} setupId={setupId} />
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 70, bottom: 4, left: 8 }}>
          <CartesianGrid stroke={CHART_COLORS.grid} horizontal={false} />
          <XAxis type="number" {...AXIS_PROPS} tickFormatter={(v: number) => eur(v)} />
          <YAxis
            type="category"
            dataKey="label"
            {...AXIS_PROPS}
            width={250}
            interval={0}
            tick={(p: { x: number; y: number; payload: { value: string; index: number } }) => (
              <text
                x={p.x - 6}
                y={p.y}
                dy={4}
                textAnchor="end"
                fontSize={11}
                fontWeight={data[p.payload.index]?.base ? 700 : 400}
                fill={data[p.payload.index]?.base ? "rgb(var(--color-text))" : CHART_COLORS.axis}
              >
                {p.payload.value}
              </text>
            )}
          />
          <ReferenceLine x={0} stroke={CHART_COLORS.axis} />
          <Tooltip
            cursor={{ fill: "rgb(var(--color-bg-panel-hover))" }}
            content={({ active, payload }) => {
              const d = active && payload?.[0]?.payload
              if (!d) return null
              return (
                <div className="rounded-sm border border-border bg-bg-panel px-2.5 py-1.5 text-xs shadow-md">
                  <div className="text-text-secondary">{d.label}</div>
                  <div className="font-mono tabular-nums text-text">{eur(d.value)} per month</div>
                </div>
              )
            }}
          />
          <Bar dataKey="value" isAnimationActive={false} radius={2} barSize={18}>
            {data.map((d, i) => (
              <Cell
                key={i}
                fill={isNum(d.value) && d.value < 0 ? CHART_COLORS.danger : CHART_COLORS.success}
                fillOpacity={d.base ? 1 : 0.6}
                stroke={d.base ? "rgb(var(--color-text))" : undefined}
                strokeWidth={d.base ? 1 : 0}
              />
            ))}
            <LabelList dataKey="value" position="right" style={{ fontSize: 10 }} formatter={(v: number) => eur(v)} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="text-[11px] text-text-label">
              <th className="py-1 pr-3 text-left font-medium">Lever</th>
              <th className="px-2 py-1 text-right font-medium">Contribution / car</th>
              <th className="px-2 py-1 text-right font-medium">Company result / month</th>
              <th className="py-1 pl-2 text-right font-medium">Peak need</th>
            </tr>
          </thead>
          <tbody>
            {levers.map((l, i) => (
              <tr key={i} className={cn("border-t border-border", i === 0 && "font-semibold")}>
                <td className="py-1.5 pr-3 text-text">{l.label}</td>
                <td className={cn("px-2 py-1.5 text-right font-mono tabular-nums", signTone(l.contrib_per_car))}>{eur(l.contrib_per_car)}</td>
                <td className={cn("px-2 py-1.5 text-right font-mono tabular-nums", signTone(l.company_result_month))}>{eur(l.company_result_month)}</td>
                <td className="py-1.5 pl-2 text-right font-mono tabular-nums text-text">{eur(l.peak_need)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </BpBlock>
  )
}
