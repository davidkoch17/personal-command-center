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
import { CompactDue, fullDate } from "@/components/todos/due"
import { PRIORITIES, ddmmShort, isLater, isNewlyActive, prio, projectLabel, todayIso } from "@/components/todos/todo-meta"
import { WaitingField, initialWaitingOn } from "@/components/todos/waiting-field"
import { useToggleSubtask, useUpdateTodo, type Todo, type TodoFields, type TodoStatus } from "@/hooks/useTodos"
import { cn } from "@/lib/utils"
import { useTimeSettings } from "@/hooks/useTime"
import { useTodoExpand } from "@/components/todos/expand-all"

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

/** P1 / P2 / P3 badge in three clearly different colours (`muted`: outline only, for "later" cards). */
export function PriorityBadge({ priority, muted = false, className }: { priority: number; muted?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[18px] items-center rounded-sm border px-1.5 font-mono text-[10px] font-semibold",
        muted ? "border-border bg-transparent text-text-secondary" : PRIORITY_STYLE[priority] ?? PRIORITY_STYLE[3],
        className,
      )}
    >
      P{priority}
    </span>
  )
}

/** Project chip: the folder name without its number. */
export function ProjectChip({ folder, missing }: { folder: string; missing?: boolean }) {
  // Same fixed project colour as the time charts (time_log.json settings).
  const color = useTimeSettings().data?.project_meta[folder]?.color
  if (missing) {
    return (
      <Tag variant="warning" title="no project in todos.json — shown under Personal Admin" className="normal-case tracking-normal">
        <AlertTriangle className="h-3 w-3" /> no project
      </Tag>
    )
  }
  return (
    <span className="inline-flex h-[18px] items-center gap-1 rounded-sm border border-border bg-bg-panel px-1.5 text-[11px] text-text">
      {color && <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} aria-hidden />}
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
  /** Hide the project chip (on a project page the page already is that project). */
  hideProjectChip?: boolean
}

const STATUS_PILL: Partial<Record<TodoStatus, "warning" | "accent" | "success">> = {
  waiting: "warning",
  in_progress: "accent",
  done: "success",
}

/**
 * The one to-do card used everywhere (to-dos page, project pages). Left:
 * checkbox, title, then one line of tags (priority, project, area, subtasks,
 * notes). Right, in a fixed-width column so cards line up: status pill (not
 * for "open"), compact due date, session star. Clicking the title expands
 * subtasks, collapsible notes and the dropdowns.
 */
export function TodoCard({ task, projects, areas, onEdit, handle, hideProjectChip = false }: TodoCardProps) {
  const expand = useTodoExpand()
  const [open, setOpen] = useState(expand?.expanded ?? false)
  // Follow "expand all / collapse all" clicks; a card's own click still wins afterwards.
  const expandVersion = expand?.version ?? 0
  useEffect(() => {
    if (expand && expandVersion > 0) setOpen(expand.expanded)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandVersion])
  const update = useUpdateTodo()
  const subs = task.subtasks ?? []
  const doneCount = subs.filter((s) => s.done).length
  const isDone = task.status === "done"
  const save = (fields: TodoFields) => update.mutate({ id: task.id, fields })
  const pill = STATUS_PILL[task.status]
  const today = todayIso()
  const later = !isDone && isLater(task, today)
  const fresh = !isDone && !later && isNewlyActive(task, today)
  const waitingOn = task.status === "waiting" ? task.waiting_on?.trim() : ""

  return (
    <div
      className={cn(
        "box-border w-full min-w-0 bg-bg-panel transition-opacity",
        isDone && "opacity-60",
        // "Later": greyed until hovered (or being edited).
        later && !open && "opacity-50 hover:opacity-100 focus-within:opacity-100",
      )}
    >
      <div className="flex w-full min-w-0 items-start gap-1.5 px-1 py-2 max-[359px]:flex-wrap">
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
            {waitingOn && (
              <span className="block break-words text-xs text-text-secondary" title="waiting on">
                {waitingOn}
              </span>
            )}
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              {fresh && (
                <Tag variant="accent" className="px-1.5 text-[10px] normal-case tracking-normal" title="back from Later">
                  new
                </Tag>
              )}
              <PriorityBadge priority={prio(task)} muted={later} />
              {(!hideProjectChip || task.project_missing) && (
                <ProjectChip folder={task.project} missing={task.project_missing} />
              )}
              {task.area && (
                <span className="text-[11px] uppercase tracking-wider text-text-label">{task.area}</span>
              )}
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
        {/* Fixed-width meta column: pill | due | star line up across cards. */}
        <div className="flex shrink-0 items-center justify-end self-center max-[359px]:w-full">
          <span className="flex w-[54px] justify-end sm:w-[74px]">
            {later && task.start ? (
              <span className="whitespace-nowrap font-mono text-xs text-text-secondary" title={`from ${fullDate(task.start)}`}>
                from {ddmmShort(task.start)}
              </span>
            ) : pill && (
              <Tag variant={pill} className="px-1.5 text-[10px] normal-case tracking-normal">
                {STATUS_LABEL[task.status]}
              </Tag>
            )}
          </span>
          <span className="flex w-[50px] justify-end sm:w-[56px]">
            <CompactDue due={task.due} done={isDone} />
          </span>
          <button
            type="button"
            onClick={() => save({ session: !task.session })}
            aria-label={task.session ? "remove from working session" : "add to working session"}
            aria-pressed={!!task.session}
            title={task.session ? "in the working session — click to remove" : "add to the working session"}
            className={cn(
              "ml-0.5 rounded-sm p-1 transition-colors hover:bg-bg-panel-hover sm:ml-1 sm:p-1.5",
              task.session ? "text-warning" : "text-text-label hover:text-text",
            )}
          >
            <Star className={cn("h-4 w-4", task.session && "fill-current")} />
          </button>
        </div>
      </div>

      {open && (
        <CardDetails
          task={task}
          projects={projects}
          areas={areas}
          save={save}
          busy={update.isPending}
          onEdit={onEdit}
        />
      )}
    </div>
  )
}

