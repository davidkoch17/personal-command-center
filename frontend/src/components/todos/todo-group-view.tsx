import { Fragment, forwardRef, useMemo, useState, type HTMLAttributes, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { ChevronDown, ChevronRight, GripVertical } from "lucide-react"
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core"
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { StatusDot, type StatusColor } from "@/components/ui/status-dot"
import { EmptyState } from "@/components/ui/empty-state"
import { TodoCard } from "@/components/todos/todo-card"
import {
  ORDER_STEP,
  blockComparator,
  blockIdOf,
  buildBlocks,
  prio,
  projectId,
  secondaryLabel,
  secondaryOf,
  splitOpen,
  type Block,
  type GroupMode,
} from "@/components/todos/todo-meta"
import { useReorderTodos, type ReorderItem, type Todo } from "@/hooks/useTodos"
import { fmtShortClock, projectName, useActiveTimer, useLiveSeconds, useStartTimer } from "@/hooks/useTime"
import { cn } from "@/lib/utils"

type Containers = Record<string, string[]>

interface TodoGroupViewProps {
  /** Open tasks to arrange (done ones go in `done`). */
  tasks: Todo[]
  mode: GroupMode
  projects: string[]
  areas: string[]
  onEdit?: (t: Todo) => void
  /** Done tasks, shown greyed at the bottom (not draggable). */
  done?: Todo[]
  /** Hide blocks with no tasks (except while dragging, so they can be drop targets). */
  hideEmpty?: boolean
  /**
   * Show only this project's block (project pages). Use with `mode="project"`:
   * the page then renders exactly the block the "by project" view shows.
   */
  onlyProject?: string
  /** Hide the project chip on cards (the page already is that project). */
  hideProjectChip?: boolean
}

/**
 * TodoGroupView — the one grouped, drag-and-drop to-do view. Used by the
 * to-dos page (working session / all, by priority or by project) and by every
 * project page (`onlyProject`: one "by project" block for that project). Blocks are priorities (P1–P3) or projects;
 * inside a block tasks sort by the other dimension, then `order`.
 *
 * Dragging inside a block changes `order`; dragging into another block also
 * changes the block's field (`priority` or `project`). Only the target block is
 * renumbered (steps of 10) and only tasks whose values actually change are sent
 * to `POST /api/todos/reorder`, in one write. Mouse, touch (via the grip, after
 * a short press) and keyboard (focus the grip, Space, arrows, Space) all work.
 */
export function TodoGroupView({
  tasks,
  mode,
  projects,
  areas,
  onEdit,
  done = [],
  hideEmpty = false,
  onlyProject,
  hideProjectChip = false,
}: TodoGroupViewProps) {
  const reorder = useReorderTodos()
  // Not-yet-actionable ("later") and waiting tasks leave the normal blocks and
  // sit at the bottom: "Waiting on others", then "Later" (collapsed).
  const { active: activeTasks, waiting, later } = useMemo(() => splitOpen(tasks), [tasks])
  const blocks = useMemo(() => {
    // Unknown projects that only have waiting / later tasks still get a block.
    const folders = onlyProject ? [onlyProject] : [...projects]
    for (const t of [...waiting, ...later]) if (!onlyProject && !folders.includes(t.project)) folders.push(t.project)
    const all = buildBlocks(activeTasks, mode, folders)
    return onlyProject ? all.filter((b) => b.value === onlyProject) : all
  }, [activeTasks, waiting, later, mode, projects, onlyProject])
  // Waiting and later tasks stay in their own group, as collapsed sub-sections.
  const extras = useMemo(() => {
    const cmp = blockComparator(mode, projects)
    const map = new Map<string, { waiting: Todo[]; later: Todo[] }>()
    const slot = (id: string) => {
      if (!map.has(id)) map.set(id, { waiting: [], later: [] })
      return map.get(id)!
    }
    waiting.forEach((t) => slot(blockIdOf(t, mode)).waiting.push(t))
    later.forEach((t) => slot(blockIdOf(t, mode)).later.push(t)) // already sorted by start
    map.forEach((v) => v.waiting.sort(cmp))
    return map
  }, [waiting, later, mode, projects])
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks])
  const base = useMemo<Containers>(
    () => Object.fromEntries(blocks.map((b) => [b.id, b.tasks.map((t) => t.id)])),
    [blocks],
  )
  const [dragItems, setDragItems] = useState<Containers | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const current = dragItems ?? base

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  function containerOf(id: UniqueIdentifier, items: Containers): string | undefined {
    const key = String(id)
    if (key in items) return key
    return Object.keys(items).find((k) => items[k].includes(key))
  }

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id))
    setDragItems(base)
  }

  // Moving across blocks happens live so the card shows where it will land.
  function onDragOver({ active, over }: DragOverEvent) {
    if (!over) return
    setDragItems((items) => {
      if (!items) return items
      const from = containerOf(active.id, items)
      const to = containerOf(over.id, items)
      if (!from || !to || from === to) return items
      const id = String(active.id)
      const target = items[to].filter((x) => x !== id)
      const overIndex = target.indexOf(String(over.id))
      const insertAt = overIndex === -1 ? target.length : overIndex
      target.splice(insertAt, 0, id)
      return { ...items, [from]: items[from].filter((x) => x !== id), [to]: target }
    })
  }

  function cancel() {
    setActiveId(null)
    setDragItems(null)
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const items = dragItems
    const id = String(active.id)
    const task = byId.get(id)
    if (!items || !over || !task) return cancel()
    const to = containerOf(over.id, items)
    if (!to) return cancel()
    let list = items[to]
    const oldIndex = list.indexOf(id)
    const overIndex = list.indexOf(String(over.id))
    if (oldIndex !== -1 && overIndex !== -1 && oldIndex !== overIndex) list = arrayMove(list, oldIndex, overIndex)

    const block = blocks.find((b) => b.id === to)
    if (!block) return cancel()
    const moved = block.id !== containerOf(id, base)
    const groupField: Partial<ReorderItem> = !moved
      ? {}
      : mode === "priority"
        ? { priority: Number(block.value) }
        : { project: String(block.value) }

    // Keep the subheading groups intact: a stable sort by the secondary value
    // keeps the dropped position *within* the task's own subgroup.
    const sec = (t: Todo) => secondaryOf(t, mode)
    const cmpSecondary = blockComparator(mode, projects)
    const ordered = list
      .map((x, i) => ({ t: byId.get(x)!, i }))
      .filter((x) => x.t)
      .sort((a, b) => {
        const sa = sec(a.t)
        const sb = sec(b.t)
        if (sa === sb) return a.i - b.i
        return cmpSecondary({ ...a.t, order: 0, title: "" }, { ...b.t, order: 0, title: "" })
      })
      .map((x) => x.t)

    const payload: ReorderItem[] = []
    ordered.forEach((t, i) => {
      const order = (i + 1) * ORDER_STEP
      if (t.id === id) payload.push({ id, order, ...groupField })
      else if (t.order !== order) payload.push({ id: t.id, order })
    })
    // Same place, same block → nothing to save.
    const self = payload.find((p) => p.id === id)
    const noop = payload.length === 1 && self && !moved && self.order === task.order
    setActiveId(null)
    setDragItems(null)
    if (!noop) reorder(payload)
  }

  const activeTask = activeId ? byId.get(activeId) : undefined
  const extraCount = (id: string) => (extras.get(id)?.waiting.length ?? 0) + (extras.get(id)?.later.length ?? 0)
  // A block with only waiting / later tasks keeps its header (active count 0).
  const visibleBlocks = blocks.filter((b) => !hideEmpty || activeId || current[b.id]?.length || extraCount(b.id))

  return (
    <div className="space-y-4">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={cancel}
        accessibility={{
          screenReaderInstructions: {
            draggable: "To pick up a to-do, press space. Use the arrow keys to move it, space to drop, escape to cancel.",
          },
        }}
      >
        {visibleBlocks.length === 0 && (
          <div className="panel">
            <EmptyState message="nothing here" />
          </div>
        )}
        {visibleBlocks.map((block) => (
          <BlockView
            key={block.id}
            block={block}
            ids={current[block.id] ?? []}
            byId={byId}
            mode={mode}
            projects={projects}
            areas={areas}
            onEdit={onEdit}
            showLink={!onlyProject}
            hideProjectChip={hideProjectChip}
            dragging={!!activeId}
            waiting={extras.get(block.id)?.waiting ?? []}
            later={extras.get(block.id)?.later ?? []}
          />
        ))}
        <DragOverlay>
          {activeTask && (
            <div className="rounded border border-accent-dim/60 shadow-lg">
              <TodoCard task={activeTask} projects={projects} areas={areas} handle={<Grip />} hideProjectChip={hideProjectChip} />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {done.length > 0 && (
        <div className="panel">
          <div className="mb-2 flex items-center gap-2">
            <StatusDot color="muted" />
            <span className="label">done · {done.length}</span>
          </div>
          <div className="w-full min-w-0 divide-y divide-border">
            {done.map((t) => (
              <TodoCard key={t.id} task={t} projects={projects} areas={areas} onEdit={onEdit} hideProjectChip={hideProjectChip} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Collapsed sub-section at the end of a group: "Waiting · N" (status waiting,
 * `waiting_on` shown under the title) or "Later · N" (start date ahead,
 * greyed cards sorted by start). Not draggable; hidden when empty.
 */
function SubSection({
  kind,
  tasks,
  projects,
  areas,
  onEdit,
  hideProjectChip,
}: {
  kind: "waiting" | "later"
  tasks: Todo[]
  projects: string[]
  areas: string[]
  onEdit?: (t: Todo) => void
  hideProjectChip: boolean
}) {
  const [open, setOpen] = useState(false)
  if (tasks.length === 0) return null
  const label = kind === "waiting" ? "Waiting" : "Later"
  return (
    <div className="mt-2 border-t border-border pt-2" aria-label={`${label.toLowerCase()}, ${tasks.length} to-dos`} role="group">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-1 text-left"
      >
        {open ? <ChevronDown className="h-3.5 w-3.5 text-text-secondary" /> : <ChevronRight className="h-3.5 w-3.5 text-text-secondary" />}
        <StatusDot color={kind === "waiting" ? "warning" : "muted"} />
        <span className="label">
          {label} · {tasks.length}
        </span>
        {kind === "later" && <span className="ml-auto text-[11px] text-text-label">back on their "from" date</span>}
      </button>
      {open && (
        <div className="mt-1 w-full min-w-0 divide-y divide-border">
          {tasks.map((t) => (
            <TodoCard key={t.id} task={t} projects={projects} areas={areas} onEdit={onEdit} hideProjectChip={hideProjectChip} />
          ))}
        </div>
      )}
    </div>
  )
}

const PRIO_DOT: Record<number, StatusColor> = { 1: "danger", 2: "warning", 3: "accent" }

function BlockView({
  block,
  ids,
  byId,
  mode,
  projects,
  areas,
  onEdit,
  showLink,
  hideProjectChip,
  dragging,
  waiting,
  later,
}: {
  block: Block
  ids: string[]
  byId: Map<string, Todo>
  mode: GroupMode
  projects: string[]
  areas: string[]
  onEdit?: (t: Todo) => void
  showLink: boolean
  hideProjectChip: boolean
  dragging: boolean
  waiting: Todo[]
  later: Todo[]
}) {
  // Only an empty block is a drop target of its own; otherwise its cards are
  // (a droppable block around its cards would swallow keyboard moves).
  const { setNodeRef, isOver } = useDroppable({ id: block.id, disabled: ids.length > 0 })
  const pid = mode === "project" && showLink ? projectId(String(block.value)) : null
  const rows: ReactNode[] = []
  let lastSec: string | number | undefined
  for (const id of ids) {
    const t = byId.get(id)
    if (!t) continue
    const sec = secondaryOf(t, mode)
    rows.push(
      <Fragment key={id}>
        {sec !== lastSec && (
          <div className="flex items-center gap-2 px-2 pb-1 pt-3 first:pt-1">
            {mode === "project" && <StatusDot color={PRIO_DOT[prio(t)]} />}
            <span className="label">{secondaryLabel(sec, mode)}</span>
          </div>
        )}
        <SortableTodo task={t} projects={projects} areas={areas} onEdit={onEdit} hideProjectChip={hideProjectChip} />
      </Fragment>,
    )
    lastSec = sec
  }

  return (
    <section
      className="panel box-border w-full min-w-0 max-sm:px-2.5"
      aria-label={`${block.label}, ${ids.length} to-dos${waiting.length || later.length ? `, ${waiting.length} waiting, ${later.length} later` : ""}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <StatusDot color={mode === "priority" ? PRIO_DOT[Number(block.value)] : "accent"} />
          <span className="text-sm font-medium text-text">
            {block.label} <span className="font-mono text-text-secondary">· {ids.length}</span>
            {(waiting.length > 0 || later.length > 0) && (
              <span className="ml-1.5 font-mono text-xs font-normal text-text-label">
                · {waiting.length} waiting · {later.length} later
              </span>
            )}
          </span>
        </div>
        <span className="flex items-center gap-3">
          {mode === "project" && <StartProjectButton folder={String(block.value)} />}
          {pid && (
            <Link to={`/projects/${pid}`} className="font-mono text-xs text-text-secondary hover:text-accent">
              project →
            </Link>
          )}
        </span>
      </div>
      <SortableContext id={block.id} items={ids} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className={cn(
            "box-border w-full min-w-0 min-h-[44px] rounded-sm divide-y divide-border transition-colors",
            ids.length === 0 && "flex items-center justify-center border border-dashed border-border",
            isOver && "bg-accent-soft/40",
          )}
        >
          {ids.length === 0 ? <span className="text-xs text-text-label">{dragging ? "drop here" : "no active to-dos"}</span> : rows}
        </div>
      </SortableContext>
      <SubSection kind="waiting" tasks={waiting} projects={projects} areas={areas} onEdit={onEdit} hideProjectChip={hideProjectChip} />
      <SubSection kind="later" tasks={later} projects={projects} areas={areas} onEdit={onEdit} hideProjectChip={hideProjectChip} />
    </section>
  )
}

const Grip = forwardRef<HTMLButtonElement, HTMLAttributes<HTMLButtonElement>>(function Grip(props, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label="drag to reorder"
      title="drag to reorder"
      className="mt-0.5 w-5 shrink-0 cursor-grab touch-none rounded-sm text-text-label hover:text-text focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent active:cursor-grabbing"
      {...props}
    >
      <GripVertical className="h-4 w-4" />
    </button>
  )
})

function SortableTodo({
  task,
  projects,
  areas,
  onEdit,
  hideProjectChip,
}: {
  task: Todo
  projects: string[]
  areas: string[]
  onEdit?: (t: Todo) => void
  hideProjectChip: boolean
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: task.id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && "opacity-30")}
    >
      <TodoCard
        task={task}
        projects={projects}
        areas={areas}
        onEdit={onEdit}
        hideProjectChip={hideProjectChip}
        handle={<Grip ref={setActivatorNodeRef} {...attributes} {...listeners} />}
      />
    </div>
  )
}

/** ▶ in a project block header ("By project"): starts the focus timer for that project (default mode). */
function StartProjectButton({ folder }: { folder: string }) {
  const start = useStartTimer()
  const timer = useActiveTimer()
  const active = timer.data?.active ?? null
  const running = active?.project === folder
  const seconds = useLiveSeconds(running ? active : null, timer.dataUpdatedAt)
  if (running) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-xs tabular-nums text-accent" title="timer running">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
        {fmtShortClock(seconds)}
      </span>
    )
  }
  return (
    <button
      type="button"
      onClick={() => start.mutate({ project: folder })}
      disabled={start.isPending}
      aria-label={`start the timer for ${projectName(folder)}`}
      title={`start working on ${projectName(folder)}`}
      className="rounded-sm px-1 text-xs text-text-label transition-colors hover:text-accent"
    >
      ▶
    </button>
  )
}
