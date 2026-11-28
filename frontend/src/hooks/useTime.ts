import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, ApiError } from "@/lib/api"
import { toast } from "@/lib/toast-store"

/**
 * Focus timer + time tracking (`time_log.json` via /api/time). Mode is
 * "forward" (moves me forward: learning, skill-building, real project work) or
 * "admin" (paperwork, organising, dashboard/system work).
 */

export type TimeMode = "forward" | "admin"
export type TimeRange = "week" | "month" | "year" | "all"

export interface ActiveTimer {
  project: string
  mode: TimeMode
  start: string
  paused_minutes: number
  paused_at: string | null
  paused: boolean
  elapsed_seconds: number
}

export interface TimeSession {
  id: string
  project: string
  mode: TimeMode
  start: string
  end: string
  minutes: number
  note: string
  source: "timer" | "manual"
}

export interface ProjectMeta {
  default_mode: TimeMode
  weekly_target_h: number
  /** Fixed monthly goal; null = auto (weekly × 4.3). */
  monthly_target_h: number | null
  color: string
  /** Derived by the backend (never stored). */
  monthly_auto?: boolean
  monthly_goal_h?: number
}

/** Overall goals. `*_total_h` null = auto (sum of the projects). */
export interface TimeGoals {
  weekly_total_h: number | null
  monthly_total_h: number | null
  forward_pct_target: number
  weekly_total_effective_h: number
  monthly_total_effective_h: number
  weekly_auto: boolean
  monthly_auto: boolean
}

export interface TimeSettings {
  idle_prompt_minutes: number
  week_starts: string
  project_meta: Record<string, ProjectMeta>
  goals: TimeGoals
}

/** reached | behind (actual < goal × share of the period elapsed) | on_track | none (no goal). */
export type GoalStatus = "reached" | "behind" | "on_track" | "none"

export interface GoalItem {
  project: string
  target_h: number
  actual_h: number
  expected_h: number
  behind_h: number
  pct: number | null
  reached: boolean
  status: GoalStatus
  auto: boolean
}

export interface PeriodProgress {
  from: string
  to: string
  elapsed_share: number
  days_left: number
  total: { target_h: number; actual_h: number; expected_h: number; status: GoalStatus }
  forward_pct: number | null
  items: GoalItem[]
}

export interface GoalsProgress {
  ref: string
  goals: TimeGoals
  week: PeriodProgress
  month: PeriodProgress
}

export interface KpiBlock {
  from: string
  to: string
  hours: number
  forward_pct: number | null
  top_project: { project: string; hours: number } | null
}

export interface TimeKpis {
  ref: string
  goals: TimeGoals
  today_h: number
  week: KpiBlock
  prev_week: KpiBlock
  month: KpiBlock
  prev_month: KpiBlock
}

export interface TimeSummary {
  range: TimeRange
  ref: string
  from: string | null
  to: string | null
  total_h: number
  per_project: { project: string; hours: number; forward_h: number; admin_h: number }[]
  per_mode: { forward: number; admin: number }
  forward_pct: number | null
  avg_h_per_active_day: number
  active_days: number
  top_project: { project: string; hours: number } | null
  targets: GoalsProgress & { week_start: string; days_left: number; items: GoalItem[] }
  series: {
    weekly_by_project: { week_start: string; projects: Record<string, number>; total: number }[]
    forward_pct_weekly: { week_start: string; forward_pct: number | null; hours: number }[]
    heatmap: number[][]
  }
  project_meta: Record<string, ProjectMeta>
}

const ACTIVE = ["time", "active"]

function detail(err: unknown): string | undefined {
  if (err instanceof ApiError) {
    try {
      return JSON.parse(err.message).detail ?? err.message
    } catch {
      return err.message
    }
  }
  return err instanceof Error ? err.message : undefined
}

/** The running timer. Polls every 30 s and on window focus, so other tabs stay in sync. */
export function useActiveTimer() {
  return useQuery({
    queryKey: ACTIVE,
    queryFn: () => api.get<{ active: ActiveTimer | null; idle_prompt_minutes: number }>("/api/time/active"),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  })
}

/** Live elapsed seconds for the running timer (ticks every second between polls). */
export function useLiveSeconds(active: ActiveTimer | null | undefined, fetchedAt: number): number {
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    if (!active || active.paused) return
    const t = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [active])
  if (!active) return 0
  if (active.paused) return active.elapsed_seconds
  return active.elapsed_seconds + Math.max(0, Math.floor((nowMs - fetchedAt) / 1000))
}

function useInvalidateTime() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: ["time"] })
    qc.invalidateQueries({ queryKey: ["project-overviews"] })
  }
}

