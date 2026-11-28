import type { BpSummary } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"
import { BpBlock, DetailNote } from "./shared"
import { isNum, keur, num } from "./format"

/** Background for a heat cell: red below 0, green above, intensity by size relative to the largest value. */
function heat(v: number, maxAbs: number): string {
  if (!maxAbs) return "transparent"
  const a = Math.min(1, Math.abs(v) / maxAbs) * 0.55 + 0.08
  return v < 0 ? `rgb(var(--color-danger) / ${a})` : `rgb(var(--color-success) / ${a})`
}

/**
 * Block 9 — sensitivity: contribution per car per month by gross fare per
 * online hour (rows) and driver wage (columns), in k€. The row closest to the
 * planned fare gets a "plan" tag.
 */
export function SensitivityHeatmap({ bp, setupId }: { bp: BpSummary; setupId: number | undefined }) {
  const s = bp.sensitivity
  if (!s?.rows?.length || !s.wages?.length) return null
  const values = s.rows.flatMap((r) => r.contrib).filter(isNum)
  const maxAbs = Math.max(...values.map(Math.abs), 0)
  const plan = s.plan_fare_h_base
  const planRow = isNum(plan)
    ? s.rows.reduce((best, r, i) => (Math.abs(r.fare_h - plan) < Math.abs(s.rows[best].fare_h - plan) ? i : best), 0)
    : -1

  return (
    <BpBlock title="sensitivity" meta={s.title}>
      <DetailNote bp={bp} setupId={setupId} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-separate border-spacing-1 text-sm">
          <thead>
            <tr className="text-[11px] text-text-label">
              <th className="px-2 py-1 text-left font-medium">Gross fare / online hour ↓ · wage →</th>
              {s.wages.map((w) => (
                <th key={w} className="px-2 py-1 text-center font-medium">
                  {num(w, 2)} €/h
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.rows.map((r, i) => (
              <tr key={r.fare_h}>
                <th scope="row" className={cn("whitespace-nowrap px-2 py-1 text-left font-normal", i === planRow ? "font-semibold text-text" : "text-text-secondary")}>
                  {num(r.fare_h, 2)} €/h
                  {i === planRow && (
                    <span className="ml-2 rounded-sm border border-info/40 bg-info/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-info">
                      plan
                    </span>
                  )}
                </th>
                {r.contrib.map((v, j) => (
                  <td
                    key={j}
                    title={isNum(v) ? `${num(v, 0)} € per car per month` : undefined}
                    className="rounded-sm px-2 py-1.5 text-center font-mono text-xs tabular-nums text-text"
                    style={{ background: isNum(v) ? heat(v, maxAbs) : undefined }}
                  >
                    {keur(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {isNum(plan) && <p className="mt-2 text-[11px] text-text-label">Planned gross fare (base): {num(plan, 2)} €/h.</p>}
    </BpBlock>
  )
}