/** Expanded part: subtasks, notes (collapsed), priority / project / area / due / status. */
function CardDetails({
  task,
  projects,
  areas,
  save,
  busy,
  onEdit,
}: {
  task: Todo
  projects: string[]
  areas: string[]
  save: (fields: TodoFields) => void
  busy: boolean
  onEdit?: (t: Todo) => void
}) {
  const toggleSub = useToggleSubtask()
  const [notes, setNotes] = useState(task.notes ?? "")
  const [editingNotes, setEditingNotes] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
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

      <div>
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setNotesOpen((o) => !o)
              if (notesOpen) setEditingNotes(false)
            }}
            aria-expanded={notesOpen}
            className="flex min-w-0 flex-1 items-center gap-1 text-left"
          >
            {notesOpen ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
            )}
            <span className="label">notes</span>
            {!notesOpen && task.notes?.trim() && (
              <span className="ml-1 min-w-0 flex-1 truncate text-xs text-text-label">
                {task.notes.trim().split(/\r?\n/)[0]}
              </span>
            )}
          </button>
          {!notesOpen && !task.notes?.trim() && (
            <button
              type="button"
              onClick={() => {
                setNotesOpen(true)
                setEditingNotes(true)
              }}
              className="shrink-0 text-xs text-text-label hover:text-text"
            >
              add notes…
            </button>
          )}
        </div>
        {notesOpen && (editingNotes ? (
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
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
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
        <Field label="from">
          <Input
            type="date"
            mono
            value={task.start ?? ""}
            onChange={(e) => save({ start: e.target.value || null })}
            className="h-8"
            aria-label="from date"
            title="first day you can work on it; a future date moves it to Later"
          />
        </Field>
      </div>

      <InlineWaiting task={task} save={save} busy={busy} />

      <div className="flex flex-wrap items-center gap-2">
        <span className="label">status</span>
        <Toggle
          value={task.status}
          disabled={busy}
          options={(Object.keys(STATUS_LABEL) as TodoStatus[])
            .filter((s) => s !== "waiting" || task.status === "waiting") // set via "Waiting on others" (needs a note)
            .map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
          onChange={(status) => status !== "waiting" && save({ status })}
        />
        {task.due && (
          <span className="font-mono text-xs text-text-secondary">due {fullDate(task.due)}</span>
        )}
        {onEdit && (
          <Button variant="ghost" size="sm" onClick={() => onEdit(task)} className="ml-auto" aria-label={`edit ${task.title}`}>
            <Pencil className="h-3.5 w-3.5" /> edit / delete
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * "Waiting on others" in the expanded card: ticking shows the required "Waiting
 * on" field; Save stays blocked (inline message) until it has text. Saving sets
 * status "waiting" + `waiting_on`; unticking a waiting task sets it back to open
 * (the text stays in the file, hidden).
 */
function InlineWaiting({ task, save, busy }: { task: Todo; save: (f: TodoFields) => void; busy: boolean }) {
  const isWaiting = task.status === "waiting"
  const [checked, setChecked] = useState(isWaiting)
  const [text, setText] = useState(() => initialWaitingOn(task))
  const [tried, setTried] = useState(false)
  useEffect(() => {
    setChecked(task.status === "waiting")
  }, [task.status])

  // Save shows while the box is ticked and something differs from the file.
  const dirty = checked && (!isWaiting || text.trim() !== (task.waiting_on ?? "").trim())

  function submit() {
    setTried(true)
    if (!text.trim()) return // blocked: "Add what you're waiting on"
    save({ status: "waiting", waiting_on: text.trim() })
    setTried(false)
  }

  function toggle(v: boolean) {
    setChecked(v)
    setTried(false)
    if (!v && isWaiting) save({ status: "open" })
  }

  return (
    <div className="space-y-2">
      <WaitingField checked={checked} text={text} showError={tried} onChecked={toggle} onText={setText} onEnter={submit} />
      {dirty && (
        <Button size="sm" onClick={submit} disabled={busy}>
          save
        </Button>
      )}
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
