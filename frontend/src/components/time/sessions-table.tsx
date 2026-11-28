import { useMemo, useState } from "react"
import { Pencil, Plus, Trash2, X } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyState } from "@/components/ui/empty-state"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ModePill } from "@/components/time/now-bar"
import {
  MODE_LABEL,
  projectName,
  toLocalInput,
  useAddSession,
  useDeleteSession,
  useTimeSessions,
  useUpdateSession,
  type ProjectMeta,
  type TimeMode,
  type TimeSession,
} from "@/hooks/useTime"

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
const fmtDur = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`

interface Draft {
  project: string
  mode: TimeMode
  start: string
  end: string
  note: string
}

function ProjectSelect({ value, onChange, projects, meta }: { value: string; onChange: (v: string) => void; projects: string[]; meta: Record<string, ProjectMeta> }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-8" aria-label="project">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {projects.map((p) => (
          <SelectItem key={p} value={p}>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: meta[p]?.color }} />
              {projectName(p)}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function ModeSelect({ value, onChange }: { value: TimeMode; onChange: (v: TimeMode) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as TimeMode)}>
      <SelectTrigger className="h-8" aria-label="mode">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(["forward", "admin"] as TimeMode[]).map((m) => (
          <SelectItem key={m} value={m}>
            {MODE_LABEL[m]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Edit / add row: project, mode, start, end, note. */
function SessionForm({
  draft,
  setDraft,
  projects,
  meta,
  onSave,
  onCancel,
  busy,
  saveLabel,
}: {
  draft: Draft
  setDraft: (d: Draft) => void
  projects: string[]
  meta: Record<string, ProjectMeta>
  onSave: () => void
  onCancel: () => void
  busy: boolean
  saveLabel: string
}) {
  return (
    <div className="grid gap-2 rounded-md border border-border bg-bg p-3 sm:grid-cols-[1.3fr_0.8fr_1.2fr_1.2fr]">
      <ProjectSelect value={draft.project} onChange={(project) => setDraft({ ...draft, project })} projects={projects} meta={meta} />
      <ModeSelect value={draft.mode} onChange={(mode) => setDraft({ ...draft, mode })} />
      <Input type="datetime-local" mono className="h-8" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} aria-label="start" />
      <Input type="datetime-local" mono className="h-8" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} aria-label="end" />
      <Input className="h-8 sm:col-span-3" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="note (optional)" aria-label="note" />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button size="sm" onClick={onSave} disabled={busy || !draft.start || !draft.end}>
          {saveLabel}
        </Button>
      </div>
    </div>
  )
}

/** Session list (newest first) with project / mode filters, inline edit, delete and manual add. */
export function SessionsTable({ projects, meta }: { projects: string[]; meta: Record<string, ProjectMeta> }) {
  const { data } = useTimeSessions()
  const add = useAddSession()
  const update = useUpdateSession()
  const del = useDeleteSession()
  const [project, setProject] = useState("all")
  const [mode, setMode] = useState<"all" | TimeMode>("all")
  const [editing, setEditing] = useState<{ id: string; draft: Draft } | null>(null)
  const [adding, setAdding] = useState<Draft | null>(null)

  const rows = useMemo(
    () => (data?.sessions ?? []).filter((s) => (project === "all" || s.project === project) && (mode === "all" || s.mode === mode)),
    [data, project, mode],
  )

  function newDraft(): Draft {
    const end = new Date()
    end.setSeconds(0, 0)
    const start = new Date(end.getTime() - 60 * 60_000)
    const p = project !== "all" ? project : projects[0] ?? ""
    return { project: p, mode: meta[p]?.default_mode ?? "forward", start: toLocalInput(start), end: toLocalInput(end), note: "" }
  }

  function draftOf(s: TimeSession): Draft {
    return { project: s.project, mode: s.mode, start: toLocalInput(s.start), end: toLocalInput(s.end), note: s.note ?? "" }
  }

  function remove(s: TimeSession) {
    if (!window.confirm(`Delete the session "${projectName(s.project)}, ${fmtDate(s.start)} ${fmtTime(s.start)}–${fmtTime(s.end)}"? This cannot be undone (the last version stays in time_log.json.bak).`)) return
    del.mutate(s.id)
  }

  return (
    <Panel
      title="sessions"
      meta={`${rows.length} shown`}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="w-44">
          <Select value={project} onValueChange={setProject}>
            <SelectTrigger className="h-8" aria-label="filter by project">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">all projects</SelectItem>
              {projects.map((p) => (
                <SelectItem key={p} value={p}>
                  {projectName(p)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-32">
          <Select value={mode} onValueChange={(v) => setMode(v as "all" | TimeMode)}>
            <SelectTrigger className="h-8" aria-label="filter by mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">all modes</SelectItem>
              <SelectItem value="forward">Forward</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button size="sm" className="ml-auto" onClick={() => setAdding(newDraft())} disabled={!!adding}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Add session
        </Button>
      </div>

      {adding && (
        <div className="mb-3">
          <SessionForm
            draft={adding}
            setDraft={setAdding}
            projects={projects}
            meta={meta}
            busy={add.isPending}
            saveLabel="Add"
            onCancel={() => setAdding(null)}
            onSave={() => add.mutate({ ...adding, note: adding.note || undefined }, { onSuccess: () => setAdding(null) })}
          />
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState message="no sessions yet — start a timer on a project page or add one" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-[11px] text-text-label">
                <th className="py-1 pr-2 text-left font-medium">Date</th>
                <th className="px-2 py-1 text-left font-medium">Project</th>
                <th className="px-2 py-1 text-left font-medium">Mode</th>
                <th className="px-2 py-1 text-left font-medium">Start–end</th>
                <th className="px-2 py-1 text-right font-medium">Duration</th>
                <th className="px-2 py-1 text-left font-medium">Note</th>
                <th className="w-16" />
              </tr>
            </thead>
            <tbody>
              {rows.map((s) =>
                editing?.id === s.id ? (
                  <tr key={s.id} className="border-t border-border">
                    <td colSpan={7} className="py-2">
                      <SessionForm
                        draft={editing.draft}
                        setDraft={(d) => setEditing({ id: s.id, draft: d })}
                        projects={projects}
                        meta={meta}
                        busy={update.isPending}
                        saveLabel="Save"
                        onCancel={() => setEditing(null)}
                        onSave={() => {
                          const d = editing.draft
                          const orig = draftOf(s)
                          update.mutate(
                            {
                              id: s.id,
                              ...(d.project !== orig.project && { project: d.project }),
                              ...(d.mode !== orig.mode && { mode: d.mode }),
                              ...(d.start !== orig.start && { start: d.start }),
                              ...(d.end !== orig.end && { end: d.end }),
                              ...(d.note !== orig.note && { note: d.note }),
                            },
                            { onSuccess: () => setEditing(null) },
                          )
                        }}
                      />
                    </td>
                  </tr>
                ) : (
                  <tr key={s.id} className="border-t border-border align-top">
                    <td className="whitespace-nowrap py-1.5 pr-2 font-mono text-xs text-text-secondary">{fmtDate(s.start)}</td>
                    <td className="px-2 py-1.5 text-text">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: meta[s.project]?.color }} />
                        {projectName(s.project)}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      <ModePill mode={s.mode} />
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 font-mono text-xs text-text-secondary">
                      {fmtTime(s.start)}–{fmtTime(s.end)}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums text-text">{fmtDur(s.minutes)}</td>
                    <td className="px-2 py-1.5 text-xs text-text-secondary">
                      {s.note}
                      {s.source === "manual" && <span className="ml-1 text-text-label">(manual)</span>}
                    </td>
                    <td className="whitespace-nowrap py-1.5 text-right">
                      <button type="button" onClick={() => setEditing({ id: s.id, draft: draftOf(s) })} aria-label="edit session" className="rounded-sm p-1 text-text-label hover:text-text">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={() => remove(s)} aria-label="delete session" className="rounded-sm p-1 text-text-label hover:text-danger">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <button type="button" onClick={() => setEditing(null)} className="sr-only">
          <X /> cancel edit
        </button>
      )}
    </Panel>
  )
}
