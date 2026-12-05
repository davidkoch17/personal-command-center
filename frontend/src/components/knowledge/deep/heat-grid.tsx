import type { KnowledgeHeatGridSpec } from "@/lib/types"
import { cn } from "@/lib/utils"

const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1 })

/**
 * 2-D sensitivity as a heat table: red (worse) → green (better) by `better`,
 * the base-case cell outlined. Numbers are precomputed in the model.
 */
export function HeatGrid({ grid }: { grid: KnowledgeHeatGridSpec }) {
  const flat = grid.values.flat().filter((v): v is number => typeof v === "number")
  if (!grid.rows?.length || !grid.cols?.length || !flat.length) return null
  const min = Math.min(...flat)
  const max = Math.max(...flat)
  const higherBetter = (grid.better ?? "higher") === "higher"
  const [hr, hc] = grid.highlight ?? [-1, -1]

  function bg(v: number | null | undefined): string | undefined {
    if (typeof v !== "number" || max === min) return undefined
    const t = (v - min) / (max - min) // 0 = lowest
    const good = higherBetter ? t : 1 - t // 1 = best
    const a = Math.abs(good - 0.5) * 2 * 0.38 + 0.04
    return good >= 0.5 ? `rgb(var(--color-success) / ${a.toFixed(3)})` : `rgb(var(--color-danger) / ${a.toFixed(3)})`
  }

  return (
    <div>
      {grid.title && <div className="mb-1 text-[13px] font-semibold text-text">{grid.title}</div>}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-border">
              <th className="px-2 py-1.5 text-left text-[12px] font-medium text-text-secondary">
                {grid.row_label}
                {grid.col_label && <span className="text-text-label"> ↓ · {grid.col_label} →</span>}
              </th>
              {grid.cols.map((c) => (
                <th key={c} className="px-2 py-1.5 text-center text-[12px] font-medium text-text-secondary">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((r, i) => (
              <tr key={r} className="border-b border-border/60 last:border-0">
                <td className="whitespace-nowrap px-2 py-1.5 text-text-secondary">{r}</td>
                {grid.cols.map((c, j) => {
                  const v = grid.values[i]?.[j]
                  const base = i === hr && j === hc
                  return (
                    <td
                      key={c}
                      className={cn(
                        "px-2 py-1.5 text-center font-mono tabular-nums text-text",
                        base && "font-semibold outline outline-2 -outline-offset-2 outline-text",
                      )}
                      style={{ background: bg(v) }}
                      title={base ? "base case" : undefined}
                    >
                      {typeof v === "number" ? fmt(v) : "–"}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-[11px] text-text-label">
        {grid.unit && `${grid.unit} · `}
        {higherBetter ? "higher is better" : "lower is better"} · outlined = base case
      </p>
    </div>
  )
}
