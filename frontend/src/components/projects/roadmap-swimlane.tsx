import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import { Ban, Check, CheckCircle2, Circle, Contrast, ExternalLink, MinusCircle, MoreHorizontal } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { InlineMd } from "@/components/ui/inline-markdown"
import { daysUntil } from "@/components/todos/due"
import { TodoDialog } from "@/components/todos/todo-dialog"
import { stepDone } from "@/components/projects/header-chips"
import { useTodos, type Todo } from "@/hooks/useTodos"
import {
  ddmm,
  obsidianDocUrl,
  useSetRoadmapStep,
  type Roadmap,
  type RoadmapStep,
  type RoadmapStepPatch,
  type RoadmapStepStatus,
} from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"

/** What the detail box shows; null = nothing selected. */
type Selection =
  | { kind: "cell"; phase: string; ws: string }
  | { kind: "phase"; phase: string }
  | { kind: "row"; ws: string }
  | { kind: "alt" }
  | null

type CellState = "done" | "progress" | "open" | "empty"

interface Count {
  done: number
  total: number
  state: CellState
}

function count(steps: RoadmapStep[]): Count {
  const done = steps.filter(stepDone).length
  const total = steps.length
  const state: CellState =
    total === 0
      ? "empty"
      : done === total
        ? "done"
        : done > 0 || steps.some((s) => s.status === "in_progress")
          ? "progress"
          : "open"
  return { done, total, state }
}

const sameSel = (a: Selection, b: Selection) => JSON.stringify(a) === JSON.stringify(b)

/** Status icon: done green check, in progress blue half, open grey circle, blocked red, skipped muted. */
function StepIcon({ status }: { status?: RoadmapStep["status"] }) {
  const cls = "mt-0.5 h-4 w-4 shrink-0"
  switch (status) {
    case "done":
      return <CheckCircle2 className={cn(cls, "text-success")} aria-label="done" />
    case "in_progress":
      return <Contrast className={cn(cls, "text-info")} aria-label="in progress" />
    case "blocked":
      return <Ban className={cn(cls, "text-danger")} aria-label="blocked" />
    case "skipped":
      return <MinusCircle className={cn(cls, "text-text-label")} aria-label="skipped" />
    default:
      return <Circle className={cn(cls, "text-text-label")} aria-label="open" />
  }
}

const TILE_STATE: Record<Exclude<CellState, "empty">, string> = {
  done: "border-success/60 bg-success/25 text-success",
  progress: "border-info/60 bg-info/20 text-info",
  open: "border-border bg-bg-panel text-text-secondary",
}

/** Matrix tile: equal size, rounded, "done/total" in monospace; a plain dash when there are no steps. */
function Tile({ c, selected, onClick, label }: { c: Count; selected: boolean; onClick: () => void; label: string }) {
  if (c.state === "empty") {
    return <span className="flex h-12 items-center justify-center font-code text-xs text-text-label">–</span>
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      aria-label={`${label}: ${c.done} of ${c.total} done`}
      className={cn(
        "flex h-12 w-full items-center justify-center rounded-md border font-code text-xs tabular-nums transition-colors",
        "hover:brightness-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info/50",
        TILE_STATE[c.state],
        selected && "ring-2 ring-text/40 ring-offset-1 ring-offset-bg-panel",
      )}
    >
      {c.done}/{c.total}
    </button>
  )
}

/** Opens a vault doc (`file.md#Heading`, relative to the project folder) in Obsidian. */
function DocLink({ vaultDir, doc, label = "Open in Obsidian" }: { vaultDir: string | null; doc?: string | null; label?: string }) {
  if (!doc || !vaultDir) return null
  return (
    <a href={obsidianDocUrl(vaultDir, doc)} title={doc} className="inline-flex items-center gap-1 text-xs text-info hover:underline">
      <ExternalLink className="h-3 w-3" />
      {label}
    </a>
  )
}

/**
 * Roadmap from `_roadmap.json`: phase line on top, the workstream × phase
 * matrix as the main element (legend + alternative row below), and a detail
 * box that lists the steps of the clicked cell, phase, workstream or the
 * alternative. Phase states and counts come from the backend.
 */
