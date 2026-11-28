import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import { Ban, CheckCircle2, ChevronDown, ChevronRight, Circle, Contrast, ExternalLink, MinusCircle } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { InlineMd } from "@/components/ui/inline-markdown"
import { daysUntil } from "@/components/todos/due"
import { TodoDialog } from "@/components/todos/todo-dialog"
import { stepDone } from "@/components/projects/header-chips"
import { useTodos, type Todo } from "@/hooks/useTodos"
import { ddmm, obsidianDocUrl, type Roadmap, type RoadmapStep } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"

/** What the detail section shows. `phase` / `ws` = null means "all". */
type Detail = { kind: "steps"; phase: string | null; ws: string | null } | { kind: "alt" }

interface Count {
  done: number
  total: number
  active: boolean // any step in progress
}

function count(steps: RoadmapStep[]): Count {
  return {
    done: steps.filter(stepDone).length,
    total: steps.length,
    active: steps.some((s) => s.status === "in_progress"),
  }
}

const EXPAND_ALL_UP_TO = 8

/** Status icon: done green check, in progress blue half, open grey circle, blocked red, skipped muted. */
function StepIcon({ status }: { status?: RoadmapStep["status"] }) {
  const cls = "mt-0.5 h-4 w-4 shrink-0"
  switch (status) {
    case "done":
      return <CheckCircle2 className={cn(cls, "text-success")} aria-label="done" />
    case "in_progress":
      return <Contrast className={cn(cls, "text-accent")} aria-label="in progress" />
    case "blocked":
      return <Ban className={cn(cls, "text-danger")} aria-label="blocked" />
    case "skipped":
      return <MinusCircle className={cn(cls, "text-text-label")} aria-label="skipped" />
    default:
      return <Circle className={cn(cls, "text-text-label")} aria-label="open" />
  }
}

/** Matrix cell: green all done, blue some done / in progress, grey none started, dash no steps. */
function Tile({ c, active, onClick, label }: { c: Count; active: boolean; onClick: () => void; label: string }) {
  if (c.total === 0) return <span className="block py-1 text-center font-mono text-xs text-text-label">–</span>
  const all = c.done === c.total
  const some = !all && (c.done > 0 || c.active)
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
        some && "border-accent/40 bg-accent/10 text-accent",
        !all && !some && "border-border bg-bg-panel text-text-secondary",
        active && "ring-2 ring-accent",
      )}
    >
      {c.done}/{c.total}
    </button>
  )
}

/** Opens a vault doc (`file.md#Heading`) in Obsidian. */
function DocLink({ vaultDir, doc, label = "Open in Obsidian" }: { vaultDir: string | null; doc?: string | null; label?: string }) {
  if (!doc || !vaultDir) return null
  return (
    <a
      href={obsidianDocUrl(vaultDir, doc)}
      title={doc}
      className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
    >
      <ExternalLink className="h-3 w-3" />
      {label}
    </a>
  )
}

/**
 * Roadmap panel for `_roadmap.json`: phase line (done / current / future,
 * gates between phases), workstream × phase matrix, and a detail section with
 * one card per step (what / why / status, linked to-do, Obsidian doc).
 * Phase states and counts are derived by the backend from the steps.
 */
