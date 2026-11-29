import { useState } from "react"
import { Plus, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { STATUS_LABEL } from "@/components/todos/todo-card"
import { PRIORITIES, projectLabel } from "@/components/todos/todo-meta"
import { WaitingField, initialWaitingOn } from "@/components/todos/waiting-field"
import {
  useCreateTodo,
  useDeleteTodo,
  useUpdateTodo,
  type Todo,
  type TodoFields,
  type TodoStatus,
  type TodoSubtask,
} from "@/hooks/useTodos"

interface Draft {
  title: string
  project: string
  area: string
  priority: number
  status: TodoStatus
  due: string
  start: string
  waiting: boolean
  waitingOn: string
  notes: string
  session: boolean
  subtasks: TodoSubtask[]
}

function toDraft(task: Todo | null, defaults: TodoFields, defaultProject: string): Draft {
  return {
    title: task?.title ?? "",
    project: task?.project ?? defaults.project ?? defaultProject,
    area: task?.area ?? defaults.area ?? "Other",
    priority: task?.priority ?? defaults.priority ?? 2,
    // "waiting" is the checkbox below; the select keeps the other statuses.
    status: task?.status === "waiting" ? "open" : task?.status ?? "open",
    due: task?.due ?? "",
    start: task?.start ?? "",
    waiting: task?.status === "waiting",
    waitingOn: initialWaitingOn(task),
    notes: task?.notes ?? "",
    session: task ? !!task.session : !!defaults.session,
    subtasks: (task?.subtasks ?? []).map((s) => ({ ...s })),
  }
}

/** Full create / edit dialog: everything incl. title, subtask priorities and delete. */
export function TodoDialog({
  task,
  areas,
  projects,
  defaultProject,
  defaults = {},
  onClose,
}: {
  task: Todo | null // null = create
  areas: string[]
  projects: string[]
  defaultProject: string
  defaults?: TodoFields // prefilled on create (e.g. the project page's project)
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(task, defaults, defaultProject))
  const [tried, setTried] = useState(false)
  const create = useCreateTodo()
  const update = useUpdateTodo()
  const del = useDeleteTodo()
  const busy = create.isPending || update.isPending || del.isPending

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const setSub = (i: number, patch: Partial<TodoSubtask>) =>
    set("subtasks", draft.subtasks.map((s, j) => (j === i ? { ...s, ...patch } : s)))

  function save() {
    setTried(true)
    // "Waiting on others" needs to say what for — Save does nothing until it does.
    if (draft.waiting && !draft.waitingOn.trim()) return
    const fields: TodoFields = {
      title: draft.title.trim(),
      project: draft.project,
      area: draft.area.trim(),
      priority: draft.priority,
      status: draft.waiting ? "waiting" : draft.status,
      due: draft.due || null,
      notes: draft.notes,
      subtasks: draft.subtasks.filter((s) => s.title.trim()),
    }
    if (draft.waiting && draft.waitingOn.trim() !== (task?.waiting_on ?? "").trim()) fields.waiting_on = draft.waitingOn.trim()
    // Only send `start` when it changes, so untouched tasks keep their file shape.
    if ((draft.start || null) !== (task?.start || null)) fields.start = draft.start || null
    // Only send `session` when it changes, so untouched tasks keep their file shape.
    if (!task || draft.session !== !!task.session) fields.session = draft.session
    const done = { onSuccess: onClose }
    if (task) update.mutate({ id: task.id, fields }, done)
    else create.mutate(fields, done)
  }

  function remove() {
    if (!task) return
    if (!window.confirm(`delete "${task.title}" from todos.json? (mark it done to just hide it)`)) return
    del.mutate(task.id, { onSuccess: onClose })
  }

  const projectOptions = projects.includes(draft.project) ? projects : [draft.project, ...projects]

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{task ? "edit task" : "new task"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Input autoFocus placeholder="title" value={draft.title} onChange={(e) => set("title", e.target.value)} />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Labeled label="project">
              <Select value={draft.project} onValueChange={(v) => set("project", v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {projectOptions.map((f) => (
                    <SelectItem key={f} value={f}>
                      {projectLabel(f)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Labeled>
            <Labeled label="area">
              <Select value={draft.area} onValueChange={(v) => set("area", v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(areas.includes(draft.area) ? areas : [draft.area, ...areas]).map((a) => (
                    <SelectItem key={a} value={a}>
                      {a}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Labeled>
            <Labeled label="priority">
              <Select value={String(draft.priority)} onValueChange={(v) => set("priority", Number(v))}>
                <SelectTrigger>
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
            </Labeled>
            <Labeled label="status">
              <Select value={draft.status} onValueChange={(v) => set("status", v as TodoStatus)} disabled={draft.waiting}>
                <SelectTrigger aria-label="status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(STATUS_LABEL) as TodoStatus[]).filter((s) => s !== "waiting").map((s) => (
                    <SelectItem key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Labeled>
            <Labeled label="due">
              <Input type="date" mono value={draft.due} onChange={(e) => set("due", e.target.value)} aria-label="due" />
            </Labeled>
            <Labeled label="from">
              <Input
                type="date"
                mono
                value={draft.start}
                onChange={(e) => set("start", e.target.value)}
                aria-label="from"
                title="first day you can work on it; a future date moves it to Later"
              />
            </Labeled>
            <label className="flex items-end gap-2 pb-2 text-sm text-text-secondary">
              <input
                type="checkbox"
                checked={draft.session}
                onChange={(e) => set("session", e.target.checked)}
                className="h-4 w-4 accent-[rgb(var(--color-accent))]"
              />
              working session
            </label>
          </div>
          <WaitingField
            checked={draft.waiting}
            text={draft.waitingOn}
            showError={tried}
            onChecked={(v) => set("waiting", v)}
            onText={(v) => set("waitingOn", v)}
          />
          <Labeled label="notes">
            <Textarea value={draft.notes} onChange={(e) => set("notes", e.target.value)} />
            <p className="mt-1 text-xs text-text-label">
              no card numbers, passwords or activation codes — this file syncs via OneDrive.
            </p>
          </Labeled>
          <div className="space-y-1.5">
            <span className="label">subtasks</span>
            {draft.subtasks.map((s, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={s.done}
                  onChange={(e) => setSub(i, { done: e.target.checked })}
                  className="h-4 w-4 accent-[rgb(var(--color-accent))]"
                  aria-label="subtask done"
                />
                <Input value={s.title} onChange={(e) => setSub(i, { title: e.target.value })} className="h-8" />
                <Input
                  type="number"
                  min={1}
                  max={3}
                  mono
                  title="priority (1–3)"
                  value={s.priority ?? 1}
                  onChange={(e) => setSub(i, { priority: Math.min(3, Math.max(1, Number(e.target.value) || 1)) })}
                  className="h-8 w-16"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="remove subtask"
                  onClick={() => set("subtasks", draft.subtasks.filter((_, j) => j !== i))}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
            <Button variant="ghost" size="sm" onClick={() => set("subtasks", [...draft.subtasks, { title: "", done: false }])}>
              <Plus className="h-3.5 w-3.5" /> add subtask
            </Button>
          </div>
        </div>
        <DialogFooter className="justify-between">
          {task ? (
            <Button variant="ghost" size="sm" onClick={remove} disabled={busy}>
              <Trash2 className="h-3.5 w-3.5" /> delete
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              cancel
            </Button>
            <Button onClick={save} disabled={busy || !draft.title.trim()}>
              save
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="label">{label}</span>
      {children}
    </div>
  )
}
