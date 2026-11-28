import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { AlertTriangle, ChevronDown, ChevronRight, NotebookText, Pencil, Star } from "lucide-react"
import { Tag } from "@/components/ui/tag"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Toggle } from "@/components/ui/toggle"
import { TaskCheck } from "@/components/ui/task-check"
import { LinkifiedText } from "@/components/ui/linkified-text"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DueTag } from "@/components/todos/due"
import { PRIORITIES, prio, projectLabel } from "@/components/todos/todo-meta"
import { useToggleSubtask, useUpdateTodo, type Todo, type TodoFields, type TodoStatus } from "@/hooks/useTodos"
import { cn } from "@/lib/utils"

export const STATUS_LABEL: Record<TodoStatus, string> = {
  open: "open",
  in_progress: "in progress",
  waiting: "waiting",
  done: "done",
}

const PRIORITY_STYLE: Record<number, string> = {
  1: "bg-danger text-bg border-danger", // wine, filled
  2: "bg-warning/15 text-warning border-warning/50", // camel
  3: "bg-accent-soft text-accent border-accent-dim/40", // sea
}

/** P1 / P2 / P3 badge in three clearly different colours. */
export function PriorityBadge({ priority, className }: { priority: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[18px] items-center rounded-sm border px-1.5 font-mono text-[10px] font-semibold",
        PRIORITY_STYLE[priority] ?? PRIORITY_STYLE[3],
        className,
      )}
    >
      P{priority}
    </span>
  )
}

/** Project chip: the folder name without its number. */
export function ProjectChip({ folder, missing }: { folder: string; missing?: boolean }) {
  if (missing) {
    return (
      <Tag variant="warning" title="no project in todos.json — shown under Personal Admin" className="normal-case tracking-normal">
        <AlertTriangle className="h-3 w-3" /> no project
      </Tag>
    )
  }
  return (
    <span className="inline-flex h-[18px] items-center rounded-sm border border-border bg-bg-panel px-1.5 text-[11px] text-text">
      {projectLabel(folder)}
    </span>
  )
}

interface TodoCardProps {
  task: Todo
  projects: string[]
  areas: string[]
  /** Opens the full edit dialog (title, delete, subtask priorities). */
  onEdit?: (t: Todo) => void
  /** Drag handle node from the sortable wrapper (absent for non-draggable rows). */
  handle?: ReactNode
}

/**
 * The one to-do card used everywhere (to-dos page, project pages). Collapsed it
 * shows priority, project, area, due, subtask progress, a notes hint and the
 * session star; clicking expands editable notes, subtasks and the dropdowns.
 */
