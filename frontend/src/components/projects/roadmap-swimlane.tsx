import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Ban, CheckCircle2, Circle, CircleDot, MinusCircle } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { InlineMd } from "@/components/ui/inline-markdown"
import { daysUntil } from "@/components/todos/due"
import { currentPhaseIndex, stepDone } from "@/components/projects/header-chips"
import { ddmm, type Roadmap, type RoadmapStep } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"

type Selection =
  | { kind: "phase"; phase: string }
  | { kind: "row"; ws: string }
  | { kind: "cell"; phase: string; ws: string }
  | { kind: "alt" }
  | null

interface Count {
  done: number
  total: number
}

function count(steps: RoadmapStep[]): Count {
  return { done: steps.filter(stepDone).length, total: steps.length }
}

function pct(c: Count): number {
  return c.total ? Math.round((c.done / c.total) * 100) : 0
}

/** Status icon for a roadmap step. */
function StepIcon({ status }: { status?: RoadmapStep["status"] }) {
  const cls = "mt-0.5 h-3.5 w-3.5 shrink-0"
  switch (status) {
    case "done":
      return <CheckCircle2 className={cn(cls, "text-success")} aria-label="done" />
    case "in_progress":
      return <CircleDot className={cn(cls, "text-accent")} aria-label="in progress" />
    case "blocked":
      return <Ban className={cn(cls, "text-danger")} aria-label="blocked" />
    case "skipped":
      return <MinusCircle className={cn(cls, "text-text-label")} aria-label="skipped" />
    default:
      return <Circle className={cn(cls, "text-text-label")} aria-label="open" />
  }
}

/** Cell / tile fill: all done, some done, none done, or no steps. */
function Tile({ c, active, onClick, label }: { c: Count; active: boolean; onClick: () => void; label: string }) {
  if (c.total === 0) return <span className="block text-center font-mono text-xs text-text-label">–</span>
  const all = c.done === c.total
  const some = c.done > 0 && !all
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={`${label}: ${c.done} of ${c.total} done`}
      className={cn(
        "w-full rounded-sm border px-2 py-1 text-center font-mono text-xs tabular-nums transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        all && "border-success/40 bg-success/15 text-success",
        some && "border-accent-dim/40 bg-accent-soft text-text",
        !all && !some && "border-border bg-bg-panel text-text-secondary",
        active && "ring-2 ring-accent",
      )}
    >
      {c.done}/{c.total}
    </button>
  )
}

/**
 * Roadmap from `_roadmap.json` (data contract A): phase stepper on top,
 * workstream × phase matrix below, drill-down list for whatever is clicked,
 * and the alternative path (e.g. wind-down) as a dashed row. Read-only.
 */