export function RoadmapSwimlane({ roadmap, vaultDir }: { roadmap: Roadmap; vaultDir: string | null }) {
  const { phases, workstreams, steps, alternative, progress } = roadmap
  const current = roadmap.current_phase
  const [phaseFilter, setPhaseFilter] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail>({ kind: "steps", phase: current, ws: null })
  const detailRef = useRef<HTMLDivElement>(null)
  const todos = useTodos()
  const [editing, setEditing] = useState<Todo | null>(null)
  const todoById = useMemo(() => new Map((todos.data?.tasks ?? []).map((t) => [t.id, t])), [todos.data])

  const cell = (ph: string, ws: string) => count(steps.filter((s) => s.phase === ph && s.workstream === ws))
  const rowCount = (ws: string) => count(steps.filter((s) => s.workstream === ws))
  const phaseNo = (id: string | null) => (id ? phases.findIndex((p) => p.id === id) + 1 : 0)
  const phaseTitle = (id: string | null) => phases.find((p) => p.id === id)?.title ?? ""
  const wsTitle = (id: string | null) => workstreams.find((w) => w.id === id)?.title ?? ""
  const shownPhases = phaseFilter ? phases.filter((p) => p.id === phaseFilter) : phases

  function show(next: Detail) {
    setDetail(next)
    // Phones: the detail is below everything — bring it into view.
    if (typeof window !== "undefined" && window.innerWidth < 640) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }))
    }
  }

  function clickPhase(id: string) {
    if (phaseFilter === id) {
      setPhaseFilter(null)
      return
    }
    setPhaseFilter(id)
    show({ kind: "steps", phase: id, ws: null })
  }

  const isDetail = (phase: string | null, ws: string | null) =>
    detail.kind === "steps" && detail.phase === phase && detail.ws === ws

  const detailSteps: RoadmapStep[] =
    detail.kind === "alt"
      ? alternative?.steps ?? []
      : steps.filter((s) => (!detail.phase || s.phase === detail.phase) && (!detail.ws || s.workstream === detail.ws))
  const detailTitle =
    detail.kind === "alt"
      ? alternative?.title ?? "alternative"
      : `${detail.ws ? wsTitle(detail.ws) : "All workstreams"} · ${
          detail.phase ? `Phase ${phaseNo(detail.phase)} ${phaseTitle(detail.phase)}` : "all phases"
        }`
  const dc = count(detailSteps)
  const stepPct = progress.steps ? Math.round((progress.steps_done / progress.steps) * 100) : 0

  return (
    <Panel
      title="roadmap"
      statusDotColor="accent"
      meta={`${progress.phases_done} of ${progress.phases} phases done · ${stepPct} % of steps done`}
    >
      {/* 1. Phase line: horizontal on sm+, vertical on phones */}
      <ol className="mb-6 flex flex-col sm:flex-row sm:items-start">
        {phases.map((p, i) => {
          const last = i === phases.length - 1
          const filtered = phaseFilter === p.id
          return (
            <Fragment key={p.id}>
              <li className="relative flex min-w-0 gap-3 pb-4 sm:flex-1 sm:flex-col sm:items-center sm:gap-1.5 sm:pb-0 sm:text-center">
                {/* line to the next node */}
                {!last && (
                  <span
                    aria-hidden
                    className={cn(
                      "absolute",
                      "left-[7px] top-4 h-full w-0.5 sm:left-1/2 sm:top-[7px] sm:h-0.5 sm:w-full",
                      p.state === "done" ? "bg-success/60" : "bg-border",
                    )}
                  />
                )}
                <button
                  type="button"
                  onClick={() => clickPhase(p.id)}
                  aria-pressed={filtered}
                  aria-label={`Phase ${i + 1} ${p.title}: ${p.state}, ${p.done} of ${p.total} done${filtered ? " (filtered)" : ""}`}
                  className={cn(
                    "relative z-10 mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 transition-shadow sm:mt-0",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                    p.state === "done" && "border-success bg-success",
                    p.state === "current" && "border-accent bg-accent ring-4 ring-accent/20",
                    p.state === "future" && "border-text-label bg-bg-panel",
                    filtered && "outline outline-2 outline-offset-2 outline-text",
                  )}
                />
                <button type="button" onClick={() => clickPhase(p.id)} className="min-w-0 text-left focus-visible:outline-none sm:px-2 sm:text-center">
                  <span className={cn("block text-sm", p.state === "future" ? "text-text-secondary" : "text-text", filtered && "font-medium")}>
                    {p.title}
                  </span>
                  {p.timing && <span className="block font-mono text-[11px] text-text-label">{p.timing}</span>}
                  <span className="block font-mono text-[11px] tabular-nums text-text-secondary">
                    {p.done}/{p.total}
                  </span>
                </button>
              </li>
              {/* gate marker between this phase and the next */}
              {p.gate && !last && (
                <li
                  aria-label={`gate: ${p.gate}`}
                  className="relative flex items-center gap-2 pb-4 pl-[3px] sm:w-20 sm:shrink-0 sm:flex-col sm:gap-1 sm:pb-0 sm:pl-0"
                >
                  <span aria-hidden className="relative z-10 h-2.5 w-2.5 rotate-45 border border-warning bg-warning/30 sm:mt-[2px]" />
                  <span className="text-[11px] leading-tight text-warning sm:text-center">{p.gate}</span>
                </li>
              )}
            </Fragment>
          )
        })}
      </ol>
      {phaseFilter && (
        <p className="-mt-3 mb-3 text-xs text-text-secondary">
          showing phase {phaseNo(phaseFilter)} only ·{" "}
          <button type="button" onClick={() => setPhaseFilter(null)} className="text-accent hover:underline">
            show all phases
          </button>
        </p>
      )}

      {/* 2. Matrix: rows = workstreams, columns = phases */}
      {workstreams.length > 0 && (
        <>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full table-fixed border-separate border-spacing-1 text-sm">
              <thead>
                <tr>
                  <th className="w-[28%]" />
                  {shownPhases.map((p) => (
                    <th
                      key={p.id}
                      scope="col"
                      className={cn(
                        "truncate rounded-sm px-1 py-1 text-center text-[11px] font-medium text-text-label",
                        p.id === current && "bg-accent/10 text-text",
                      )}
                    >
                      {p.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {workstreams.map((w) => {
                  const rc = rowCount(w.id)
                  return (
                    <tr key={w.id}>
                      <th scope="row" className="pr-2 text-left align-middle font-normal">
                        <button
                          type="button"
                          onClick={() => show({ kind: "steps", phase: null, ws: w.id })}
                          aria-pressed={isDetail(null, w.id)}
                          className={cn(
                            "text-left text-sm hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                            isDetail(null, w.id) ? "text-accent" : "text-text",
                          )}
                        >
                          {w.title}
                        </button>
                        <span className="ml-1.5 font-mono text-[11px] text-text-label">
                          {rc.done}/{rc.total}
                        </span>
                        {w.doc && (
                          <span className="ml-2">
                            <DocLink vaultDir={vaultDir} doc={w.doc} label="doc" />
                          </span>
                        )}
                      </th>
                      {shownPhases.map((p) => (
                        <td key={p.id} className={cn("rounded-sm p-0.5", p.id === current && "bg-accent/5")}>
                          <Tile
                            c={cell(p.id, w.id)}
                            label={`${w.title} · ${p.title}`}
                            active={isDetail(p.id, w.id)}
                            onClick={() => show({ kind: "steps", phase: p.id, ws: w.id })}
                          />
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Phones: one list per workstream */}
          <div className="space-y-4 sm:hidden">
            {workstreams.map((w) => {
              const rc = rowCount(w.id)
              return (
                <div key={w.id}>
                  <div className="mb-1.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => show({ kind: "steps", phase: null, ws: w.id })}
                      className={cn("text-left text-sm", isDetail(null, w.id) ? "text-accent" : "text-text")}
                    >
                      {w.title}
                    </button>
                    <span className="font-mono text-[11px] text-text-label">
                      {rc.done}/{rc.total}
                    </span>
                    <DocLink vaultDir={vaultDir} doc={w.doc} label="doc" />
                  </div>
                  <div className="space-y-1">
                    {shownPhases.map((p) => {
                      const c = cell(p.id, w.id)
                      if (!c.total) return null
                      return (
                        <div key={p.id} className="flex items-center gap-2">
                          <span className={cn("min-w-0 flex-1 truncate text-xs", p.id === current ? "text-text" : "text-text-secondary")}>
                            {p.title}
                          </span>
                          <span className="w-16">
                            <Tile
                              c={c}
                              label={`${w.title} · ${p.title}`}
                              active={isDetail(p.id, w.id)}
                              onClick={() => show({ kind: "steps", phase: p.id, ws: w.id })}
                            />
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {/* Alternative path (e.g. wind-down) */}
      {alternative && (
        <button
          type="button"
          onClick={() => show({ kind: "alt" })}
          aria-pressed={detail.kind === "alt"}
          className={cn(
            "mt-3 flex w-full items-center justify-between gap-2 rounded-sm border border-dashed px-3 py-2 text-left text-sm",
            "hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
            detail.kind === "alt" ? "border-accent" : "border-border",
          )}
        >
          <span className="text-text-secondary">
            <span className="label mr-2">alternative</span>
            {alternative.title}
          </span>
          <span className="font-mono text-xs tabular-nums text-text-secondary">
            {count(alternative.steps).done}/{alternative.steps.length}
          </span>
        </button>
      )}

      {/* 3. Detail */}
      <div ref={detailRef} className="mt-5 scroll-mt-4">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2">
          <span className="text-sm font-medium text-text">{detailTitle}</span>
          <span className="font-mono text-xs tabular-nums text-text-secondary">
            {dc.done}/{dc.total} done
          </span>
        </div>
        {detailSteps.length === 0 ? (
          <p className="text-sm text-text-label">no steps here</p>
        ) : (
          <ul className="space-y-2">
            {detailSteps.map((s, i) => (
              <StepCard
                key={`${detail.kind}-${detail.kind === "steps" ? `${detail.phase}-${detail.ws}` : ""}-${s.id ?? i}`}
                step={s}
                defaultOpen={detailSteps.length <= EXPAND_ALL_UP_TO}
                vaultDir={vaultDir}
                todo={s.todo_id ? todoById.get(s.todo_id) : undefined}
                onOpenTodo={setEditing}
              />
            ))}
          </ul>
        )}
      </div>

      {editing && todos.data && (
        <TodoDialog
          key={editing.id}
          task={editing}
          areas={todos.data.areas}
          projects={todos.data.projects}
          defaultProject={todos.data.default_project}
          onClose={() => setEditing(null)}
        />
      )}
    </Panel>
  )
}

function StepCard({
  step,
  defaultOpen,
  vaultDir,
  todo,
  onOpenTodo,
}: {
  step: RoadmapStep
  defaultOpen: boolean
  vaultDir: string | null
  todo?: Todo
  onOpenTodo: (t: Todo) => void
}) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => setOpen(defaultOpen), [defaultOpen])
  const done = stepDone(step)
  const overdue = !!step.due && !done && daysUntil(step.due) < 0
  const bullets = [
    ["What", step.what],
    ["Why", step.why],
    ["Status", step.status_note],
  ].filter(([, v]) => v) as [string, string][]
  const hasBody = bullets.length > 0 || !!step.doc

  return (
    <li className="rounded-sm border border-border bg-bg px-3 py-2">
      <div className="flex items-start gap-2">
        <StepIcon status={step.status} />
        <button
          type="button"
          onClick={() => hasBody && setOpen((o) => !o)}
          aria-expanded={hasBody ? open : undefined}
          className={cn("flex min-w-0 flex-1 items-start gap-1 text-left text-sm", !hasBody && "cursor-default")}
        >
          <span className={cn("min-w-0 flex-1", done ? "text-text-secondary" : "text-text")}>{step.title}</span>
          {hasBody &&
            (open ? (
              <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-label" />
            ) : (
              <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-label" />
            ))}
        </button>
        {todo && (
          <button
            type="button"
            onClick={() => onOpenTodo(todo)}
            title={`open to-do: ${todo.title}`}
            className="shrink-0 rounded-sm border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-accent hover:bg-accent/20"
          >
            to-do
          </button>
        )}
        {step.due && (
          <span className={cn("w-12 shrink-0 text-right font-mono text-xs tabular-nums", overdue ? "text-danger" : "text-text-secondary")}>
            {ddmm(step.due)}
          </span>
        )}
      </div>
      {open && hasBody && (
        <div className="ml-6 mt-1.5 space-y-1">
          {bullets.length > 0 && (
            <ul className="space-y-0.5 text-xs text-text-secondary">
              {bullets.map(([k, v]) => (
                <li key={k}>
                  <span className="text-text-label">{k}:</span> <InlineMd text={v} />
                </li>
              ))}
            </ul>
          )}
          <DocLink vaultDir={vaultDir} doc={step.doc} />
        </div>
      )}
    </li>
  )
}
