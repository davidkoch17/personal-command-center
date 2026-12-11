import { lazy, Suspense, useState, type ReactNode } from "react"
import { Link, useParams } from "react-router-dom"
import { ChevronDown, ChevronRight, ExternalLink, File, FileText, Folder, Inbox, Send } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { InlineMd, WikilinkProvider } from "@/components/ui/inline-markdown"
import { ChatMarkdown } from "@/components/chat/chat-markdown"
import { AttentionBadges, StatusPicker } from "@/components/projects/overview-bits"
import { ProjectTodos, StarredTodos, useProjectTodoSplit } from "@/components/todos/project-todos"
import { TodoExpandProvider } from "@/components/todos/expand-all"
import { HeaderChips } from "@/components/projects/header-chips"
import { ProjectTimer } from "@/components/time/project-timer"
import { RoadmapSwimlane } from "@/components/projects/roadmap-swimlane"
import { BusinessPlanPanel } from "@/components/projects/business-plan-panel"
import { BusinessPlanV2 } from "@/components/projects/business-plan/business-plan-v2"
import { RoadmapError, RoadmapPanel } from "@/components/projects/roadmap-panel"
import { IdeasHub } from "@/components/ideas/ideas-hub"
import {
  ddmm,
  obsidianUrl,
  useAppendOverviewUpdate,
  useProjectOverview,
  useSetProjectStatus,
  type ProjectOverview as Overview,
  type RecentFile,
} from "@/hooks/useProjectOverview"
import { useProjectKnowledge } from "@/hooks/useProjectKnowledge"
import { openInOs } from "@/lib/open-in-os"
import { toast } from "@/lib/toast-store"
import { cn } from "@/lib/utils"

// Knowledge hub (map = React Flow + d3-force) only loads for projects that have one.
const KnowledgeSection = lazy(() =>
  import("@/components/knowledge/knowledge-section").then((m) => ({ default: m.KnowledgeSection })),
)

/**
 * One project's overview page, rendered from its `_overview.md`.
 * Decision-first layout: header chips, focus row (starred to-dos | next action +
 * decision), roadmap, business plan, other to-dos, notes and decisions, and a
 * collapsed archive. Writes: status pill, to-dos, and the updates inbox.
 */
