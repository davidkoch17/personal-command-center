import type { Todo } from "@/hooks/useTodos"

/** How the board groups tasks: one block per priority, or one per project. */
export type GroupMode = "priority" | "project"

export const PRIORITIES = [1, 2, 3] as const
export const ORDER_STEP = 10

/** "9 - K&E Mobility" → "K&E Mobility" (the chip shows the name without its number). */
export function projectLabel(folder: string | undefined | null): string {
  if (!folder) return "no project"
  return folder.replace(/^\d+\s*-\s*/, "")
}

/** "9 - K&E Mobility" → "9" (the /projects/:id route id). */
export function projectId(folder: string): string | null {
  const m = /^(\d+)/.exec(folder)
  return m ? String(Number(m[1])) : null
}

/** Clamp anything odd in the file into P1–P3 so every task lands in a block. */
export function prio(task: Pick<Todo, "priority">): number {
  const p = Number(task.priority)
  return p >= 1 && p <= 3 ? p : 3
}

export interface Block {
  id: string // dnd container id
  mode: GroupMode
  value: number | string // priority number or project folder
  label: string
  tasks: Todo[]
}

/** Block container id for a task in the given mode. */
export function blockIdOf(task: Todo, mode: GroupMode): string {
  return mode === "priority" ? `p:${prio(task)}` : `prj:${task.project}`
}

/** Value of the "other" dimension, used for the small subheadings inside a block. */
export function secondaryOf(task: Todo, mode: GroupMode): number | string {
  return mode === "priority" ? task.project : prio(task)
}

export function secondaryLabel(value: number | string, mode: GroupMode): string {
  return mode === "priority" ? projectLabel(String(value)) : `P${value}`
}

/** Comparator inside a block: secondary group (project folder order / priority), then `order`. */
export function blockComparator(mode: GroupMode, projects: string[]) {
  const projIdx = (f: string) => {
    const i = projects.indexOf(f)
    return i === -1 ? projects.length : i
  }
  return (a: Todo, b: Todo): number => {
    const sa = mode === "priority" ? projIdx(a.project) : prio(a)
    const sb = mode === "priority" ? projIdx(b.project) : prio(b)
    return sa - sb || (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title)
  }
}

/**
 * Split tasks into blocks. Priority mode always has P1–P3 (so you can drop into
 * an empty one); project mode has one block per project folder, in folder
 * order, plus any unknown project a task still points to.
 */
export function buildBlocks(tasks: Todo[], mode: GroupMode, projects: string[]): Block[] {
  const cmp = blockComparator(mode, projects)
  if (mode === "priority") {
    return PRIORITIES.map((p) => ({
      id: `p:${p}`,
      mode,
      value: p,
      label: `P${p}`,
      tasks: tasks.filter((t) => prio(t) === p).sort(cmp),
    }))
  }
  const folders = [...projects]
  for (const t of tasks) if (!folders.includes(t.project)) folders.push(t.project)
  return folders.map((f) => ({
    id: `prj:${f}`,
    mode,
    value: f,
    label: projectLabel(f),
    tasks: tasks.filter((t) => t.project === f).sort(cmp),
  }))
}

// --- "Later" (start date) -----------------------------------------------------

/** A later task still surfaces when its due date is this close. */
export const LATER_DUE_SAFETY_DAYS = 7
/** Days a task that came back from "Later" shows the "new" pill. */
export const NEW_PILL_DAYS = 3

/** Today as YYYY-MM-DD in local (Europe/Berlin) time. */
export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
}

/** Whole days from `a` to `b` (both YYYY-MM-DD). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / 86_400_000)
}

/**
 * Not actionable yet: `start` is after today and the task is not due within 7
 * days. Same rule as `store.is_later` in the backend.
 */
export function isLater(task: Pick<Todo, "start" | "due">, today = todayIso()): boolean {
  if (!task.start || task.start <= today) return false
  return !(task.due && daysBetween(today, task.due) <= LATER_DUE_SAFETY_DAYS)
}

/** Came back from "Later" in the last 3 days (start reached), so it gets a "new" pill. */
export function isNewlyActive(task: Pick<Todo, "start" | "status">, today = todayIso()): boolean {
  if (!task.start || task.status === "done" || task.start > today) return false
  return daysBetween(task.start, today) < NEW_PILL_DAYS
}

/** "2027-01-04" → "04.01." */
export function ddmmShort(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`
}

/** "2027-01-04" → "January 2027" (month header in the Later block). */
export function monthLabel(iso: string): string {
  return new Date(`${iso.slice(0, 7)}-01T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })
}

/** Open tasks split into the normal blocks, "Waiting on others" and "Later". */
export function splitOpen(tasks: Todo[], today = todayIso()): { active: Todo[]; waiting: Todo[]; later: Todo[] } {
  const active: Todo[] = []
  const waiting: Todo[] = []
  const later: Todo[] = []
  for (const t of tasks) {
    if (isLater(t, today)) later.push(t)
    else if (t.status === "waiting") waiting.push(t)
    else active.push(t)
  }
  later.sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "") || (a.order ?? 0) - (b.order ?? 0))
  return { active, waiting, later }
}
