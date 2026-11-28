import { useEffect, useRef, useState } from "react"
import { Check, RotateCcw } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { Skeleton } from "@/components/ui/skeleton"
import { Toggle } from "@/components/ui/toggle"
import { GoalBar } from "@/components/time/goal-bar"
import { useProjectOverviews } from "@/hooks/useProjectOverview"
import {
  projectName,
  usePatchTimeSettings,
  useTimeGoals,
  useTimeSettings,
  type GoalItem,
  type TimeMode,
} from "@/hooks/useTime"
import { cn } from "@/lib/utils"

type SaveValue = number | "auto"

/**
 * Number field for hours (0.5 h steps) that saves on blur / Enter and shows a
 * small tick. With `auto`, the field is empty and shows the auto value greyed;
 * typing a value fixes it, the reset icon brings "auto" back.
 */
function HoursField({
  value,
  auto = false,
  autoValue,
  allowAuto = false,
  max = 744,
  step = 0.5,
  unit = "h",
  label,
  onSave,
}: {
  value: number | null
  auto?: boolean
  autoValue?: number
  allowAuto?: boolean
  max?: number
  step?: number
  unit?: string
  label: string
  onSave: (v: SaveValue) => Promise<unknown>
}) {
  const shown = auto ? "" : value === null ? "" : String(value)
  const [draft, setDraft] = useState(shown)
  const [saved, setSaved] = useState(false)
  const timer = useRef<number>()
  useEffect(() => setDraft(shown), [shown])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  function flash() {
    setSaved(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSaved(false), 1500)
  }

  async function commit(next: SaveValue) {
    try {
      await onSave(next)
      flash()
    } catch {
      setDraft(shown) // the toast says why
    }
  }

  function submit() {
    const text = draft.trim().replace(",", ".")
    if (text === shown) return
    if (text === "") {
      if (allowAuto) void commit("auto")
      else setDraft(shown)
      return
    }
    const n = Number(text)
    if (!Number.isFinite(n) || n < 0 || n > max) {
      setDraft(shown)
      return
    }
    const rounded = Math.round(n / step) * step
    setDraft(String(rounded))
    if (!auto && rounded === value) return
    void commit(rounded)
  }

  return (
    <span className="inline-flex items-center gap-1">
      <span className="relative">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          max={max}
          step={step}
          value={draft}
          placeholder={auto && autoValue !== undefined ? String(+autoValue.toFixed(1)) : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={submit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur()
            if (e.key === "Escape") {
              setDraft(shown)
              ;(e.target as HTMLInputElement).blur()
            }
          }}
          aria-label={label}
          className={cn(
            "h-7 w-[4.5rem] rounded border border-border bg-bg-panel pl-2 pr-6 text-right font-mono text-sm tabular-nums text-text",
            "transition-colors placeholder:text-text-label focus-visible:border-border-focus focus-visible:outline-none",
            "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
          )}
        />
        <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-text-label">{unit}</span>
      </span>
      {allowAuto &&
        (auto ? (
          <span className="w-9 text-[10px] text-text-label">auto</span>
        ) : (
          <button
            type="button"
            title="back to auto"
            aria-label={`reset ${label} to auto`}
            onClick={() => void commit("auto")}
            className="flex w-9 items-center text-text-label hover:text-text"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        ))}
      <Check className={cn("h-3.5 w-3.5 text-success transition-opacity", saved ? "opacity-100" : "opacity-0")} aria-hidden={!saved} />
    </span>
  )
}

/**
 * Settings → Time goals: overall weekly / monthly / Forward % goals, then one row
 * per active project (folder order) with mode, weekly and monthly goal and this
 * week / this month vs. goal. Everything saves inline; this is the one place to
 * edit goals, project colours and the idle prompt.
 */