export function ProjectOverview() {
  const { id } = useParams<{ id: string }>()
  const { data, isLoading, isError, error } = useProjectOverview(id)

  return (
    <div className="space-y-5">
      <Link to="/projects" className="font-mono text-xs text-text-secondary hover:text-accent">
        ← projects
      </Link>

      {isError && (
        <Panel title="error" statusDotColor="danger">
          <p className="text-text-secondary">could not load project {id}: {String(error)}</p>
        </Panel>
      )}

      {isLoading && (
        <div className="space-y-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      )}

      {data && id && (
        // Expand all / collapse all for this project's to-do cards, remembered per project.
        <TodoExpandProvider key={id} storageKey={`cc-todos-expand-project-${id}`}>
          <OverviewBody id={id} ov={data} />
        </TodoExpandProvider>
      )}
    </div>
  )
}

function OverviewBody({ id, ov }: { id: string; ov: Overview }) {
  const today = new Date().toISOString().slice(0, 10)
  const reviewDue = !!ov.review_by && ov.review_by <= today
  const lastTouch = [ov.activity[0]?.date, ov.recent_files[0]?.modified.slice(0, 10)]
    .filter((d): d is string => !!d)
    .sort()
    .pop()
  const stale = !lastTouch || Date.parse(today) - Date.parse(lastTouch) > 21 * 864e5
  const next = ov.next_action || ov.status_section.next_action
  const setStatus = useSetProjectStatus()
  const { mine } = useProjectTodoSplit(ov.folder)
  const { data: knowledge } = useProjectKnowledge(ov.id)
  // Vault folder of this project (for Obsidian links to roadmap docs).
  const vaultDir = ov.overview_vault_path
    ? ov.overview_vault_path.replace(/\/[^/]*$/, "")
    : `1 - Projects/${ov.folder}`

  // Obsidian [[wikilinks]] anywhere on this page become clickable.
  return (
    <WikilinkProvider>
      {/* 1. Header band */}
      {ov.intro?.nav.length > 0 && (
        <div className="-mt-3 flex flex-wrap gap-x-4 font-mono text-xs text-text-secondary">
          {ov.intro.nav.map((n, i) => (
            <span key={i}>
              <InlineMd text={n} />
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <h1 className="page-title normal-case">{ov.name}</h1>
          {ov.intro?.quote.length > 0 && (
            <p className="max-w-3xl text-sm text-text-secondary">
              <InlineMd text={ov.intro.quote.join(" ")} />
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPicker status={ov.status} onChange={(s) => setStatus({ id: ov.id, status: s })} />
            <AttentionBadges card={{ stale, review_due: reviewDue, review_by: ov.review_by }} />
            <span className="font-mono text-[11px] text-text-label">
              updated {ddmm(ov.updated)} · review {ddmm(ov.review_by)}
            </span>
          </div>
          <HeaderChips ov={ov} todos={mine} />
        </div>
        <div className="flex flex-col items-end gap-2">
          {ov.overview_vault_path && (
            <Button asChild variant="secondary" size="sm">
              <a href={obsidianUrl(ov.overview_vault_path)}>
                <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                Open in Obsidian
              </a>
            </Button>
          )}
          <ProjectTimer folder={ov.folder} />
        </div>
      </div>

      {!ov.exists && (
        <Panel title="no _overview.md" statusDotColor="warning">
          <p className="text-sm text-text-secondary">
            <code className="font-mono">{ov.folder}</code> has no <code className="font-mono">_overview.md</code> yet.
          </p>
        </Panel>
      )}

      {/* 2. Focus row: starred to-dos | next action + open decision */}
      <div className="grid gap-5 lg:grid-cols-2">
        <StarredTodos folder={ov.folder} />
        <Panel title="next action" statusDotColor="accent" className="h-full">
          {next ? (
            <p className="text-sm text-text">
              <InlineMd text={next} />
            </p>
          ) : (
            <EmptyState message="no next action set" />
          )}
          {ov.decision && (
            <div className="mt-4 rounded-sm border border-warning/30 bg-warning/5 px-3 py-2">
              <div className="label mb-0.5 flex items-center justify-between">
                <span>open decision</span>
                {ov.decision_due && <span className="font-mono normal-case">due {ddmm(ov.decision_due)}</span>}
              </div>
              <p className="text-sm text-text">
                <InlineMd text={ov.decision} />
              </p>
            </div>
          )}
          {ov.status_section.current && (
            <p className="mt-4 text-xs text-text-secondary">
              <span className="label mr-1.5">status</span>
              <InlineMd text={ov.status_section.current} />
            </p>
          )}
        </Panel>
      </div>

      {/* 2a. Ideas hub: only on the ideas project (8 - Ideas) */}
      {ov.is_ideas && (
        <Panel title="ideas" statusDotColor="accent">
          <IdeasHub compact />
        </Panel>
      )}

      {/* 2b. Knowledge hub: only when the project has a "3 - Knowledge" folder */}
      {knowledge?.exists && (
        <Suspense fallback={null}>
          <KnowledgeSection projectId={ov.id} />
        </Suspense>
      )}

      {/* 3. Roadmap: _roadmap.json swimlanes, else the ## 🗺 list, else nothing */}
      {ov.roadmap ? (
        <RoadmapSwimlane roadmap={ov.roadmap} vaultDir={vaultDir} projectId={ov.id} />
      ) : ov.roadmap_md ? (
        <RoadmapPanel markdown={ov.roadmap_md} error={ov.roadmap_error} />
      ) : ov.roadmap_error ? (
        <Panel title="roadmap" statusDotColor="warning">
          <RoadmapError message={ov.roadmap_error} />
        </Panel>
      ) : null}

      {/* 4. Business plan: bp_summary.json, else the ## 📊 markdown, else nothing */}
      {ov.bp_summary ? (
        (ov.bp_summary.version ?? 1) >= 2 ? (
          <BusinessPlanV2
            projectId={ov.id}
            bp={ov.bp_summary}
            vaultDir={ov.bp_vault_dir}
            modelPath={ov.bp_model_path}
            modelExists={ov.bp_model_exists}
            tablesAvailable={ov.bp_tables_available}
          />
        ) : (
          <BusinessPlanPanel bp={ov.bp_summary} modelPath={ov.bp_model_path} modelExists={ov.bp_model_exists} />
        )
      ) : ov.plan_md ? (
        <Panel title="business plan" statusDotColor="accent">
          <div className="text-sm text-text-secondary">
            <ChatMarkdown text={ov.plan_md} />
          </div>
        </Panel>
      ) : null}
      {ov.bp_summary_error && <SideFileError message={ov.bp_summary_error} />}

      {/* 5. Other to-dos (starred ones are in the focus row) */}
      <ProjectTodos folder={ov.folder} />

      {/* 6. Decisions log */}
      <Panel title="notes and decisions">
        {ov.notes_md ? (
          <div className="text-sm text-text-secondary">
            <ChatMarkdown text={ov.notes_md} />
          </div>
        ) : (
          <EmptyState message="no notes yet" />
        )}
      </Panel>

      {/* 7. Archive (collapsed by default, remembered per project) */}
      <Archive projectId={ov.id}>
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="recent activity" meta={ov.activity.length ? `${ov.activity.length}` : undefined}>
            {ov.activity.length === 0 ? (
              <EmptyState message="no activity yet" />
            ) : (
              <ol className="relative space-y-3 border-l border-border pl-4">
                {ov.activity.map((a, i) => (
                  <li key={i} className="relative text-sm">
                    <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-accent" />
                    <span className="mr-2 font-mono text-xs text-text-label">{a.date_raw || "—"}</span>
                    <span className="text-text-secondary">
                      <InlineMd text={a.text} />
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
          <Panel title="recently changed files" meta={`${ov.recent_files.length}`}>
            {ov.recent_files.length === 0 ? (
              <EmptyState icon={File} message="no files in the project folder" />
            ) : (
              <ul className="space-y-0.5">
                {ov.recent_files.map((f) => (
                  <li key={f.rel_path}>
                    <RecentFileRow file={f} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <WhereTable ov={ov} />
        <UpdatesBox id={id} updates={ov.updates} />
      </Archive>
    </WikilinkProvider>
  )
}

/** A side file (_roadmap.json / bp_summary.json) exists but could not be read. */
function SideFileError({ message }: { message: string }) {
  return (
    <Panel title="could not read side file" statusDotColor="warning">
      <p className="font-mono text-xs text-text-secondary">{message}</p>
    </Panel>
  )
}

const ARCHIVE_KEY = "cc-project-archive-open:"

/** Collapsed-by-default archive block; open state remembered per project in localStorage. */
function Archive({ projectId, children }: { projectId: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(ARCHIVE_KEY + projectId) === "1"
    } catch {
      return false
    }
  })
  function toggle() {
    setOpen((o) => {
      try {
        localStorage.setItem(ARCHIVE_KEY + projectId, o ? "0" : "1")
      } catch {
        /* storage blocked: state just isn't remembered */
      }
      return !o
    })
  }
  return (
    <section aria-label="archive" className="space-y-5">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 border-t border-border pt-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        {open ? <ChevronDown className="h-4 w-4 text-text-secondary" /> : <ChevronRight className="h-4 w-4 text-text-secondary" />}
        <span className="label">archive</span>
        <span className="text-xs text-text-label">recent activity, changed files, where things live, updates inbox</span>
      </button>
      {open && children}
    </section>
  )
}

// --- files --------------------------------------------------------------------
/** Opens .md files in Obsidian, everything else via the OS. */
function FileLink({
  path,
  vaultPath,
  isDir = false,
  className,
  children,
}: {
  path: string
  vaultPath: string | null
  isDir?: boolean
  className?: string
  children: ReactNode
}) {
  const cls = cn("text-left hover:text-accent transition-colors", className)
  if (!isDir && vaultPath && path.toLowerCase().endsWith(".md")) {
    return (
      <a href={obsidianUrl(vaultPath)} className={cls}>
        {children}
      </a>
    )
  }
  return (
    <button type="button" onClick={() => openInOs(path)} className={cls}>
      {children}
    </button>
  )
}

function fmtModified(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}. ${p(d.getHours())}:${p(d.getMinutes())}`
}

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 ** 2).toFixed(1)} MB`
}

function RecentFileRow({ file }: { file: RecentFile }) {
  const isMd = file.name.toLowerCase().endsWith(".md")
  const Icon = isMd ? FileText : File
  const dir = file.rel_path.includes("/") ? file.rel_path.slice(0, file.rel_path.lastIndexOf("/")) : ""
  return (
    <FileLink
      path={file.path}
      vaultPath={file.vault_path}
      className="flex w-full items-start gap-2 rounded-sm px-1.5 py-1 hover:bg-bg-panel-hover"
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-label" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-text">{file.name}</span>
        {dir && <span className="block truncate font-mono text-[10px] text-text-label">{dir}</span>}
      </span>
      <span className="shrink-0 text-right font-mono text-[10px] leading-4 text-text-label">
        {fmtModified(file.modified)}
        <br />
        {fmtSize(file.size)}
      </span>
    </FileLink>
  )
}

function WhereTable({ ov }: { ov: Overview }) {
  const { headers, rows, extra } = ov.files_table
  return (
    <Panel title="where things live">
      {rows.length === 0 ? (
        <EmptyState icon={Folder} message="no table yet" />
      ) : (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full text-sm">
            {headers.length > 0 && (
              <thead>
                <tr className="border-b border-border text-left">
                  {headers.map((h, i) => (
                    <th key={i} className="label px-1 pb-1.5 font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b border-border/50 align-top last:border-0">
                  {r.cells.map((c, ci) => (
                    <td key={ci} className={cn("px-1 py-1.5", ci === 0 ? "whitespace-nowrap text-text" : "text-text-secondary")}>
                      {ci === 0 && r.path ? (
                        <FileLink path={r.path} vaultPath={r.vault_path} isDir={r.is_dir} className="inline-flex items-center gap-1.5">
                          {r.is_dir ? <Folder className="h-3.5 w-3.5 text-text-label" /> : <FileText className="h-3.5 w-3.5 text-text-label" />}
                          <InlineMd text={c.replace(/`/g, "")} />
                        </FileLink>
                      ) : (
                        <InlineMd text={c} />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {extra && (
        <div className="mt-2 text-xs text-text-label">
          <ChatMarkdown text={extra} />
        </div>
      )}
    </Panel>
  )
}

// --- updates inbox ----------------------------------------------------------------
function UpdatesBox({ id, updates }: { id: string; updates: string[] }) {
  const [text, setText] = useState("")
  const append = useAppendOverviewUpdate(id)

  function send() {
    const t = text.trim()
    if (!t) return
    append.mutate(t, {
      onSuccess: () => {
        setText("")
        toast.success("update saved", "Claude will fold it in next session.")
      },
      onError: (e) => toast.error("could not save", String(e)),
    })
  }

  return (
    <Panel title="updates" statusDotColor={updates.length ? "accent" : "muted"} meta={updates.length ? `${updates.length} pending` : undefined}>
      <div className="space-y-2">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send()
          }}
          placeholder="e.g. called payroll, waiting for a reply (Ctrl+Enter)"
          rows={2}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-text-label">
            goes under 💬 Updates in _overview.md · Claude folds it in
          </span>
          <Button size="sm" onClick={send} disabled={!text.trim() || append.isPending}>
            <Send className="mr-1.5 h-3.5 w-3.5" />
            send
          </Button>
        </div>
      </div>
      <div className="mt-4">
        <div className="label mb-1.5">not yet folded in</div>
        {updates.length === 0 ? (
          <EmptyState icon={Inbox} message="inbox is empty" />
        ) : (
          <ul className="space-y-1 text-sm text-text-secondary">
            {updates.map((u, i) => (
              <li key={i}>
                <InlineMd text={u.replace(/^[-*]\s+/, "")} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  )
}
