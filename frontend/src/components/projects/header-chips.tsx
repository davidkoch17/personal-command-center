import type { ReactNode } from "react"
import { daysUntil } from "@/components/todos/due"
import { parseRoadmap } from "@/components/projects/roadmap-panel"
import { ddmm, type ProjectOverview, type Roadmap, type RoadmapStep } from "@/hooks/useProjectOverview"
import type { Todo } from "@/hooks/useTodos"
import { cn } from "@/lib/utils"

type Tone = "default" | "accent" | "warning" | "danger" | "success"

/** Small header chip: label + value, consistent with the Cockpit tags. */
export function Chip({
  label,
  children,
  tone = "default",
  title,
}: {
  label?: string
  children: ReactNode
  tone?: Tone
  title?: string
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 truncate rounded-sm border px-2 py-0.5 text-xs",
        tone === "default" && "border-border bg-bg-panel text-text",
        tone === "accent" && "border-accent-dim/40 bg-accent-soft text-text",
        tone === "warning" && "border-warning/30 bg-warning/10 text-warning",
        tone === "danger" && "border-danger/30 bg-danger/10 text-danger",
        tone === "success" && "border-success/30 bg-success/10 text-success",
      )}
    >
      {label && <span className="label !text-[10px]">{label}</span>}
      <span className="truncate">{children}</span>
    </span>
  )
}

/** Done for roadmap purposes: done or deliberately skipped. */
export function stepDone(s: RoadmapStep): boolean {
  return s.status === "done" || s.status === "skipped"
}

/** Index of the current phase: first phase with any not-done step (−1 = all done). */
export function currentPhaseIndex(rm: Roadmap): number {
  return rm.phases.findIndex((p) => rm.steps.some((s) => s.phase === p.id && !stepDone(s)))
}

/** Titles like "Phase 1 – Decide" would read "Phase 2 of 8 · Phase 1 – Decide": drop the prefix. */
function cleanPhaseTitle(title: string): string {
  return title.replace(/\*\*/g, "").replace(/^phase\s+\d+\s*[–—:-]\s*/i, "").trim()
}

/** "Phase N of M · title" from `_roadmap.json`, else from the `## 🗺` list. */
function phaseInfo(ov: ProjectOverview): { n: number; m: number; title: string } | null {
  if (ov.roadmap && ov.roadmap.phases.length) {
    const i = currentPhaseIndex(ov.roadmap)
    if (i < 0) return null
    return { n: i + 1, m: ov.roadmap.phases.length, title: cleanPhaseTitle(ov.roadmap.phases[i].title) }
  }
  if (ov.roadmap_md) {
    const phases = parseRoadmap(ov.roadmap_md)
    const i = phases.findIndex((p) => !p.done)
    if (i < 0 || !phases.length) return null
    return { n: i + 1, m: phases.length, title: cleanPhaseTitle(phases[i].title) }
  }
  return null
}

const EUR = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** First words of a title, for the compact deadline chips. */
function shortTitle(t: string, max = 28): string {
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

/**
 * Decision-first header chips: current roadmap phase, open decision, project
 * cash, and the next three dated open to-dos (overdue in red).
 */
export function HeaderChips({ ov, todos }: { ov: ProjectOverview; todos: Todo[] }) {
  const phase = phaseInfo(ov)
  const deadlines = todos
    .filter((t) => t.due && t.status !== "done")
    .sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""))
    .slice(0, 3)
  if (!phase && !ov.decision && ov.cash_balance == null && deadlines.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {phase && (
        <Chip label="phase" tone="accent" title={`current roadmap phase: ${phase.title}`}>
          {phase.n} of {phase.m} · {phase.title}
        </Chip>
      )}
      {ov.decision && (
        <Chip
          label="decision"
          tone={ov.decision_due && daysUntil(ov.decision_due) < 0 ? "danger" : "warning"}
          title={ov.decision_due ? `decide by ${ov.decision_due}` : undefined}
        >
          {ov.decision}
          {ov.decision_due && ` · due ${ddmm(ov.decision_due)}`}
        </Chip>
      )}
      {ov.cash_balance != null && (
        <Chip label="cash" title={ov.cash_source ?? undefined}>
          <span className="font-mono tabular-nums">{EUR.format(ov.cash_balance)} €</span>
          {ov.cash_as_of && <span className="text-text-secondary"> · as of {ddmm(ov.cash_as_of)}</span>}
        </Chip>
      )}
      {deadlines.map((t) => {
        const overdue = daysUntil(t.due!) < 0
        return (
          <Chip key={t.id} tone={overdue ? "danger" : "default"} title={`${t.title} — due ${t.due}`}>
            <span className="font-mono tabular-nums">{ddmm(t.due)}</span> {shortTitle(t.title)}
          </Chip>
        )
      })}
    </div>
  )
}
