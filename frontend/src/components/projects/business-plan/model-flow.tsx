import { ArrowRight } from "lucide-react"
import type { BpSummary } from "@/hooks/useProjectOverview"
import { BpBlock } from "./shared"

/** Which model sheet a flow step belongs to (matched on the step name). */
export function sheetForStep(step: string): string {
  const s = step.toLowerCase()
  if (s.startsWith("input")) return "Inputs"
  if (s.includes("unit economics")) return "Unit_Economics"
  if (s.includes("fleet") || s.includes("company")) return "Unit_Economics"
  if (s.includes("set-up") || s.includes("setup") || s.includes("funding")) return "Setup_Funding"
  if (s.includes("monthly")) return "Monthly"
  if (s.includes("output")) return "Outputs"
  return "Outputs"
}

/** Block 13 — how the model works: six steps as boxes with arrows; each opens its sheet in block 14. */
export function ModelFlow({ bp, onOpenSheet }: { bp: BpSummary; onOpenSheet: (sheet: string) => void }) {
  const steps = bp.model_flow ?? []
  if (!steps.length) return null
  return (
    <BpBlock title="how the model works">
      <ol className="flex flex-col gap-2 lg:flex-row lg:items-stretch">
        {steps.map((s, i) => (
          <li key={i} className="flex min-w-0 flex-1 flex-col gap-2 lg:flex-row lg:items-center">
            <button
              type="button"
              onClick={() => onOpenSheet(sheetForStep(s.step))}
              title={`open the ${sheetForStep(s.step)} sheet below`}
              className="h-full w-full rounded-md border border-border bg-bg px-3 py-2.5 text-left transition-colors hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info/50"
            >
              <span className="block text-xs font-semibold text-text">
                <span className="mr-1 font-mono text-text-label">{i + 1}</span>
                {s.step}
              </span>
              <span className="mt-1 block text-[11px] leading-relaxed text-text-secondary">{s.text}</span>
              <span className="mt-1.5 block text-[11px] text-info">sheet: {sheetForStep(s.step)}</span>
            </button>
            {i < steps.length - 1 && <ArrowRight className="mx-auto h-4 w-4 shrink-0 rotate-90 text-text-label lg:rotate-0" aria-hidden />}
          </li>
        ))}
      </ol>
    </BpBlock>
  )
}