function useTimeMutation<V, R = unknown>(fn: (v: V) => Promise<R>, failMsg: string) {
  const invalidate = useInvalidateTime()
  return useMutation({
    mutationFn: fn,
    onSuccess: invalidate,
    onError: (err) => toast.error(failMsg, detail(err)),
  })
}

export function useStartTimer() {
  return useTimeMutation(
    (v: { project: string; mode?: TimeMode }) =>
      api.post<{ active: ActiveTimer; stopped: TimeSession | null }>("/api/time/start", v),
    "could not start the timer",
  )
}

export function usePauseTimer() {
  return useTimeMutation((_v: void) => api.post("/api/time/pause"), "could not pause")
}

export function useResumeTimer() {
  return useTimeMutation((_v: void) => api.post("/api/time/resume"), "could not resume")
}

export function useStopTimer() {
  return useTimeMutation(
    (v: { note?: string; end?: string }) => api.post<{ session: TimeSession | null }>("/api/time/stop", v),
    "could not stop the timer",
  )
}

export function useTimeSettings() {
  return useQuery({
    queryKey: ["time", "settings"],
    queryFn: () => api.get<TimeSettings>("/api/time/settings"),
    staleTime: 60_000,
  })
}

export function usePatchTimeSettings() {
  return useTimeMutation(
    (v: {
      idle_prompt_minutes?: number
      project_meta?: Record<string, Partial<Omit<ProjectMeta, "monthly_target_h">> & { monthly_target_h?: number | "auto" }>
      goals?: { weekly_total_h?: number | "auto"; monthly_total_h?: number | "auto"; forward_pct_target?: number }
    }) =>
      api.patch<TimeSettings>("/api/time/settings", v),
    "could not save the settings",
  )
}

export function useTimeKpis() {
  return useQuery({
    queryKey: ["time", "kpis"],
    queryFn: () => api.get<TimeKpis>("/api/time/kpis"),
    refetchInterval: 60_000,
  })
}

/** Goal vs. actual with pace for this week and this month (`GET /api/time/goals`). */
export function useTimeGoals() {
  return useQuery({
    queryKey: ["time", "goals"],
    queryFn: () => api.get<GoalsProgress>("/api/time/goals"),
    refetchInterval: 60_000,
  })
}

export function useTimeSummary(range: TimeRange, ref?: string) {
  return useQuery({
    queryKey: ["time", "summary", range, ref ?? "today"],
    queryFn: () => api.get<TimeSummary>(`/api/time/summary?range=${range}${ref ? `&ref=${ref}` : ""}`),
  })
}

export function useTimeSessions() {
  return useQuery({
    queryKey: ["time", "sessions"],
    queryFn: () => api.get<{ sessions: TimeSession[] }>("/api/time/sessions"),
  })
}

export function useAddSession() {
  return useTimeMutation(
    (v: { project: string; mode?: TimeMode; start: string; end: string; note?: string }) =>
      api.post<TimeSession>("/api/time/sessions", v),
    "could not add the session",
  )
}

export function useUpdateSession() {
  return useTimeMutation(
    ({ id, ...fields }: { id: string; project?: string; mode?: TimeMode; start?: string; end?: string; note?: string }) =>
      api.patch<TimeSession>(`/api/time/sessions/${encodeURIComponent(id)}`, fields),
    "could not save the session",
  )
}

export function useDeleteSession() {
  return useTimeMutation(
    (id: string) => api.delete(`/api/time/sessions/${encodeURIComponent(id)}`),
    "could not delete the session",
  )
}

// --- formatting ---------------------------------------------------------------

/** "12.5 h" */
export function fmtHours(h: number | null | undefined, digits = 1): string {
  if (h === null || h === undefined) return "–"
  return `${h.toFixed(digits)} h`
}

/** 2541 s → "0:42:21" (hh:mm:ss) */
export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
}

/** 2541 s → "0:42" (h:mm) */
export function fmtShortClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`
}

/** "9 - K&E Mobility" → "K&E Mobility" */
export function projectName(folder: string): string {
  return folder.replace(/^\d+\s*-\s*/, "")
}

/** "9 - K&E Mobility" → "9" */
export function projectIdOf(folder: string): string | null {
  const m = /^(\d+)/.exec(folder)
  return m ? String(Number(m[1])) : null
}

export const MODE_LABEL: Record<TimeMode, string> = { forward: "Forward", admin: "Admin" }

/** Local datetime-local value ("2026-11-28T21:40") ⇄ ISO. The backend reads naive times as Europe/Berlin. */
export function toLocalInput(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
