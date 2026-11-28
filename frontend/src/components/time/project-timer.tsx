import { useEffect, useState } from "react"
import { Play, Square } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Toggle } from "@/components/ui/toggle"
import {
  fmtClock,
  useActiveTimer,
  useLiveSeconds,
  useStartTimer,
  useStopTimer,
  useTimeSettings,
  type TimeMode,
} from "@/hooks/useTime"

/**
 * Project page: Forward / Admin switch (default = the project's `default_mode`)
 * and Start working. While this project's timer runs the button is Stop with
 * the live time; Stop asks "What did you work on? (optional)" with Save / Skip.
 * Starting here while another project runs stops that one first (one timer only).
 */
export function ProjectTimer({ folder }: { folder: string }) {
  const settings = useTimeSettings()
  const { data, dataUpdatedAt } = useActiveTimer()
  const active = data?.active ?? null
  const mine = active?.project === folder
  const seconds = useLiveSeconds(mine ? active : null, dataUpdatedAt)
  const start = useStartTimer()
  const stop = useStopTimer()
  const defaultMode = settings.data?.project_meta[folder]?.default_mode ?? "forward"
  const [mode, setMode] = useState<TimeMode>(defaultMode)
  const [asking, setAsking] = useState<{ end: string } | null>(null)
  const [note, setNote] = useState("")

  useEffect(() => setMode(mine && active ? active.mode : defaultMode), [defaultMode, mine, active?.mode]) // eslint-disable-line react-hooks/exhaustive-deps

  function finish(withNote: boolean) {
    stop.mutate(
      { note: withNote ? note.trim() || undefined : undefined, end: asking?.end },
      {
        onSuccess: () => {
          setAsking(null)
          setNote("")
        },
      },
    )
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Toggle<TimeMode>
          value={mode}
          onChange={setMode}
          disabled={mine}
          options={[
            { value: "forward", label: "Forward" },
            { value: "admin", label: "Admin" },
          ]}
        />
        {mine ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setAsking({ end: new Date().toISOString() })}
            className="border-danger/40 text-danger"
            disabled={!!asking}
          >
            <Square className="mr-1.5 h-3.5 w-3.5" />
            Stop <span className="ml-1.5 font-mono tabular-nums">{fmtClock(seconds)}</span>
          </Button>
        ) : (
          <Button size="sm" onClick={() => start.mutate({ project: folder, mode })} disabled={start.isPending}>
            <Play className="mr-1.5 h-3.5 w-3.5" /> Start working
          </Button>
        )}
      </div>
      {asking && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            finish(true)
          }}
          className="flex w-full max-w-sm items-center gap-1.5"
        >
          <input
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What did you work on? (optional)"
            aria-label="what did you work on"
            className="h-8 min-w-0 flex-1 rounded border border-border bg-bg-panel px-2 text-sm text-text"
          />
          <Button type="submit" size="sm" disabled={stop.isPending}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => finish(false)} disabled={stop.isPending}>
            Skip
          </Button>
        </form>
      )}
    </div>
  )
}
