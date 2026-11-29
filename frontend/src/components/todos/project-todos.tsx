import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Panel } from "@/components/ui/panel"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { TodoGroupView } from "@/components/todos/todo-group-view"
import { TodoCard } from "@/components/todos/todo-card"
import { TodoDialog } from "@/components/todos/todo-dialog"
import { QuickAdd } from "@/components/todos/quick-add"
import { useTodos, type Todo } from "@/hooks/useTodos"
import { isLater, todayIso } from "@/components/todos/todo-meta"

/** Open to-dos of one project folder, split into starred (session) and the rest. */
export function useProjectTodoSplit(folder: string) {
  const query = useTodos()
  const split = useMemo(() => {
    const today = todayIso()
    const all = (query.data?.tasks ?? []).filter((t) => t.project === folder && t.status !== "done")
    // "Later" tasks never count as open or starred; they go to the Later block below.
    const later = all.filter((t) => isLater(t, today))
    const mine = all.filter((t) => !isLater(t, today))
    const starred = mine.filter((t) => t.session).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    return {
      mine,
      later,
      starred,
      others: [...mine.filter((t) => !t.session), ...later],
    }
  }, [query.data, folder])
  return { ...query, ...split }
}

/** Shared edit dialog wiring for both blocks below. */
function useEditDialog() {
  const { data } = useTodos()
  const [editing, setEditing] = useState<Todo | null>(null)
  const dialog =
    editing && data ? (
      <TodoDialog
        key={editing.id}
        task={editing}
        areas={data.areas}
        projects={data.projects}
        defaultProject={data.default_project}
        onClose={() => setEditing(null)}
      />
    ) : null
  return { setEditing, dialog }
}

/**
 * "working on now": the project's starred to-dos (`session: true`) as compact
 * cards — the same TodoCard as everywhere, project chip hidden.
 */
export function StarredTodos({ folder }: { folder: string }) {
  const { data, isLoading, starred } = useProjectTodoSplit(folder)
  const { setEditing, dialog } = useEditDialog()
  return (
    <Panel
      title="working on now"
      statusDotColor={starred.length ? "warning" : "muted"}
      meta={<Link to="/todos" className="hover:text-text">working session →</Link>}
      className="h-full"
    >
      {isLoading ? (
        <Skeleton className="h-16" />
      ) : starred.length === 0 ? (
        <EmptyState message="nothing starred — star a to-do below to pin it here" />
      ) : (
        <div className="w-full min-w-0 divide-y divide-border">
          {starred.map((t) => (
            <TodoCard
              key={t.id}
              task={t}
              projects={data?.projects ?? []}
              areas={data?.areas ?? []}
              onEdit={setEditing}
              hideProjectChip
            />
          ))}
        </div>
      )}
      {dialog}
    </Panel>
  )
}

/**
 * The project's other open to-dos (everything not starred): quick add plus the
 * same `TodoGroupView` block as the to-dos page grouped "by project".
 */
export function ProjectTodos({ folder }: { folder: string }) {
  const { data, isLoading, mine, starred, others, later } = useProjectTodoSplit(folder)
  const { setEditing, dialog } = useEditDialog()
  return (
    <div className="space-y-3">
      <Panel
        title="other to-dos"
        statusDotColor={others.length ? "accent" : "muted"}
        meta={`${mine.length} open · ${starred.length} starred${later.length ? ` · ${later.length} later` : ""}`}
      >
        <QuickAdd defaults={{ project: folder }} placeholder="add a to-do for this project and press enter" />
      </Panel>
      {isLoading ? (
        <Skeleton className="h-24" />
      ) : (
        others.length > 0 && (
          <TodoGroupView
            tasks={others}
            mode="project"
            onlyProject={folder}
            hideProjectChip
            projects={data?.projects ?? []}
            areas={data?.areas ?? []}
            onEdit={setEditing}
          />
        )
      )}
      {dialog}
    </div>
  )
}
