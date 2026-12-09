import { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { Plus } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { Button } from "@/components/ui/button"
import { Toggle } from "@/components/ui/toggle"
import { Skeleton } from "@/components/ui/skeleton"
import { ErrorState } from "@/components/ui/error-state"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useTodos, useUpdateTodo, type Todo } from "@/hooks/useTodos"
import { TodoGroupView } from "@/components/todos/todo-group-view"
import { ExpandAllToggle, TodoExpandProvider } from "@/components/todos/expand-all"
import { TodoDialog } from "@/components/todos/todo-dialog"
import { QuickAdd } from "@/components/todos/quick-add"
import { ScreenshotImport } from "@/components/todos/screenshot-import"
import { isLater, todayIso, type GroupMode } from "@/components/todos/todo-meta"

type View = "session" | "all"

const GROUP_KEY = "cc-todos-group"

function readGroupMode(): GroupMode {
  try {
    return localStorage.getItem(GROUP_KEY) === "project" ? "project" : "priority"
  } catch {
    return "priority"
  }
}

/** "By priority" / "By project" choice, remembered per browser. */
export function useGroupMode(): [GroupMode, (m: GroupMode) => void] {
  const [mode, setMode] = useState<GroupMode>(readGroupMode)
  return [
    mode,
    (m) => {
      setMode(m)
      try {
        localStorage.setItem(GROUP_KEY, m)
      } catch {
        /* private mode etc. — the choice just isn't remembered */
      }
    },
  ]
}

/**
 * To-dos — every task from the shared `todos.json` (also edited by chat-Claude
 * and on each project page). Two views: the working session (`session: true`)
 * and all open to-dos; both group by priority or by project and support drag
 * and drop.
 */
export function Todos() {
  const { data, isLoading, isError, refetch } = useTodos()
  const [params, setParams] = useSearchParams()
  const view: View = params.get("view") === "all" ? "all" : "session"
  const area = params.get("area") ?? "all"
  const showDone = params.get("done") === "1"
  const [mode, setMode] = useGroupMode()
  // Deep link "?group=project" (e.g. "Show all open to-dos" on /projects) sets the grouping once.
  const groupParam = params.get("group")
  useEffect(() => {
    if (groupParam !== "project" && groupParam !== "priority") return
    setMode(groupParam)
    setParams((p) => {
      p.delete("group")
      return p
    }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupParam])
  const [editing, setEditing] = useState<Todo | null>(null)
  const [creating, setCreating] = useState(false)
  const update = useUpdateTodo()

  function setParam(key: string, value: string | null) {
    setParams((p) => {
      if (value === null) p.delete(key)
      else p.set(key, value)
      return p
    })
  }

  const tasks = data?.tasks ?? []
  const projects = data?.projects ?? []
  const allAreas = data?.areas ?? []
  const usedAreas = useMemo(() => [...new Set(tasks.map((t) => t.area).filter(Boolean))].sort(), [tasks])

  const { open, done, sessionCount, openTotal, laterTotal } = useMemo(() => {
    const today = todayIso()
    const inView = tasks.filter(
      (t) => (view === "all" || t.session) && (area === "all" || t.area === area),
    )
    // "Later" tasks (start date ahead) count separately, never as open or session.
    const notDone = tasks.filter((t) => t.status !== "done")
    const active = notDone.filter((t) => !isLater(t, today))
    return {
      open: inView.filter((t) => t.status !== "done"),
      done: inView.filter((t) => t.status === "done"),
      sessionCount: active.filter((t) => t.session).length,
      openTotal: active.length,
      laterTotal: notDone.length - active.length,
    }
  }, [tasks, view, area])

  function clearFinished() {
    done.filter((t) => t.session).forEach((t) => update.mutate({ id: t.id, fields: { session: false } }))
  }

  return (
    <TodoExpandProvider storageKey="cc-todos-expand">
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">to-dos</h1>
        <div className="flex items-center gap-2">
          <ScreenshotImport areas={allAreas} />
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="h-3.5 w-3.5" /> new task
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Toggle<View>
          value={view}
          onChange={(v) => setParam("view", v === "all" ? "all" : null)}
          options={[
            { value: "session", label: `working session · ${sessionCount}` },
            { value: "all", label: `all to-dos · ${openTotal}${laterTotal ? ` · ${laterTotal} later` : ""}` },
          ]}
        />
        <Toggle<GroupMode>
          value={mode}
          onChange={setMode}
          options={[
            { value: "priority", label: "by priority" },
            { value: "project", label: "by project" },
          ]}
        />
        <ExpandAllToggle />
        {view === "all" && (
          <div className="w-40">
            <Select value={area} onValueChange={(v) => setParam("area", v === "all" ? null : v)}>
              <SelectTrigger className="h-8" aria-label="filter by area">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">all areas</SelectItem>
                {usedAreas.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary">
          <input
            type="checkbox"
            checked={showDone}
            onChange={(e) => setParam("done", e.target.checked ? "1" : null)}
            className="h-3.5 w-3.5 accent-[rgb(var(--color-accent))]"
          />
          show done ({done.length})
        </label>
      </div>

      <Panel
        title={view === "session" ? "add to the working session" : "add a to-do"}
        statusDotColor="accent"
        meta={
          view === "session" && showDone && done.some((t) => t.session) ? (
            <button type="button" onClick={clearFinished} className="hover:text-text">
              clear finished
            </button>
          ) : undefined
        }
      >
        <QuickAdd
          defaults={view === "session" ? { session: true } : {}}
          placeholder={
            view === "session"
              ? "add something for this session and press enter (paste a list for several)"
              : "add a to-do and press enter (paste a list for several)"
          }
        />
      </Panel>

      {isLoading ? (
        <Skeleton className="h-40" />
      ) : isError ? (
        <ErrorState onRetry={() => refetch()} />
      ) : (
        <TodoGroupView
          tasks={open}
          done={showDone ? done : []}
          mode={mode}
          projects={projects}
          areas={allAreas}
          onEdit={setEditing}
          hideEmpty={mode === "project"}
        />
      )}

      {data && (
        <p className="text-xs text-text-label">
          last updated {data.updated} · drag the grip to reorder, or into another block to change its{" "}
          {mode === "priority" ? "priority" : "project"}
        </p>
      )}

      {(creating || editing) && data && (
        <TodoDialog
          key={editing?.id ?? "new"}
          task={editing}
          areas={allAreas}
          projects={projects}
          defaultProject={data.default_project}
          defaults={view === "session" ? { session: true } : {}}
          onClose={() => {
            setCreating(false)
            setEditing(null)
          }}
        />
      )}
    </div>
    </TodoExpandProvider>
  )
}
