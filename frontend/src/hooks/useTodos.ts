import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, ApiError } from "@/lib/api"
import { toast } from "@/lib/toast-store"

// --- Types (mirror backend/api/todos.py + the todos.json schema) -------------

export type TodoStatus = "open" | "in_progress" | "waiting" | "done"

export interface TodoSubtask {
  title: string
  done: boolean
  priority?: number
}

export interface Todo {
  id: string
  title: string
  area: string
  priority: number
  status: TodoStatus
  due: string | null
  /** "From" date: before it the task sits in the "Later" block (null/absent = active). */
  start?: string | null
  /** What a "waiting" task waits for (kept, but hidden, when it is no longer waiting). */
  waiting_on?: string
  notes: string
  subtasks: TodoSubtask[]
  session?: boolean // on the "working session" list
  /** Project folder name, e.g. "9 - K&E Mobility" (backend fills a default if missing). */
  project: string
  /** Sort position inside its block — lower first, spaced in steps of 10. */
  order: number
  /** Set by the backend when the file has no `project` for this task. */
  project_missing?: boolean
}

export interface TodosResponse {
  version: number
  updated: string
  tasks: Todo[]
  path: string
  statuses: TodoStatus[]
  areas: string[] // fixed area list from the backend (schema v1)
  projects: string[] // valid `project` values: project folders in number order
  default_project: string
}

export type TodoFields = Partial<Omit<Todo, "id" | "project_missing">>

export interface ReorderItem {
  id: string
  order: number
  priority?: number
  project?: string
}

/**
 * One query key for every to-do view (to-dos page, Today, project pages), so a
 * change anywhere shows up everywhere. Project cards carry to-do counts, so
 * their query is invalidated too.
 */
const KEY = ["todos"]
const PROJECT_CARDS_KEY = ["project-overviews"]

/** The whole todos.json. Refetches on focus so chat-Claude edits show up. */
export function useTodos() {
  return useQuery({
    queryKey: KEY,
    queryFn: () => api.get<TodosResponse>("/api/todos"),
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
  })
}

function errorDetail(err: unknown): string | undefined {
  if (err instanceof ApiError) {
    try {
      return JSON.parse(err.message).detail ?? err.message
    } catch {
      return err.message
    }
  }
  return err instanceof Error ? err.message : undefined
}

function useTodoMutation<V>(fn: (vars: V) => Promise<unknown>, failMsg: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: PROJECT_CARDS_KEY })
    },
    onError: (err) => toast.error(failMsg, errorDetail(err)),
  })
}

/**
 * Apply one drag-and-drop. The cache is updated synchronously (no flicker when
 * the dragged card lands), then `POST /api/todos/reorder` saves it in one
 * write; on failure the previous list is restored and a toast explains why.
 */
export function useReorderTodos() {
  const qc = useQueryClient()
  const mutation = useMutation({
    mutationFn: (items: ReorderItem[]) => api.post<{ updated: Todo[] }>("/api/todos/reorder", items),
  })
  return (items: ReorderItem[]) => {
    if (items.length === 0) return
    void qc.cancelQueries({ queryKey: KEY })
    const previous = qc.getQueryData<TodosResponse>(KEY)
    const patch = new Map(items.map((i) => [i.id, i]))
    qc.setQueryData<TodosResponse>(KEY, (data) =>
      data && {
        ...data,
        tasks: data.tasks.map((t) => {
          const p = patch.get(t.id)
          if (!p) return t
          return {
            ...t,
            order: p.order,
            ...(p.priority !== undefined && { priority: p.priority }),
            ...(p.project !== undefined && { project: p.project, project_missing: false }),
          }
        }),
      },
    )
    mutation.mutate(items, {
      onError: (err) => {
        if (previous) qc.setQueryData(KEY, previous)
        toast.error("could not save the new order — undone", errorDetail(err))
      },
      onSettled: () => {
        qc.invalidateQueries({ queryKey: KEY })
        qc.invalidateQueries({ queryKey: PROJECT_CARDS_KEY })
      },
    })
  }
}

export function useCreateTodo() {
  return useTodoMutation((fields: TodoFields) => api.post<Todo>("/api/todos", fields), "could not create task")
}

export function useUpdateTodo() {
  return useTodoMutation(
    ({ id, fields }: { id: string; fields: TodoFields }) =>
      api.patch<Todo>(`/api/todos/${encodeURIComponent(id)}`, fields),
    "could not save task",
  )
}

export function useToggleSubtask() {
  return useTodoMutation(
    ({ id, index, done }: { id: string; index: number; done: boolean }) =>
      api.put<Todo>(`/api/todos/${encodeURIComponent(id)}/subtasks/${index}`, { done }),
    "could not update subtask",
  )
}

export function useDeleteTodo() {
  return useTodoMutation(
    (id: string) => api.delete(`/api/todos/${encodeURIComponent(id)}`),
    "could not delete task",
  )
}

/** Create several tasks in one write (screenshot import). */
export function useCreateTodos() {
  return useTodoMutation(
    (tasks: TodoFields[]) => api.post<{ created: Todo[] }>("/api/todos/batch", { tasks }),
    "could not add tasks",
  )
}

export interface TodoProposal {
  title: string
  area: string
  priority: number
  due: string | null
  subtasks: TodoSubtask[]
  done_in_image: boolean
}

/** Send a screenshot to Claude; returns proposed tasks (nothing is saved). */
export function useImportTodoImage() {
  return useMutation({
    mutationFn: (img: { image_base64: string; mime: string }) =>
      api.post<{ proposals: TodoProposal[] }>("/api/todos/import-image", img),
    onError: (err) => toast.error("could not read the screenshot", errorDetail(err)),
  })
}

export interface ReminderStatus {
  configured: boolean
  server: string
  topic: string | null
  trigger: string
  last_run: string | null
  next_run: string
  preview: { title: string; body: string } | null
}

export function useTodoReminders() {
  return useQuery({
    queryKey: ["todos", "reminders"],
    queryFn: () => api.get<ReminderStatus>("/api/todos/reminders"),
  })
}

export function useSendTestReminder() {
  return useMutation({
    mutationFn: () => api.post<{ sent: boolean; title?: string }>("/api/todos/reminders/test"),
    onSuccess: (r) => toast.success("push sent", r.title),
    onError: (err) => toast.error("push failed", errorDetail(err)),
  })
}
