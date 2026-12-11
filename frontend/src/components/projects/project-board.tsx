import { forwardRef, useMemo, useState, type HTMLAttributes } from "react"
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
  type UniqueIdentifier,
} from "@dnd-kit/core"
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { StatusDot, type StatusColor } from "@/components/ui/status-dot"
import { ProjectOverviewCardView } from "@/components/projects/overview-bits"
import {
  OVERVIEW_STATUSES,
  useReorderProjects,
  useSetProjectStatus,
  type OverviewStatus,
  type ProjectOverviewCard,
  type ProjectReorderItem,
} from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"

const ORDER_STEP = 10
const LABEL: Record<OverviewStatus, string> = { active: "Active", waiting: "Waiting", paused: "Paused", done: "Done" }
const DOT: Record<OverviewStatus, StatusColor> = { active: "success", waiting: "warning", paused: "muted", done: "accent" }

type Containers = Record<OverviewStatus, string[]>

/** Section of a card; anything unknown is shown under Active (nothing is written). */
export function sectionOf(c: ProjectOverviewCard): OverviewStatus {
  return c.status && OVERVIEW_STATUSES.includes(c.status) ? c.status : "active"
}

/** `order` first (missing = after the others), then folder number. */
export function byOrder(a: ProjectOverviewCard, b: ProjectOverviewCard): number {
  const oa = a.order ?? Number.MAX_SAFE_INTEGER
  const ob = b.order ?? Number.MAX_SAFE_INTEGER
  return oa - ob || Number(a.id) - Number(b.id)
}

interface ProjectBoardProps {
  cards: ProjectOverviewCard[]
  /** Optional custom sort inside a section (e.g. by open to-dos for the filter). */
  sort?: (a: ProjectOverviewCard, b: ProjectOverviewCard) => number
  /** Drag and drop on/off (off while a tile filter is active). */
  draggable: boolean
  /** Status headings (default). Off inside a group block: Active / Waiting / Paused
   *  follow each other without a heading (the pill shows the status); Done stays a
   *  collapsed section at the bottom. */
  statusHeaders?: boolean
}

/**
 * /projects board: one section per status (Active, Waiting, Paused, Done —
 * Done collapsed by default). Drag inside a section → new `order`; drag into
 * another section → that `status` too. Mouse, touch (via the grip) and
 * keyboard (focus the grip, Space, arrows, Space).
 */
