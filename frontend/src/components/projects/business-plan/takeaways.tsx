import type { BpSummary } from "@/hooks/useProjectOverview"
import { BpBlock } from "./shared"

/** Block 5 — key takeaways as a 3 × 2 grid of cards. */
export function Takeaways({ bp }: { bp: BpSummary }) {
  const items = bp.takeaways ?? []
  if (!items.length) return null
  return (
    <BpBlock title="key takeaways">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((t, i) => (
          <div key={i} className="rounded-md border border-border bg-bg px-3 py-2.5">
            <p className="text-sm font-semibold leading-snug text-text">{t.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">{t.text}</p>
          </div>
        ))}
      </div>
    </BpBlock>
  )
}
