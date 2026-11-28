import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Panel } from "@/components/ui/panel"
import { Toggle } from "@/components/ui/toggle"
import { Skeleton } from "@/components/ui/skeleton"
import { TodoGroupView } from "@/components/todos/todo-group-view"
import { TodoDialog } from "@/components/todos/todo-dialog"
import { QuickAdd } from "@/components/todos/quick-add"
import { useTodos, type Todo } from "@/hooks/useTodos"

type Filter = "open" | "session"

/**
 * To-dos of one project (`project == folder`) from the shared todos.json.
 * Renders the same `TodoGroupView` block as the to-dos page grouped "by
 * project" (same header, P1/P2/P3 subheadings, card and drag and drop) and
 * uses the same query, so changes show up in both places immediately.
 */
export function ProjectTodos({ folder }: { folder: string }) {
  const { data, isLoading } = useTodos()
  const [filter, setFilter] = useState<Filter>("open")
  const [editing, setEditing] = useState<Todo | null>(null)

  const { shown, openCount, sessionCount } = useMemo(() => {
    const mine = (data?.tasks ?? []).filter((t) => t.project === folder && t.status !== "done")
    const session = mine.filter((t) => t.session)
    return {
      shown: filter === "session" ? session : mine,
      openCount: mine.length,
      sessionCount: session.length,
    }
  }, [data, folder, filter])

  const projects = data?.projects ?? []
  const areas = data?.areas ?? []

  return (
    <div className="space-y-3">
      <Panel
        title={`to-dos · ${openCount} open · ${sessionCount} this weekend`}
        statusDotColor={openCount ? "accent" : "muted"}
        meta={<Link to="/todos" className="hover:text-text">working session →</Link>}
      >
        <div className="space-y-3">
          <Toggle<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: "open", label: "all open" },
              { value: "session", label: "session only" },
            ]}
          />
          <QuickAdd
            defaults={filter === "session" ? { project: folder, session: true } : { project: folder }}
            placeholder="add a to-do for this project and press enter"
          />
        </div>
      </Panel>
      {isLoading ? (
        <Skeleton className="h-24" />
      ) : (
        <TodoGroupView
          tasks={shown}
          mode="project"
          onlyProject={folder}
          hideProjectChip
          projects={projects}
          areas={areas}
          onEdit={setEditing}
        />
      )}
      {editing && data && (
        <TodoDialog
          key={editing.id}
          task={editing}
          areas={areas}
          projects={projects}
          defaultProject={data.default_project}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}
