import type { BpSummary, Scenario } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"
import { BpBlock, DetailNote, Waterfall } from "./shared"
import { SCENARIO_LABEL, eur, keur, signTone } from "./format"

/** Block 12 — peak funding explained: definition, note, bridge waterfall and table. */
export function PeakFunding({ bp, scenario, setupId }: { bp: BpSummary; scenario: Scenario; setupId: number | undefined }) {
  const pf = bp.peak_funding
  if (!pf) return null
  const bridge = pf.bridge?.[scenario]
  return (
    <BpBlock
      id="bp-peak-funding"
      title="peak funding explained"
      meta={
        bridge
          ? `${SCENARIO_LABEL[scenario]} · launch ${bridge.launch_month ?? "–"} · lowest cash ${bridge.lowest_cash_month ?? "–"}`
          : SCENARIO_LABEL[scenario]
      }
    >
      <DetailNote bp={bp} setupId={setupId} />
      {pf.definition && <p className="text-sm text-text-secondary">{pf.definition}</p>}
      {pf.not_to_confuse && (
        <p className="mt-2 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-text">
          <span className="font-medium">Not to confuse: </span>
          {pf.not_to_confuse}
        </p>
      )}
      {bridge?.steps?.length ? (
        <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="min-w-0">
            <Waterfall steps={bridge.steps} format={(v) => keur(v)} height={300} />
          </div>
          <table className="w-full self-start text-sm">
            <tbody>
              {bridge.steps.map((s, i) => (
                <tr key={i} className={cn("border-t border-border", s.total && "font-semibold")}>
                  <td className="py-1.5 pr-3 text-text">{s.label}</td>
                  <td className={cn("py-1.5 text-right font-mono tabular-nums", s.total ? "text-text" : signTone(s.value))}>
                    {eur(s.value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </BpBlock>
  )
}
