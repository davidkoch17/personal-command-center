import { useMemo, useState } from "react"
import { ChevronDown, ChevronRight, CheckCircle2, Circle, CircleDot } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { InlineMd } from "@/components/ui/inline-markdown"
import { cn } from "@/lib/utils"

interface Step {
  text: string
  done: boolean
  depth: number
}

interface Phase {
  title: string
  note: string
  done: boolean
  steps: Step[]
}

const ITEM_RE = /^(\s*)[-*]\s+(?:\[( |x|X)\]\s+)?(.*)$/

/**
 * Parses the `## 🗺` roadmap section of `_overview.md`: top-level list items are
 * phases, indented items are steps (any depth). A phase line may carry a note
 * after " — ". Checkboxes are optional; a phase without one counts as done when
 * all its steps are done.
 */
export function parseRoadmap(md: string): Phase[] {
  const phases: Phase[] = []
  for (const line of md.split(/\r?\n/)) {
    const m = ITEM_RE.exec(line)
    if (!m) continue
    const indent = m[1].replace(/\t/g, "  ").length
    const checked = m[2] ? m[2].toLowerCase() === "x" : null
    const text = m[3].trim()
    if (indent === 0) {
      const [title, ...rest] = text.split(" — ")
      phases.push({ title, note: rest.join(" — "), done: checked ?? false, steps: [] })
    } else if (phases.length) {
      phases[phases.length - 1].steps.push({ text, done: checked ?? false, depth: Math.max(1, Math.round(indent / 2)) })
    }
  }
  for (const p of phases) {
    if (p.steps.length && !p.done) p.done = p.steps.every((s) => s.done)
  }
  return phases
}

/** Short line shown when `_roadmap.json` exists but can't be read (the list below is the fallback). */
export function RoadmapError({ message }: { message: string }) {
  return (
    <p className="mb-3 rounded-sm border border-warning/30 bg-warning/5 px-2 py-1 font-mono text-xs text-warning">
      could not read {message} · showing the overview list instead
    </p>
  )
}

/** Roadmap: one row per phase with progress; click a phase to drill down into its steps. */
export function RoadmapPanel({ markdown, error }: { markdown: string; error?: string | null }) {
  const phases = useMemo(() => parseRoadmap(markdown), [markdown])
  const currentIdx = phases.findIndex((p) => !p.done)
  const [open, setOpen] = useState<Set<number>>(() => new Set(currentIdx >= 0 ? [currentIdx] : []))
  const doneCount = phases.filter((p) => p.done).length

  function toggle(i: number) {
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }

  if (!phases.length) return null
  return (
    <Panel title="roadmap" statusDotColor="accent" meta={`${doneCount}/${phases.length} phases done`}>
      {error && <RoadmapError message={error} />}
      <ol className="space-y-1.5">
        {phases.map((p, i) => {
          const stepsDone = p.steps.filter((s) => s.done).length
          const pct = p.steps.length ? Math.round((stepsDone / p.steps.length) * 100) : p.done ? 100 : 0
          const state = p.done ? "done" : i === currentIdx ? "current" : "todo"
          const isOpen = open.has(i)
          return (
            <li
              key={i}
              className={cn(
                "rounded-sm border px-3 py-2",
                state === "current" ? "border-accent-dim/60 bg-accent-soft" : "border-border",
              )}
            >
              <button type="button" onClick={() => toggle(i)} className="flex w-full items-center gap-2 text-left">
                {p.steps.length ? (
                  isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <span className="w-3.5" />
                )}
                {state === "done" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                ) : state === "current" ? (
                  <CircleDot className="h-4 w-4 shrink-0 text-accent" />
                ) : (
                  <Circle className="h-4 w-4 shrink-0 text-text-label" />
                )}
                <span className={cn("min-w-0 flex-1 text-sm", state === "done" ? "text-text-secondary" : "text-text")}>
                  <InlineMd text={p.title} />
                  {p.note && (
                    <span className="ml-2 text-xs text-text-label">
                      <InlineMd text={p.note} />
                    </span>
                  )}
                </span>
                {p.steps.length > 0 && (
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-border sm:block">
                      <span className="block h-full bg-accent" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="font-mono text-xs text-text-secondary">
                      {stepsDone}/{p.steps.length}
                    </span>
                  </span>
                )}
              </button>
              {isOpen && p.steps.length > 0 && (
                <ul className="mt-2 space-y-1 border-l border-border pl-3">
                  {p.steps.map((s, si) => (
                    <li
                      key={si}
                      className="flex items-start gap-2 text-sm"
                      style={{ marginLeft: `${(s.depth - 1) * 16}px` }}
                    >
                      {s.done ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                      ) : (
                        <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-label" />
                      )}
                      <span className={s.done ? "text-text-secondary line-through" : "text-text-secondary"}>
                        <InlineMd text={s.text} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}