export function RoadmapSwimlane({ roadmap, todoIds }: { roadmap: Roadmap; todoIds: Set<string> }) {
  const { phases, workstreams, steps, alternative } = roadmap
  const current = currentPhaseIndex(roadmap)
  const [sel, setSel] = useState<Selection>(() => (current >= 0 ? { kind: "phase", phase: phases[current].id } : null))

  const stats = useMemo(() => {
    const byPhase = new Map(phases.map((p) => [p.id, count(steps.filter((s) => s.phase === p.id))]))
    const cell = (ph: string, ws: string) => count(steps.filter((s) => s.phase === ph && s.workstream === ws))
    const byRow = new Map(workstreams.map((w) => [w.id, count(steps.filter((s) => s.workstream === w.id))]))
    // Phases before the current one are done (all of them if nothing is open).
    const phasesDone = current < 0 ? phases.length : current
    return { byPhase, byRow, cell, all: count(steps), phasesDone }
  }, [phases, workstreams, steps, current])

  const toggle = (next: Selection) =>
    setSel((prev) => (prev && next && JSON.stringify(prev) === JSON.stringify(next) ? null : next))
  const isSel = (s: Selection) => !!sel && JSON.stringify(sel) === JSON.stringify(s)

  const drill: { title: string; items: RoadmapStep[] } | null = useMemo(() => {
    if (!sel) return null
    const ph = (id: string) => phases.find((p) => p.id === id)?.title ?? id
    const ws = (id: string) => workstreams.find((w) => w.id === id)?.title ?? id
    switch (sel.kind) {
      case "phase":
        return { title: ph(sel.phase), items: steps.filter((s) => s.phase === sel.phase) }
      case "row":
        return { title: ws(sel.ws), items: steps.filter((s) => s.workstream === sel.ws) }
      case "cell":
        return {
          title: `${ws(sel.ws)} · ${ph(sel.phase)}`,
          items: steps.filter((s) => s.phase === sel.phase && s.workstream === sel.ws),
        }
      case "alt":
        return alternative ? { title: alternative.title, items: alternative.steps } : null
    }
  }, [sel, phases, workstreams, steps, alternative])

  const altCount = alternative ? count(alternative.steps) : null

  return (
    <Panel
      title="roadmap"
      statusDotColor="accent"
      meta={`${stats.phasesDone} of ${phases.length} phases done · ${pct(stats.all)} % of steps`}
    >
      {/* Phase stepper: horizontal on sm+, vertical on phones */}
      <ol className="mb-5 flex flex-col gap-3 sm:flex-row sm:gap-0">
        {phases.map((p, i) => {
          const c = stats.byPhase.get(p.id) ?? { done: 0, total: 0 }
          const state = current < 0 || i < current ? "done" : i === current ? "current" : "upcoming"
          return (
            <li key={p.id} className="relative flex min-w-0 flex-1 gap-3 sm:flex-col sm:gap-2 sm:pr-3">
              {/* connector line (to the next phase) */}
              {i < phases.length - 1 && (
                <span
                  aria-hidden
                  className={cn(
                    "absolute bg-border",
                    "left-[6px] top-4 h-[calc(100%-4px)] w-px sm:left-4 sm:top-[6px] sm:h-px sm:w-full",
                    state === "done" && "bg-success/60",
                  )}
                />
              )}
              <button
                type="button"
                onClick={() => toggle({ kind: "phase", phase: p.id })}
                aria-pressed={isSel({ kind: "phase", phase: p.id })}
                aria-label={`phase ${p.title}: ${c.done} of ${c.total} steps done`}
                className={cn(
                  "relative z-10 mt-0.5 h-[13px] w-[13px] shrink-0 rounded-full border-2 transition-colors sm:mt-0",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                  state === "done" && "border-success bg-success",
                  state === "current" && "border-accent bg-bg-panel ring-2 ring-accent/40",
                  state === "upcoming" && "border-text-label bg-bg-panel",
                )}
              />
              {p.gate && (
                <span
                  aria-hidden
                  title={`gate: ${p.gate}`}
                  className="absolute z-10 hidden h-2.5 w-2.5 rotate-45 border border-warning bg-warning/20 sm:right-1 sm:top-[2px] sm:block"
                />
              )}
              <button
                type="button"
                onClick={() => toggle({ kind: "phase", phase: p.id })}
                className="min-w-0 text-left focus-visible:outline-none"
              >
                <span className={cn("block text-sm", state === "upcoming" ? "text-text-secondary" : "text-text", isSel({ kind: "phase", phase: p.id }) && "underline underline-offset-4")}>
                  {p.title}
                </span>
                {p.timing && <span className="block font-mono text-[11px] text-text-label">{p.timing}</span>}
                <span className="mt-1 flex items-center gap-2">
                  <span className="h-1 w-16 overflow-hidden rounded-full bg-border">
                    <span className={cn("block h-full", state === "done" ? "bg-success" : "bg-accent")} style={{ width: `${pct(c)}%` }} />
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-text-secondary">
                    {c.done}/{c.total}
                  </span>
                </span>
                {p.gate && (
                  <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-warning">
                    <span aria-hidden className="inline-block h-2 w-2 rotate-45 border border-warning bg-warning/20" />
                    gate: {p.gate}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ol>

      {/* Matrix: rows = workstreams, columns = phases (table on sm+) */}
      {workstreams.length > 0 && (
        <>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full border-separate border-spacing-1 text-sm">
              <thead>
                <tr>
                  <th className="w-1/4" />
                  {phases.map((p, i) => (
                    <th
                      key={p.id}
                      scope="col"
                      className={cn("rounded-sm px-1 py-1 text-left text-[11px] font-medium text-text-label", i === current && "bg-accent-soft/60 text-text")}
                    >
                      {p.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {workstreams.map((w) => (
                  <tr key={w.id}>
                    <th scope="row" className="pr-2 text-left font-normal">
                      <button
                        type="button"
                        onClick={() => toggle({ kind: "row", ws: w.id })}
                        aria-pressed={isSel({ kind: "row", ws: w.id })}
                        className={cn("text-left text-sm text-text hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50", isSel({ kind: "row", ws: w.id }) && "text-accent")}
                      >
                        {w.title}
                      </button>
                      <span className="ml-2 font-mono text-[11px] text-text-label">
                        {stats.byRow.get(w.id)?.done}/{stats.byRow.get(w.id)?.total}
                      </span>
                    </th>
                    {phases.map((p, i) => (
                      <td key={p.id} className={cn("rounded-sm p-0.5", i === current && "bg-accent-soft/30")}>
                        <Tile
                          c={stats.cell(p.id, w.id)}
                          label={`${w.title} · ${p.title}`}
                          active={isSel({ kind: "cell", phase: p.id, ws: w.id })}
                          onClick={() => toggle({ kind: "cell", phase: p.id, ws: w.id })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phones: one list per workstream */}
          <div className="space-y-3 sm:hidden">
            {workstreams.map((w) => (
              <div key={w.id}>
                <button
                  type="button"
                  onClick={() => toggle({ kind: "row", ws: w.id })}
                  className="mb-1 text-sm text-text"
                >
                  {w.title}{" "}
                  <span className="font-mono text-[11px] text-text-label">
                    {stats.byRow.get(w.id)?.done}/{stats.byRow.get(w.id)?.total}
                  </span>
                </button>
                <div className="grid grid-cols-2 gap-1.5">
                  {phases.map((p) => {
                    const c = stats.cell(p.id, w.id)
                    if (!c.total) return null
                    return (
                      <div key={p.id} className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-[11px] text-text-secondary">{p.title}</span>
                        <span className="w-14">
                          <Tile
                            c={c}
                            label={`${w.title} · ${p.title}`}
                            active={isSel({ kind: "cell", phase: p.id, ws: w.id })}
                            onClick={() => toggle({ kind: "cell", phase: p.id, ws: w.id })}
                          />
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Alternative path (e.g. wind-down) */}
      {alternative && altCount && (
        <button
          type="button"
          onClick={() => toggle({ kind: "alt" })}
          aria-pressed={isSel({ kind: "alt" })}
          className={cn(
            "mt-3 flex w-full items-center justify-between gap-2 rounded-sm border border-dashed border-border px-3 py-2 text-left text-sm",
            "hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
            isSel({ kind: "alt" }) && "border-accent",
          )}
        >
          <span className="text-text-secondary">
            <span className="label mr-2">alternative</span>
            {alternative.title}
          </span>
          <span className="font-mono text-xs tabular-nums text-text-secondary">
            {altCount.done}/{altCount.total}
          </span>
        </button>
      )}

      {/* Drill-down */}
      {drill && (
        <div className="mt-4 rounded-sm border border-border bg-bg p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-text">{drill.title}</span>
            <span className="font-mono text-xs text-text-secondary">
              {count(drill.items).done}/{drill.items.length} done
            </span>
          </div>
          {drill.items.length === 0 ? (
            <p className="text-sm text-text-label">no steps</p>
          ) : (
            <ul className="space-y-1.5">
              {drill.items.map((s, i) => {
                const overdue = !!s.due && !stepDone(s) && daysUntil(s.due) < 0
                return (
                  <li key={s.id ?? i} className="flex items-start gap-2 text-sm">
                    <StepIcon status={s.status} />
                    <span className="min-w-0 flex-1">
                      <span className={cn(stepDone(s) ? "text-text-secondary line-through" : "text-text")}>{s.title}</span>
                      {s.notes && (
                        <span className="block text-xs text-text-secondary">
                          <InlineMd text={s.notes} />
                        </span>
                      )}
                    </span>
                    {s.due && (
                      <span className={cn("shrink-0 font-mono text-xs tabular-nums", overdue ? "text-danger" : "text-text-secondary")}>
                        {ddmm(s.due)}
                      </span>
                    )}
                    {s.todo_id && todoIds.has(s.todo_id) && (
                      <Link to="/todos?view=all" className="shrink-0 font-mono text-xs text-accent hover:underline">
                        open to-do
                      </Link>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </Panel>
  )
}
