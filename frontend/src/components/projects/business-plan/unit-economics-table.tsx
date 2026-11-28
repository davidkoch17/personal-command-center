import { useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import type { BpSummary, Scenario } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"
import { BpBlock, DetailNote } from "./shared"
import { SCENARIOS, SCENARIO_LABEL, fmtUnit, signTone } from "./format"

const TOTALS = new Set(["netrev", "contrib", "op"])

/** Block 11 — unit economics per car per month (collapsed by default), totals in bold. */
export function UnitEconomicsTable({ bp, scenario, setupId }: { bp: BpSummary; scenario: Scenario; setupId: number | undefined }) {
  const [open, setOpen] = useState(false)
  const rows = bp.unit_economics?.per_car_month ?? []
  if (!rows.length) return null
  return (
    <BpBlock title="unit economics per car per month">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-text"
      >
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        {open ? "Hide table" : `Show ${rows.length} lines`}
      </button>
      {open && (
        <div className="mt-3">
          <DetailNote bp={bp} setupId={setupId} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="text-[11px] text-text-label">
                  <th className="py-1 pr-3 text-left font-medium">Line item</th>
                  {SCENARIOS.map((sc) => (
                    <th key={sc} className={cn("px-2 py-1 text-right font-medium", sc === scenario && "text-text")}>
                      {SCENARIO_LABEL[sc]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const total = TOTALS.has(r.key)
                  return (
                    <tr key={r.key} className={cn("border-t border-border", total && "border-t-text/40 font-semibold")}>
                      <td className="py-1.5 pr-3 text-text">{r.label}</td>
                      {SCENARIOS.map((sc) => (
                        <td
                          key={sc}
                          className={cn(
                            "px-2 py-1.5 text-right font-mono tabular-nums",
                            sc === scenario && "bg-bg-panel-hover",
                            total ? signTone(r.values[sc]) : "text-text",
                          )}
                        >
                          {fmtUnit(r.values[sc] ?? null, r.unit)}
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </BpBlock>
  )
}