export function TodoCard({ task, projects, areas, onEdit, handle }: TodoCardProps) {
  const [open, setOpen] = useState(false)
  const update = useUpdateTodo()
  const subs = task.subtasks ?? []
  const doneCount = subs.filter((s) => s.done).length
  const isDone = task.status === "done"
  const save = (fields: TodoFields) => update.mutate({ id: task.id, fields })

  return (
    <div className={cn("bg-bg-panel", isDone && "opacity-60")}>
      <div className="flex items-start gap-1.5 px-1 py-2">
        {handle ?? <span className="w-5 shrink-0" />}
        <button
          type="button"
          title={isDone ? "reopen" : "mark done"}
          aria-label={isDone ? `reopen ${task.title}` : `mark ${task.title} done`}
          disabled={update.isPending}
          onClick={() => save({ status: isDone ? "open" : "done" })}
          className={cn(
            "mt-1 h-3.5 w-3.5 shrink-0 rounded-full border transition-colors",
            isDone ? "border-accent bg-accent" : "border-text-label hover:border-accent hover:bg-accent-soft",
          )}
        />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-start gap-1 text-left"
        >
          {open ? (
            <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" />
          ) : (
            <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" />
          )}
          <span className="min-w-0 flex-1">
            <span className={cn("block break-words text-sm", isDone ? "text-text-secondary line-through" : "text-text")}>
              {task.title}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              <PriorityBadge priority={prio(task)} />
              <ProjectChip folder={task.project} missing={task.project_missing} />
              {task.area && (
                <span className="text-[11px] uppercase tracking-wider text-text-label">{task.area}</span>
              )}
              {task.status === "waiting" && <Tag variant="warning">waiting</Tag>}
              {task.status === "in_progress" && <Tag variant="accent">in progress</Tag>}
              <DueTag due={task.due} done={isDone} soonDays={3} />
              {subs.length > 0 && (
                <span className="font-mono text-xs text-text-secondary" title="subtasks done">
                  {doneCount}/{subs.length}
                </span>
              )}
              {task.notes?.trim() && (
                <NotebookText className="h-3.5 w-3.5 text-text-label" aria-label="has notes" />
              )}
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => save({ session: !task.session })}
          aria-label={task.session ? "remove from working session" : "add to working session"}
          aria-pressed={!!task.session}
          title={task.session ? "in the working session — click to remove" : "add to the working session"}
          className={cn(
            "rounded-sm p-1.5 transition-colors hover:bg-bg-panel-hover",
            task.session ? "text-warning" : "text-text-label hover:text-text",
          )}
        >
          <Star className={cn("h-4 w-4", task.session && "fill-current")} />
        </button>
        {onEdit && (
          <Button variant="ghost" size="sm" onClick={() => onEdit(task)} aria-label={`edit ${task.title}`}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      {subs.length > 0 && (
        <div className="mb-2 ml-12 mr-2 h-1 overflow-hidden rounded-full bg-bg-panel-hover">
          <div className="h-full bg-accent transition-[width]" style={{ width: `${(doneCount / subs.length) * 100}%` }} />
        </div>
      )}

      {open && <CardDetails task={task} projects={projects} areas={areas} save={save} busy={update.isPending} />}
    </div>
  )
}

/** Expanded part: notes, subtasks, priority / project / area / due / status. */
function CardDetails({
  task,
  projects,
  areas,
  save,
  busy,
}: {
  task: Todo
  projects: string[]
  areas: string[]
  save: (fields: TodoFields) => void
  busy: boolean
}) {
  const toggleSub = useToggleSubtask()
  const [notes, setNotes] = useState(task.notes ?? "")
  const [editingNotes, setEditingNotes] = useState(false)
  const [newSub, setNewSub] = useState("")
  const subs = task.subtasks ?? []

  // Pick up changes from elsewhere (chat-Claude, another tab) unless typing.
  useEffect(() => {
    if (!editingNotes) setNotes(task.notes ?? "")
  }, [task.notes, editingNotes])

  function commitNotes() {
    setEditingNotes(false)
    if (notes !== (task.notes ?? "")) save({ notes })
  }

  function addSub(e: FormEvent) {
    e.preventDefault()
    const title = newSub.trim()
    if (!title) return
    save({ subtasks: [...subs, { title, done: false }] })
    setNewSub("")
  }

  return (
    <div className="mb-3 ml-7 mr-2 space-y-3 rounded bg-bg px-3 py-3">
      <div>
        <span className="label">notes</span>
        {editingNotes ? (
          <Textarea
            autoFocus
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={commitNotes}
            className="mt-1"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditingNotes(true)}
            className="mt-1 block w-full rounded-sm border border-dashed border-border px-2 py-1.5 text-left text-sm text-text-secondary hover:border-border-focus"
            title="click to edit"
          >
            {task.notes?.trim() ? (
              <span className="whitespace-pre-wrap break-words">
                <LinkifiedText text={task.notes} />
              </span>
            ) : (
              <span className="text-text-label">add notes…</span>
            )}
          </button>
        )}
      </div>

      <div className="space-y-0.5">
        <span className="label">subtasks</span>
        {subs.map((s, i) => (
          <TaskCheck
            key={i}
            checked={s.done}
            disabled={toggleSub.isPending}
            onToggle={() => toggleSub.mutate({ id: task.id, index: i, done: !s.done })}
          >
            {s.title}
          </TaskCheck>
        ))}
        <form onSubmit={addSub} className="flex gap-2 pt-1">
          <Input
            value={newSub}
            onChange={(e) => setNewSub(e.target.value)}
            placeholder="add a subtask and press enter"
            className="h-8"
            aria-label="new subtask"
          />
          <Button type="submit" variant="secondary" size="sm" disabled={!newSub.trim() || busy}>
            add
          </Button>
        </form>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Field label="priority">
          <Select value={String(prio(task))} onValueChange={(v) => save({ priority: Number(v) })}>
            <SelectTrigger className="h-8" aria-label="priority">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((p) => (
                <SelectItem key={p} value={String(p)}>
                  P{p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="project">
          <Select value={task.project} onValueChange={(v) => save({ project: v })}>
            <SelectTrigger className="h-8" aria-label="project">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {projects.map((f) => (
                <SelectItem key={f} value={f}>
                  {projectLabel(f)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="area">
          <Select value={task.area} onValueChange={(v) => save({ area: v })}>
            <SelectTrigger className="h-8" aria-label="area">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(areas.includes(task.area) ? areas : [task.area, ...areas]).map((a) => (
                <SelectItem key={a} value={a}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="due">
          <Input
            type="date"
            mono
            value={task.due ?? ""}
            onChange={(e) => save({ due: e.target.value || null })}
            className="h-8"
            aria-label="due date"
          />
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="label">status</span>
        <Toggle
          value={task.status}
          disabled={busy}
          options={(Object.keys(STATUS_LABEL) as TodoStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
          onChange={(status) => save({ status })}
        />
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="label">{label}</span>
      {children}
    </div>
  )
}