export function RoadmapSwimlane({
  roadmap,
  vaultDir,
  projectId,
}: {
  roadmap: Roadmap
  vaultDir: string | null
  projectId: string
}) {
  const { phases, workstreams, steps, alternative, progress } = roadmap
  const current = roadmap.current_phase
  const [sel, setSel] = useState<Selection>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  const todos = useTodos()
  const [editing, setEditing] = useState<Todo | null>(null)
  const todoById = useMemo(() => new Map((todos.data?.tasks ?? []).map((t) => [t.id, t])), [todos.data])
  const setStep = useSetRoadmapStep(projectId)

  const phaseIdx = (id: string) => phases.findIndex((p) => p.id === id)
  const phaseLabel = (id: string) => {
    const i = phaseIdx(id)
    return i >= 0 ? `${i} · ${phases[i].title}` : id
  }
  const wsTitle = (id: string) => workstreams.find((w) => w.id === id)?.title ?? id
  const cell = (ph: string, ws: string) => count(steps.filter((s) => s.phase === ph && s.workstream === ws))

  function select(next: Selection) {
    setSel((prev) => (sameSel(prev, next) ? null : next))
    // Phones: the detail box is below the matrix list — bring it into view.
    if (typeof window !== "undefined" && window.innerWidth < 640) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }))
    }
  }
  const isSel = (s: Selection) => sameSel(sel, s)

  const detail = useMemo(() => {
    if (!sel) return null
    switch (sel.kind) {
      case "cell":
        return {
          title: `${phaseLabel(sel.phase)} · ${wsTitle(sel.ws)}`,
          items: steps.filter((s) => s.phase === sel.phase && s.workstream === sel.ws),
        }
      case "phase":
        return { title: `${phaseLabel(sel.phase)} · all workstreams`, items: steps.filter((s) => s.phase === sel.phase) }
      case "row":
        return { title: `${wsTitle(sel.ws)} · all phases`, items: steps.filter((s) => s.workstream === sel.ws) }
      case "alt":
        return alternative ? { title: alternative.title, items: alternative.steps } : null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, steps, alternative])

  const stepPct = progress.steps ? Math.round((progress.steps_done / progress.steps) * 100) : 0
  const altCount = alternative ? count(alternative.steps) : null
  const altLabel = alternative
    ? /^alternative\b/i.test(alternative.title)
      ? alternative.title
      : `Alternative – ${alternative.title}`
    : ""

  return (
    <Panel
      title="roadmap"
      statusDotColor="accent"
      meta={`${progress.phases_done} of ${progress.phases} phases done · ${stepPct} % of steps done`}
    >
      {/* A. Phase line: horizontal on sm+, vertical on phones */}
      <ol className="mb-8 flex flex-col sm:flex-row sm:items-start">
        {phases.map((p, i) => {
          const last = i === phases.length - 1
          const selected = isSel({ kind: "phase", phase: p.id })
          return (
            <Fragment key={p.id}>
              <li className="relative flex min-w-0 gap-3 pb-5 sm:flex-1 sm:flex-col sm:items-center sm:gap-2 sm:pb-0 sm:text-center">
                {!last && (
                  <span
                    aria-hidden
                    className={cn(
                      "absolute left-[7px] top-4 h-full w-0.5 sm:left-1/2 sm:top-[7px] sm:h-0.5 sm:w-full",
                      p.state === "done" ? "bg-success/50" : "bg-border",
                    )}
                  />
                )}
                <button
                  type="button"
                  onClick={() => select({ kind: "phase", phase: p.id })}
                  aria-pressed={selected}
                  aria-label={`Phase ${i} ${p.title}: ${p.state}, ${p.done} of ${p.total} done`}
                  className={cn(
                    "relative z-10 mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 sm:mt-0",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info/50",
                    p.state === "done" && "border-success bg-success",
                    p.state === "current" && "border-info bg-info ring-4 ring-info/20",
                    p.state === "future" && "border-text-label bg-bg-panel",
                    selected && "outline outline-2 outline-offset-2 outline-text/40",
                  )}
                />
                <button
                  type="button"
                  onClick={() => select({ kind: "phase", phase: p.id })}
                  className="min-w-0 text-left focus-visible:outline-none sm:px-1 sm:text-center"
                >
                  <span className={cn("block text-sm", p.state === "future" ? "text-text-secondary" : "font-medium text-text")}>
                    {p.title}
                  </span>
                  {p.timing && <span className="block text-[11px] text-text-label">{p.timing}</span>}
                  <span className="block font-code text-[11px] tabular-nums text-text-secondary">
                    {p.done}/{p.total}
                  </span>
                </button>
              </li>
              {p.gate && (
                <li
                  aria-label={`decision gate: ${p.gate}`}
                  className={cn(
                    "relative flex items-center gap-2 pb-5 pl-[3px] sm:w-16 sm:shrink-0 sm:flex-col sm:gap-1.5 sm:pb-0 sm:pl-0",
                  )}
                >
                  {!last && <span aria-hidden className="absolute hidden h-0.5 w-full bg-border sm:left-0 sm:top-[7px] sm:block" />}
                  <span aria-hidden className="relative z-10 h-2.5 w-2.5 rotate-45 border border-warning bg-warning/30 sm:mt-[3px]" />
                  <span className="text-[11px] leading-tight text-warning sm:text-center">{p.gate}</span>
                </li>
              )}
            </Fragment>
          )
        })}
      </ol>

      {/* B. Matrix (desktop / tablet) */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[640px] table-fixed border-separate border-spacing-x-1.5 border-spacing-y-1.5">
          <colgroup>
            <col className="w-[22%]" />
            {phases.map((p) => (
              <col key={p.id} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th />
              {phases.map((p, i) => (
                <th
                  key={p.id}
                  scope="col"
                  className={cn(
                    "rounded-md px-1 py-1.5 text-center align-top font-normal",
                    p.id === current && "bg-bg-panel-hover",
                  )}
                >
                  <span className="block text-[13px] font-semibold leading-snug text-text">
                    {i} · {p.title}
                  </span>
                  <span className="block text-[11px] leading-tight text-text-label">
                    {p.timing}
                    {p.gate && <span className="text-warning"> · {p.gate}</span>}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {workstreams.map((w) => (
              <tr key={w.id}>
                <th scope="row" className="pr-3 text-left align-middle font-normal">
                  <button
                    type="button"
                    onClick={() => select({ kind: "row", ws: w.id })}
                    aria-pressed={isSel({ kind: "row", ws: w.id })}
                    className={cn(
                      "text-left text-[13px] font-semibold leading-snug text-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info/50",
                      isSel({ kind: "row", ws: w.id }) && "underline",
                    )}
                  >
                    {w.title}
                  </button>
                  {w.doc && (
                    <span className="mt-0.5 block">
                      <DocLink vaultDir={vaultDir} doc={w.doc} label="doc" />
                    </span>
                  )}
                </th>
                {phases.map((p) => (
                  <td key={p.id} className="align-middle">
                    <Tile
                      c={cell(p.id, w.id)}
                      label={`${p.title} · ${w.title}`}
                      selected={isSel({ kind: "cell", phase: p.id, ws: w.id })}
                      onClick={() => select({ kind: "cell", phase: p.id, ws: w.id })}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* B. Matrix (phones): stacked cards per workstream */}
      <div className="space-y-3 sm:hidden">
        {workstreams.map((w) => (
          <div key={w.id} className="rounded-md border border-border p-3">
            <button
              type="button"
              onClick={() => select({ kind: "row", ws: w.id })}
              className="mb-2 text-left text-sm font-medium text-text"
            >
              {w.title}
            </button>
            <div className="grid grid-cols-3 gap-1.5">
              {phases.map((p, i) => {
                const c = cell(p.id, w.id)
                if (c.state === "empty") return null
                return (
                  <div key={p.id} className="min-w-0">
                    <span className={cn("block truncate text-[10px]", p.id === current ? "text-text" : "text-text-label")}>
                      {i} · {p.title}
                    </span>
                    <Tile
                      c={c}
                      label={`${p.title} · ${w.title}`}
                      selected={isSel({ kind: "cell", phase: p.id, ws: w.id })}
                      onClick={() => select({ kind: "cell", phase: p.id, ws: w.id })}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Legend */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border border-success/60 bg-success/25" /> done
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border border-info/60 bg-info/20" /> in progress
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border border-border bg-bg-panel" /> not started
        </span>
        {phases.some((p) => p.gate) && <span className="text-warning">G1 / G2 = decision gates</span>}
      </div>

      {/* Alternative path */}
      {alternative && altCount && (
        <button
          type="button"
          onClick={() => select({ kind: "alt" })}
          aria-pressed={isSel({ kind: "alt" })}
          className={cn(
            "mt-3 flex w-full items-center justify-between gap-3 rounded-md border border-dashed px-3 py-2.5 text-left text-sm transition-colors",
            "hover:bg-bg-panel-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info/50",
            isSel({ kind: "alt" }) ? "border-text/40" : "border-border",
          )}
        >
          <span className="text-text">{altLabel}</span>
          <span className="font-code text-xs tabular-nums text-text-secondary">
            {altCount.done}/{altCount.total}
          </span>
        </button>
      )}

      {/* C. Detail */}
      <div ref={detailRef} className="mt-5 min-h-[88px] scroll-mt-4 rounded-md border border-border p-4">
        {!detail ? (
          <p className="text-sm text-text-secondary">Click a cell to see its steps.</p>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-text">{detail.title}</span>
              <span className="font-code text-xs tabular-nums text-text-secondary">
                {count(detail.items).done}/{detail.items.length} done
              </span>
            </div>
            {detail.items.length === 0 ? (
              <p className="text-sm text-text-label">no steps here</p>
            ) : (
              <ul className="space-y-2">
                {detail.items.map((s, i) => (
                  <StepCard
                    key={s.id ?? i}
                    step={s}
                    vaultDir={vaultDir}
                    todo={s.todo_id ? todoById.get(s.todo_id) : undefined}
                    onOpenTodo={setEditing}
                    onSetStatus={setStep}
                  />
                ))}
              </ul>
            )}
          </>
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

const STATUS_LABEL: Record<RoadmapStepStatus, string> = {
  open: "open",
  in_progress: "in progress",
  done: "done",
  blocked: "blocked",
  skipped: "skipped",
}
const MENU_STATUSES: RoadmapStepStatus[] = ["open", "in_progress", "done", "blocked", "skipped"]
/** A note the toggle wrote itself ("Done 11.12.2026"); cleared again when the step is reopened. */
const AUTO_DONE_NOTE = /^Done \d{2}\.\d{2}\.\d{4}$/

function todayDmy(): string {
  const d = new Date()
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`
}

/** The patch for moving `step` to `status`, with the automatic "Done DD.MM.YYYY" note. */
function stepPatch(step: RoadmapStep, status: RoadmapStepStatus): RoadmapStepPatch {
  const p: RoadmapStepPatch = { stepId: step.id!, status }
  const note = step.status_note ?? ""
  if (status === "done" && !note.startsWith("Done")) p.status_note = `Done ${todayDmy()}`
  else if (status !== "done" && step.status === "done" && AUTO_DONE_NOTE.test(note)) p.status_note = ""
  return p
}

/**
 * The step icon as a button: click toggles done ↔ open. Right-click on the
 * icon or the "…" button opens a small menu for the other statuses.
 */
function StepToggle({ step, onSetStatus }: { step: RoadmapStep; onSetStatus: (p: RoadmapStepPatch) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const status = step.status ?? "open"

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  const set = (next: RoadmapStepStatus) => {
    setOpen(false)
    if (next !== status) onSetStatus(stepPatch(step, next))
  }

  return (
    <div ref={ref} className="relative flex shrink-0 items-start">
      <button
        type="button"
        onClick={() => set(status === "done" ? "open" : "done")}
        onContextMenu={(e) => {
          e.preventDefault()
          setOpen(true)
        }}
        title={status === "done" ? "mark as open (right-click for more)" : "mark as done (right-click for more)"}
        aria-label={`${STATUS_LABEL[status]}: ${status === "done" ? "mark as open" : "mark as done"}`}
        className="-m-0.5 rounded-sm p-0.5 hover:bg-bg-panel focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
      >
        <StepIcon status={status} />
      </button>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="set status"
        aria-label="set status"
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "ml-0.5 mt-0.5 rounded-sm text-text-label hover:text-text",
          open ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100",
        )}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute left-0 top-6 z-20 min-w-[140px] rounded-md border border-border bg-bg-panel py-1 shadow-lg"
        >
          {MENU_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              role="menuitem"
              onClick={() => set(s)}
              className="flex w-full items-center gap-2 px-2.5 py-1 text-left text-xs text-text hover:bg-bg"
            >
              <StepIcon status={s} />
              <span className="flex-1">{STATUS_LABEL[s]}</span>
              {s === status && <Check className="h-3.5 w-3.5 text-text-secondary" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** One step: icon + title (+ due, to-do chip), then What / Why / Status, then the Obsidian link. */
function StepCard({
  step,
  vaultDir,
  todo,
  onOpenTodo,
  onSetStatus,
}: {
  step: RoadmapStep
  vaultDir: string | null
  todo?: Todo
  onOpenTodo: (t: Todo) => void
  onSetStatus: (p: RoadmapStepPatch) => void
}) {
  const done = stepDone(step)
  const overdue = !!step.due && !done && daysUntil(step.due) < 0
  const bullets = [
    ["What", step.what],
    ["Why", step.why],
    ["Status", step.status_note],
  ].filter(([, v]) => v) as [string, string][]

  return (
    <li className="group rounded-md border border-border bg-bg px-3 py-2.5">
      <div className="flex items-start gap-2">
        {step.id ? <StepToggle step={step} onSetStatus={onSetStatus} /> : <StepIcon status={step.status} />}
        <span className={cn("min-w-0 flex-1 text-sm", done ? "text-text-secondary" : "text-text")}>{step.title}</span>
        {todo && (
          <button
            type="button"
            onClick={() => onOpenTodo(todo)}
            title={`open to-do: ${todo.title}`}
            className="shrink-0 rounded-sm border border-info/40 bg-info/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-info hover:bg-info/20"
          >
            to-do
          </button>
        )}
        {step.due && (
          <span className={cn("shrink-0 font-code text-xs tabular-nums", overdue ? "text-danger" : "text-text-secondary")}>
            {ddmm(step.due)}
          </span>
        )}
      </div>
      {(bullets.length > 0 || step.doc) && (
        <div className="ml-6 mt-1.5 space-y-1.5">
          {bullets.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 text-xs text-text-secondary marker:text-text-label">
              {bullets.map(([k, v]) => (
                <li key={k}>
                  <span className="font-medium text-text">{k}:</span> <InlineMd text={v} />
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