export function TimeGoalsSection() {
  const settings = useTimeSettings()
  const progress = useTimeGoals()
  const overviews = useProjectOverviews()
  const patch = usePatchTimeSettings()
  const save = (v: Parameters<typeof patch.mutateAsync>[0]) => patch.mutateAsync(v)

  const s = settings.data
  const g = progress.data?.goals ?? s?.goals
  const doneFolders = new Set((overviews.data ?? []).filter((c) => c.status === "done").map((c) => c.folder))
  const weekBy = new Map<string, GoalItem>((progress.data?.week.items ?? []).map((i) => [i.project, i]))
  const monthBy = new Map<string, GoalItem>((progress.data?.month.items ?? []).map((i) => [i.project, i]))
  const rows = Object.entries(s?.project_meta ?? {}).filter(
    ([p, m]) => !doneFolders.has(p) || m.weekly_target_h > 0 || (m.monthly_goal_h ?? 0) > 0,
  )
  const wk = progress.data?.week
  const mo = progress.data?.month
  const ready = Boolean(s && g)

  // "Edit goals" links here as /settings#time-goals: scroll once the table is there.
  useEffect(() => {
    if (ready && window.location.hash === "#time-goals") {
      document.getElementById("time-goals")?.scrollIntoView({ block: "start" })
    }
  }, [ready])

  return (
    <div id="time-goals" className="scroll-mt-20">
    <Panel title="time goals" statusDotColor="accent" meta="weekly + monthly · saved on enter">
      {!s || !g ? (
        <Skeleton className="h-48" />
      ) : (
        <div className="space-y-5">
          {/* Overall goals */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 rounded border border-border p-3">
              <span className="label">overall weekly goal</span>
              <HoursField
                label="overall weekly goal"
                value={g.weekly_total_h}
                auto={g.weekly_auto}
                autoValue={g.weekly_total_effective_h}
                allowAuto
                max={168}
                onSave={(v) => save({ goals: { weekly_total_h: v } })}
              />
              {wk && <GoalBar actual={wk.total.actual_h} goal={wk.total.target_h} status={wk.total.status} expected={wk.total.expected_h} />}
            </div>
            <div className="space-y-1.5 rounded border border-border p-3">
              <span className="label">overall monthly goal</span>
              <HoursField
                label="overall monthly goal"
                value={g.monthly_total_h}
                auto={g.monthly_auto}
                autoValue={g.monthly_total_effective_h}
                allowAuto
                onSave={(v) => save({ goals: { monthly_total_h: v } })}
              />
              {mo && <GoalBar actual={mo.total.actual_h} goal={mo.total.target_h} status={mo.total.status} expected={mo.total.expected_h} />}
            </div>
            <div className="space-y-1.5 rounded border border-border p-3">
              <span className="label">forward % goal</span>
              <HoursField
                label="forward % goal"
                value={g.forward_pct_target}
                max={100}
                step={1}
                unit="%"
                onSave={(v) => save({ goals: { forward_pct_target: v === "auto" ? 70 : v } })}
              />
              <span className="block font-mono text-xs tabular-nums text-text-secondary">
                this week {wk?.forward_pct == null ? "–" : `${Math.round(wk.forward_pct)} %`}
                <span className="text-text-label"> · </span>
                month {mo?.forward_pct == null ? "–" : `${Math.round(mo.forward_pct)} %`}
              </span>
            </div>
          </div>

          {/* Per project */}
          <div className="-mx-1 overflow-x-auto px-1">
            <table className="w-full min-w-[46rem] text-sm">
              <thead>
                <tr className="text-left text-[11px] text-text-label">
                  <th className="pb-1.5 pr-3 font-medium">Project</th>
                  <th className="pb-1.5 pr-3 font-medium">Mode</th>
                  <th className="pb-1.5 pr-3 font-medium">Weekly goal</th>
                  <th className="pb-1.5 pr-3 font-medium">Monthly goal</th>
                  <th className="pb-1.5 pr-3 font-medium">This week</th>
                  <th className="pb-1.5 font-medium">This month</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([p, m]) => {
                  const w = weekBy.get(p)
                  const mm = monthBy.get(p)
                  return (
                    <tr key={p} className="border-t border-border">
                      <td className="py-1.5 pr-3">
                        <span className="flex items-center gap-2 text-text">
                          <label className="relative h-3 w-3 shrink-0 cursor-pointer rounded-full" style={{ background: m.color }} title="change colour">
                            <input
                              type="color"
                              value={m.color}
                              onChange={(e) => void save({ project_meta: { [p]: { color: e.target.value } } })}
                              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                              aria-label={`colour for ${projectName(p)}`}
                            />
                          </label>
                          <span className="truncate">{projectName(p)}</span>
                        </span>
                      </td>
                      <td className="py-1.5 pr-3">
                        <Toggle<TimeMode>
                          value={m.default_mode}
                          onChange={(v) => v !== m.default_mode && void save({ project_meta: { [p]: { default_mode: v } } })}
                          options={[
                            { value: "forward", label: "Forward" },
                            { value: "admin", label: "Admin" },
                          ]}
                        />
                      </td>
                      <td className="py-1.5 pr-3">
                        <HoursField
                          label={`weekly goal for ${projectName(p)}`}
                          value={m.weekly_target_h}
                          max={80}
                          onSave={(v) => save({ project_meta: { [p]: { weekly_target_h: v === "auto" ? 0 : v } } })}
                        />
                      </td>
                      <td className="py-1.5 pr-3">
                        <HoursField
                          label={`monthly goal for ${projectName(p)}`}
                          value={m.monthly_target_h}
                          auto={m.monthly_auto ?? m.monthly_target_h === null}
                          autoValue={m.monthly_goal_h}
                          allowAuto
                          max={350}
                          onSave={(v) => save({ project_meta: { [p]: { monthly_target_h: v } } })}
                        />
                      </td>
                      <td className="w-[11rem] py-1.5 pr-3">
                        <GoalBar actual={w?.actual_h ?? 0} goal={w?.target_h ?? 0} status={w?.status ?? "none"} expected={w?.expected_h} />
                      </td>
                      <td className="w-[11rem] py-1.5">
                        <GoalBar actual={mm?.actual_h ?? 0} goal={mm?.target_h ?? 0} status={mm?.status ?? "none"} expected={mm?.expected_h} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-text-label">
            Monthly goal "auto" = weekly × 4.3. Goal 0 = no goal. Amber = behind pace (less than goal × share of the
            period already passed). Week = Monday–Sunday, month = calendar month. Click a colour dot to change it.
          </p>

          <label className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-sm text-text">
            Ask "still working?" after
            <HoursField
              label="idle prompt minutes"
              value={s.idle_prompt_minutes}
              max={1440}
              step={5}
              unit="min"
              onSave={(v) => save({ idle_prompt_minutes: v === "auto" ? 180 : Math.max(5, v) })}
            />
          </label>
        </div>
      )}
    </Panel>
    </div>
  )
}