export function ProjectBoard({ cards, sort = byOrder, draggable, statusHeaders = true }: ProjectBoardProps) {
  const reorder = useReorderProjects()
  const setStatus = useSetProjectStatus()
  const [doneOpen, setDoneOpen] = useState(false)
  const [dragItems, setDragItems] = useState<Containers | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)

  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards])
  const base = useMemo<Containers>(() => {
    const out = { active: [], waiting: [], paused: [], done: [] } as Containers
    for (const c of [...cards].sort(sort)) out[sectionOf(c)].push(c.id)
    return out
  }, [cards, sort])
  const current = dragItems ?? base

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  function containerOf(id: UniqueIdentifier, items: Containers): OverviewStatus | undefined {
    const key = String(id)
    if ((OVERVIEW_STATUSES as string[]).includes(key)) return key as OverviewStatus
    return OVERVIEW_STATUSES.find((s) => items[s].includes(key))
  }

  function onDragOver({ active, over }: DragOverEvent) {
    if (!over) return
    setDragItems((items) => {
      if (!items) return items
      const from = containerOf(active.id, items)
      const to = containerOf(over.id, items)
      if (!from || !to || from === to) return items
      const id = String(active.id)
      const target = items[to].filter((x) => x !== id)
      const at = target.indexOf(String(over.id))
      target.splice(at === -1 ? target.length : at, 0, id)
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
    const card = byId.get(id)
    if (!items || !over || !card) return cancel()
    const to = containerOf(over.id, items)
    if (!to) return cancel()
    let list = items[to]
    const oldIndex = list.indexOf(id)
    const overIndex = list.indexOf(String(over.id))
    if (oldIndex !== -1 && overIndex !== -1 && oldIndex !== overIndex) list = arrayMove(list, oldIndex, overIndex)
    const moved = sectionOf(card) !== to
    const payload: ProjectReorderItem[] = []
    list.forEach((cid, i) => {
      const order = (i + 1) * ORDER_STEP
      const c = byId.get(cid)
      if (!c) return
      if (cid === id) {
        if (moved || c.order !== order) payload.push({ id, order, ...(moved && { status: to }) })
      } else if (c.order !== order) payload.push({ id: cid, order })
    })
    setActiveId(null)
    setDragItems(null)
    if (payload.length) reorder(payload)
  }

  const activeCard = activeId ? byId.get(activeId) : undefined

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={(e) => {
        setActiveId(String(e.active.id))
        setDragItems(base)
      }}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={cancel}
      accessibility={{
        screenReaderInstructions: {
          draggable: "To pick up a project, press space. Use the arrow keys to move it, space to drop, escape to cancel.",
        },
      }}
    >
      <div className={statusHeaders ? "space-y-6" : "space-y-4"}>
        {OVERVIEW_STATUSES.map((status) => {
          const ids = current[status]
          const dragging = !!activeId
          if (ids.length === 0 && !dragging) return null
          const collapsed = status === "done" && !doneOpen
          return (
            <Section
              key={status}
              status={status}
              count={ids.length}
              collapsed={collapsed}
              heading={statusHeaders || status === "done"}
              onToggle={status === "done" ? () => setDoneOpen((o) => !o) : undefined}
            >
              <SortableContext id={status} items={collapsed ? [] : ids} strategy={rectSortingStrategy}>
                <DropArea
                  id={status}
                  empty={ids.length === 0 || collapsed}
                  dragging={dragging}
                  hint={statusHeaders ? undefined : LABEL[status]}
                >
                  {!collapsed &&
                    ids.map((cid) => {
                      const c = byId.get(cid)
                      if (!c) return null
                      return (
                        <SortableCard
                          key={cid}
                          card={c}
                          draggable={draggable}
                          onStatusChange={(s) => {
                            // Land at the end of the new section.
                            const last = Math.max(0, ...cards.filter((x) => sectionOf(x) === s).map((x) => x.order ?? 0))
                            setStatus({ id: c.id, status: s, order: last + ORDER_STEP })
                          }}
                        />
                      )
                    })}
                </DropArea>
              </SortableContext>
            </Section>
          )
        })}
      </div>
      <DragOverlay>
        {activeCard && (
          <div className="rounded-lg shadow-lg">
            <ProjectOverviewCardView card={activeCard} handle={<Grip />} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

function Section({
  status,
  count,
  collapsed,
  heading = true,
  onToggle,
  children,
}: {
  status: OverviewStatus
  count: number
  collapsed: boolean
  heading?: boolean
  onToggle?: () => void
  children: React.ReactNode
}) {
  if (!heading) {
    return <section aria-label={`${LABEL[status]}, ${count} projects`}>{children}</section>
  }
  const title = (
    <span className="flex items-center gap-2">
      <StatusDot color={DOT[status]} />
      <span className="text-sm font-medium text-text">
        {LABEL[status]} <span className="font-mono text-text-secondary">· {count}</span>
      </span>
    </span>
  )
  return (
    <section aria-label={`${LABEL[status]}, ${count} projects`} className="space-y-3">
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="flex items-center gap-1 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          {collapsed ? <ChevronRight className="h-4 w-4 text-text-secondary" /> : <ChevronDown className="h-4 w-4 text-text-secondary" />}
          {title}
        </button>
      ) : (
        title
      )}
      {children}
    </section>
  )
}

function DropArea({
  id,
  empty,
  dragging,
  hint,
  children,
}: {
  id: OverviewStatus
  empty: boolean
  dragging: boolean
  /** Status name in the empty drop zone (when there is no heading above it). */
  hint?: string
  children: React.ReactNode
}) {
  // Only empty sections are drop targets of their own; otherwise the cards are.
  // (A droppable section around its cards would swallow keyboard moves.)
  const { setNodeRef, isOver } = useDroppable({ id, disabled: !empty })
  if (empty) {
    // Thin drop zone (empty section while dragging, or collapsed Done).
    return (
      <div
        ref={setNodeRef}
        className={cn(
          "rounded-lg border border-dashed transition-colors",
          dragging ? "flex h-12 items-center justify-center border-border" : "hidden",
          isOver && "border-accent bg-accent-soft/40",
        )}
      >
        {dragging && <span className="text-xs text-text-label">drop here{hint ? ` · ${hint.toLowerCase()}` : ""}</span>}
      </div>
    )
  }
  return (
    <div ref={setNodeRef} className={cn("grid gap-4 rounded-lg sm:grid-cols-2 xl:grid-cols-3", isOver && "bg-accent-soft/20")}>
      {children}
    </div>
  )
}

const Grip = forwardRef<HTMLButtonElement, HTMLAttributes<HTMLButtonElement> & { hidden?: boolean }>(
  function Grip(props, ref) {
    return (
      <button
        ref={ref}
        type="button"
        aria-label="drag to reorder or move to another section"
        title="drag to reorder"
        className={cn(
          "cursor-grab touch-none rounded-sm p-0.5 text-text-label transition-opacity hover:text-text active:cursor-grabbing",
          "focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
          // Desktop: visible on hover; touch screens (no hover): always visible.
          "opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100",
        )}
        {...props}
      >
        <GripVertical className="h-4 w-4" />
      </button>
    )
  },
)

function SortableCard({
  card,
  draggable,
  onStatusChange,
}: {
  card: ProjectOverviewCard
  draggable: boolean
  onStatusChange: (s: OverviewStatus) => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    disabled: !draggable,
  })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("h-full", isDragging && "opacity-30")}
    >
      <ProjectOverviewCardView
        card={card}
        onStatusChange={onStatusChange}
        handle={draggable ? <Grip ref={setActivatorNodeRef} {...attributes} {...listeners} /> : undefined}
      />
    </div>
  )
}
