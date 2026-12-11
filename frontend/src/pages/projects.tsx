import { useMemo } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { FileText, FolderKanban, Lightbulb, X } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { ProjectBoard, byOrder } from "@/components/projects/project-board"
import { TimeTile } from "@/components/time/time-tile"
import { useProjectOverviews, type ProjectOverviewCard } from "@/hooks/useProjectOverview"
import { StatusDot } from "@/components/ui/status-dot"
import { cn } from "@/lib/utils"

type Filter = "active" | "open" | "review_due" | "stale"

const FILTERS: Record<Filter, { label: string; test: (c: ProjectOverviewCard) => boolean }> = {
  active: { label: "active projects", test: (c) => c.status === "active" },
  open: { label: "open to-dos", test: (c) => (c.todo_open ?? 0) > 0 },
  review_due: { label: "review due", test: (c) => c.review_due },
  stale: { label: "stale", test: (c) => c.stale },
}

/** Open Items filter: most open to-dos first, then the normal order. */
const byOpenTodos = (a: ProjectOverviewCard, b: ProjectOverviewCard) =>
  (b.todo_open ?? 0) - (a.todo_open ?? 0) || byOrder(a, b)

/** Cards in group blocks, ordered by `group_index` (PROJECT_GROUPS in core/config.py, "Other" last). */
function groupBlocks(cards: ProjectOverviewCard[]): { group: string; cards: ProjectOverviewCard[] }[] {
  const blocks = new Map<number, { group: string; cards: ProjectOverviewCard[] }>()
  for (const c of cards) {
    const i = c.group_index ?? Number.MAX_SAFE_INTEGER
    const b = blocks.get(i) ?? { group: c.group ?? "Other", cards: [] }
    b.cards.push(c)
    blocks.set(i, b)
  }
  return [...blocks.entries()].sort(([a], [b]) => a - b).map(([, b]) => b)
}

/**
 * Projects — one card per project folder (`_overview.md`), in group blocks
 * (Career, Capital · Investments, Capital · Business, Life, Other). Inside a
 * block: Active, Waiting, Paused by `order` (status shown as the card's pill),
 * Done collapsed at the bottom. Drag and drop reorders inside a block only;
 * the status pill is a dropdown. The four tiles filter across all blocks
 * (one at a time, kept in `?filter=`).
 */
export function Projects() {
  const { data, isLoading, isError } = useProjectOverviews()
  const [params, setParams] = useSearchParams()
  const raw = params.get("filter")
  const filter = raw && raw in FILTERS ? (raw as Filter) : null
  const cards = data ?? []

  function toggle(f: Filter) {
    setParams((p) => {
      if (filter === f) p.delete("filter")
      else p.set("filter", f)
      return p
    })
  }

  const counts = useMemo(
    () => ({
      active: cards.filter(FILTERS.active.test).length,
      open: cards.reduce((n, c) => n + (c.todo_open ?? 0), 0),
      waiting: cards.reduce((n, c) => n + (c.todo_waiting ?? 0), 0),
      review_due: cards.filter(FILTERS.review_due.test).length,
      stale: cards.filter(FILTERS.stale.test).length,
    }),
    [cards],
  )
  const shown = filter ? cards.filter(FILTERS[filter].test) : cards

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="page-title">projects</h1>
        <div className="flex gap-4 font-mono text-xs text-text-secondary">
          <Link to="/ideas" className="inline-flex items-center gap-1 hover:text-accent">
            <Lightbulb className="h-3.5 w-3.5" /> ideas
          </Link>
          <Link to="/todos" className="inline-flex items-center gap-1 hover:text-accent">
            <FileText className="h-3.5 w-3.5" /> to-dos
          </Link>
        </div>
      </div>

      {/* Key figures — click to filter (one at a time) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Tile
          label="active projects"
          value={isLoading ? "…" : `${counts.active}/${cards.length}`}
          pressed={filter === "active"}
          onClick={() => toggle("active")}
        />
        <Tile
          label="open items"
          value={isLoading ? "…" : String(counts.open)}
          sub={counts.waiting ? `${counts.waiting} waiting · to-dos` : "to-dos in todos.json"}
          pressed={filter === "open"}
          onClick={() => toggle("open")}
        />
        <Tile
          label="review due"
          value={isLoading ? "…" : String(counts.review_due)}
          tone={counts.review_due ? "danger" : undefined}
          pressed={filter === "review_due"}
          onClick={() => toggle("review_due")}
        />
        <Tile
          label="stale"
          value={isLoading ? "…" : String(counts.stale)}
          tone={counts.stale ? "warning" : undefined}
          sub="quiet for >21 days"
          pressed={filter === "stale"}
          onClick={() => toggle("stale")}
        />
        <TimeTile />
      </div>

      {filter && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <span>
            showing <span className="text-text">{FILTERS[filter].label}</span> · {shown.length} of {cards.length} projects
            · drag and drop is off while filtered
          </span>
          <button
            type="button"
            onClick={() => toggle(filter)}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-bg-panel px-2 py-0.5 hover:border-border-focus hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <X className="h-3 w-3" /> clear filter
          </button>
        </div>
      )}

      {isError && (
        <Panel title="error" statusDotColor="danger">
          <p className="text-text-secondary">could not load projects. is the backend running?</p>
        </Panel>
      )}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : isError ? null : cards.length === 0 ? (
        <EmptyState icon={FolderKanban} message="no project folders found." />
      ) : shown.length === 0 ? (
        <Panel>
          <EmptyState message="no project matches this filter" />
        </Panel>
      ) : (
        <div className="space-y-8">
          {groupBlocks(shown).map((b) => (
            <section key={b.group} aria-label={`${b.group}, ${b.cards.length} projects`} className="space-y-3">
              <h2 className="flex items-center gap-2 border-b border-border pb-2 normal-case">
                <StatusDot color="muted" />
                <span className="label">{b.group}</span>
                <span className="font-mono text-[11px] text-text-label">{b.cards.length}</span>
              </h2>
              <ProjectBoard
                cards={b.cards}
                sort={filter === "open" ? byOpenTodos : byOrder}
                draggable={!filter}
                statusHeaders={false}
              />
            </section>
          ))}
        </div>
      )}

      {filter === "open" && (
        <Link
          to="/todos?view=all&group=project"
          className="inline-block font-mono text-xs text-text-secondary hover:text-accent"
        >
          Show all open to-dos →
        </Link>
      )}
    </div>
  )
}

function Tile({
  label,
  value,
  sub,
  tone,
  pressed,
  onClick,
}: {
  label: string
  value: string
  sub?: string
  tone?: "danger" | "warning"
  pressed: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      title={pressed ? "click to clear the filter" : `show only: ${label}`}
      className={cn(
        "panel flex cursor-pointer flex-col gap-1 text-left transition-colors hover:border-border-focus hover:bg-bg-panel-hover",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        pressed && "border-accent bg-accent-soft hover:bg-accent-soft",
      )}
    >
      <span className="label">{label}</span>
      <span
        className={cn(
          "text-lg font-semibold tabular-nums text-text",
          tone === "danger" && "text-danger",
          tone === "warning" && "text-warning",
        )}
      >
        {value}
      </span>
      {sub && <span className="text-[11px] text-text-label">{sub}</span>}
    </button>
  )
}
