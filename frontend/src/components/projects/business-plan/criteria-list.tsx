import { CheckCircle2, MinusCircle, XCircle } from "lucide-react"
import type { BpSummary, Scenario } from "@/hooks/useProjectOverview"
import { BpBlock } from "./shared"
import { SCENARIO_LABEL, fmtUnit, kpi, passes } from "./format"
import { selectedValues } from "./kpi-tiles"

/** Block 3 — go / no-go criteria with pass / fail for the selected scenario and set-up. */
export function CriteriaList({ bp, scenario, setupId }: { bp: BpSummary; scenario: Scenario; setupId: number | undefined }) {
  if (!bp.criteria?.length) return null
  const sel = selectedValues(bp, scenario, setupId) as Record<string, unknown>
  const rows = bp.criteria.map((c) => {
    const value = sel.isActive ? kpi(bp, c.kpi)?.values[scenario] : sel[c.kpi]
    return { c, value, unit: kpi(bp, c.kpi)?.unit, ok: passes(value, c.op, c.threshold) }
  })
  const met = rows.filter((r) => r.ok).length
  return (
    <BpBlock title="go / no-go criteria" meta={`${met}/${rows.length} met · ${SCENARIO_LABEL[scenario]}`}>
      <ul className="space-y-1.5">
        {rows.map(({ c, value, unit, ok }, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            {ok === true ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-label="met" />
            ) : ok === false ? (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-label="not met" />
            ) : (
              <MinusCircle className="mt-0.5 h-4 w-4 shrink-0 text-text-label" aria-label="no value" />
            )}
            <span className="min-w-0 flex-1 text-text">
              {c.label} <span className="font-mono text-xs text-text-label">{c.op} {fmtUnit(c.threshold, unit)}</span>
            </span>
            <span className="shrink-0 font-mono text-xs tabular-nums text-text-secondary">
              {value === undefined ? "not in set-up results" : fmtUnit(value as number | string, unit)}
            </span>
          </li>
        ))}
      </ul>
    </BpBlock>
  )
}
