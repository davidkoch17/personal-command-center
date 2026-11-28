import type { BpSummary, Scenario } from "@/hooks/useProjectOverview"
import { BpBlock, DetailNote, Waterfall } from "./shared"
import { SCENARIO_LABEL, num } from "./format"

/** Block 4 — hourly waterfall (€ per online hour) plus the why-it-fails bullets. */
export function WhyItFails({ bp, scenario, setupId }: { bp: BpSummary; scenario: Scenario; setupId: number | undefined }) {
  const steps = bp.unit_economics?.waterfall_per_online_hour?.[scenario]
  const why = bp.why_it_fails ?? []
  if (!steps?.length && !why.length) return null
  return (
    <BpBlock title="why it fails: one online hour" meta={`€ per online hour · ${SCENARIO_LABEL[scenario]}`}>
      <DetailNote bp={bp} setupId={setupId} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {steps?.length ? (
          <div className="min-w-0">
            <Waterfall steps={steps} format={(v) => `${num(v, 2)} €`} height={280} />
          </div>
        ) : (
          <div />
        )}
        {why.length > 0 && (
          <ul className="list-disc space-y-2 pl-4 text-sm text-text-secondary marker:text-text-label">
            {why.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
      </div>
    </BpBlock>
  )
}
