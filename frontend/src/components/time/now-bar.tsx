import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { Pause, Play, Square } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  MODE_LABEL,
  fmtClock,
  projectIdOf,
  projectName,
  toLocalInput,
  useActiveTimer,
  useLiveSeconds,
  usePauseTimer,
  useResumeTimer,
  useStopTimer,
} from "@/hooks/useTime"

/** Mode pill: Forward = sea accent, Admin = grey. */
export function ModePill({ mode, className }: { mode: "forward" | "admin"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider",
        mode === "forward" ? "border-accent/40 bg-accent-soft text-accent" : "border-border bg-bg text-text-secondary",
        className,
      )}
    >
      {MODE_LABEL[mode]}
    </span>
  )
}

const IDLE_KEY = "cc-time-idle-ok:"

/** How long ago (in elapsed seconds) the user last answered "Yes, keep going" for this timer. */
function readIdleOk(start: string): number {
  try {
    return Number(sessionStorage.getItem(IDLE_KEY + start) ?? 0)
  } catch {
    return 0
  }
}

/**
 * Slim "now working" bar on every page while a timer runs: project (links to
 * its page), mode pill, live hh:mm:ss, Pause/Resume and Stop. After
 * `idle_prompt_minutes` it asks "Still working on …?" (keep going / stop now /
 * stop at a chosen time). On phones only the project, the time and Stop show.
 */
export function NowWorkingBar() {
  const { data, dataUpdatedAt } = useActiveTimer()
  const active = data?.active ?? null
  const seconds = useLiveSeconds(active, dataUpdatedAt)
  const pause = usePauseTimer()
  const resume = useResumeTimer()
  const stop = useStopTimer()
  const [okAt, setOkAt] = useState(0)
  const [stopAt, setStopAt] = useState<string | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const [note, setNote] = useState("")

  useEffect(() => {
    if (active) setOkAt(readIdleOk(active.start))
    setStopAt(null)
    setNoteOpen(false)
    setNote("")
  }, [active?.start]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!active) return null
  const idle = (data?.idle_prompt_minutes ?? 180) * 60
  const askIdle = seconds >= idle && seconds - okAt >= idle
  const pid = projectIdOf(active.project)
  const name = projectName(active.project)

  function keepGoing() {
    setOkAt(seconds)
    try {
      sessionStorage.setItem(IDLE_KEY + active!.start, String(seconds))
    } catch {
      /* not remembered across reloads */
    }
  }

  function doStop(end?: string) {
    stop.mutate({ note: note.trim() || undefined, end }, { onSuccess: () => setNoteOpen(false) })
  }

  return (
    <div role="status" aria-label="timer running" className="sticky top-0 z-30 border-b border-accent/30 bg-accent-soft/95 backdrop-blur">
      <div className="flex items-center gap-2 px-3 py-1.5 text-sm sm:gap-3 sm:px-4">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", active.paused ? "bg-text-label" : "animate-pulse bg-accent")} aria-hidden />
        {pid ? (
          <Link to={`/projects/${pid}`} className="min-w-0 truncate font-medium text-text hover:underline">
            {name}
          </Link>
        ) : (
          <span className="min-w-0 truncate font-medium text-text">{name}</span>
        )}
        <ModePill mode={active.mode} className="hidden sm:inline-flex" />
        <span className="font-mono tabular-nums text-text">{fmtClock(seconds)}</span>
        {active.paused && <span className="hidden text-xs text-text-secondary sm:inline">paused</span>}
        <span className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => (active.paused ? resume.mutate() : pause.mutate())}
            className="hidden items-center gap-1 rounded-sm border border-border bg-bg-panel px-2 py-0.5 text-xs text-text hover:border-border-focus sm:inline-flex"
          >
            {active.paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            {active.paused ? "Resume" : "Pause"}
          </button>
          <button
            type="button"
            onClick={() => setNoteOpen((o) => !o)}
            className="inline-flex items-center gap-1 rounded-sm border border-danger/40 bg-bg-panel px-2 py-0.5 text-xs text-danger hover:bg-danger/10"
          >
            <Square className="h-3 w-3" /> Stop
          </button>
        </span>
      </div>

      {noteOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            doStop()
          }}
          className="flex flex-wrap items-center gap-2 border-t border-accent/20 px-3 py-1.5 sm:px-4"
        >
          <input
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What did you work on? (optional)"
            aria-label="what did you work on"
            className="h-7 min-w-0 flex-1 rounded-sm border border-border bg-bg-panel px-2 text-xs text-text"
          />
          <button type="submit" disabled={stop.isPending} className="rounded-sm bg-accent px-2 py-1 text-xs text-bg-panel">
            Save
          </button>
          <button type="button" onClick={() => { setNote(""); doStop() }} disabled={stop.isPending} className="rounded-sm border border-border px-2 py-1 text-xs text-text-secondary">
            Skip
          </button>
        </form>
      )}

      {askIdle && !noteOpen && (
        <div className="flex flex-wrap items-center gap-2 border-t border-warning/30 bg-warning/10 px-3 py-1.5 text-xs sm:px-4">
          <span className="font-medium text-text">Still working on {name}?</span>
          <button type="button" onClick={keepGoing} className="rounded-sm border border-border bg-bg-panel px-2 py-0.5 text-text hover:border-border-focus">
            Yes, keep going
          </button>
          <button type="button" onClick={() => doStop()} className="rounded-sm border border-danger/40 bg-bg-panel px-2 py-0.5 text-danger">
            Stop now
          </button>
          {stopAt === null ? (
            <button
              type="button"
              onClick={() => setStopAt(toLocalInput(new Date()))}
              className="rounded-sm border border-border bg-bg-panel px-2 py-0.5 text-text"
            >
              Stop at …
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <input
                type="datetime-local"
                value={stopAt}
                min={toLocalInput(active.start)}
                max={toLocalInput(new Date())}
                onChange={(e) => setStopAt(e.target.value)}
                aria-label="real end time"
                className="h-7 rounded-sm border border-border bg-bg-panel px-1.5 font-mono text-xs text-text"
              />
              <button type="button" onClick={() => doStop(stopAt)} disabled={!stopAt} className="rounded-sm bg-accent px-2 py-0.5 text-bg-panel">
                Stop there
              </button>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
