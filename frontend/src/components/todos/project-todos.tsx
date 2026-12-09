import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Panel } from "@/components/ui/panel"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { TodoGroupView } from "@/components/todos/todo-group-view"
import { TodoCard } from "@/components/todos/todo-card"
import { TodoDialog } from "@/components/todos/todo-dialog"
import { QuickAdd } from "@/components/todos/quick-add"
import { ExpandAllToggle } from "@/components/todos/expand-all"
import { useTodos, type Todo } from "@/hooks/useTodos"
import { splitOpen } from "@/components/todos/todo-meta"

/**
 * Open to-dos of one project folder, split with the to-do list's own rule
 * (`splitOpen`): only actionable tasks can be "starred" (working on now);
 * waiting and later tasks — starred or not — go to the "Waiting" / "Later"
 * sub-sections that `TodoGroupView` renders under the project's block.
 */
export function useProjectTodoSplit(folder: string) {
  const query = useTodos()
  const split = useMemo(() => {
    const all = (query.data?.tasks ?? []).filter((t) => t.project === folder && t.status !== "done")
    const { active, waiting, later } = splitOpen(all)
    const starred = active.filter((t) => t.session).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    return {
      // Not-done, not-later (incl. waiting): used for the header's dated chips.
      mine: [...active, ...waiting],
      active,
      waiting,
      later,
      starred,
      others: [...active.filter((t) => !t.session), ...waiting, ...later],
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
  const { data, isLoading, active, starred, others, waiting, later } = useProjectTodoSplit(folder)
  const { setEditing, dialog } = useEditDialog()
  return (
    <div className="space-y-3">
      <Panel
        title="other to-dos"
        statusDotColor={others.length ? "accent" : "muted"}
        meta={`${active.length} open · ${starred.length} starred${waiting.length ? ` · ${waiting.length} waiting` : ""}${later.length ? ` · ${later.length} later` : ""}`}
      >
        <QuickAdd defaults={{ project: folder }} placeholder="add a to-do for this project and press enter" />
        {others.length + starred.length > 0 && (
          <div className="mt-3">
            <ExpandAllToggle />
          </div>
        )}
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
