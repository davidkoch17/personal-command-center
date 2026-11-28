import { Circle } from "lucide-react"
import type { BpSummary } from "@/hooks/useProjectOverview"
import { BpBlock } from "./shared"

/** Block 10 — what would need to happen (item + effect) and the open questions. */
export function NeedsAndQuestions({ bp }: { bp: BpSummary }) {
  const needs = bp.what_would_need_to_happen ?? []
  const questions = bp.open_questions ?? []
  if (!needs.length && !questions.length) return null
  return (
    <BpBlock title="what would need to happen · open questions">
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <h4 className="mb-2 text-xs font-semibold text-text">What would need to happen</h4>
          <ul className="space-y-2">
            {needs.map((n, i) => (
              <li key={i} className="rounded-md border border-border bg-bg px-3 py-2 text-sm">
                <span className="text-text">{n.item}</span>
                <span className="mt-0.5 block text-xs text-text-secondary">→ {n.effect}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="mb-2 text-xs font-semibold text-text">Open questions</h4>
          <ul className="space-y-2">
            {questions.map((q, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-text">
                <Circle className="mt-0.5 h-4 w-4 shrink-0 text-text-label" aria-hidden />
                {q}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </BpBlock>
  )
}
