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
