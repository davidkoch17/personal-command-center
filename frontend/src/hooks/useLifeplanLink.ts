import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { OnTrackChip } from "@/hooks/useLifeplan"

/** Lebensplan v3 part B: the published plan (saved base) on the other pages. */

export interface NextGoal {
  key: string
  label: string
  need: number
  pct: number
  age: number | null
  text: string
}

export interface LinkToday {
  published: string | null
  free_age: number | null
  free_change: number | null
  next_goal: NextGoal | null
  chips: OnTrackChip[]
}

export interface SourcedValue {
  value: number | null
  source: "plan" | "manual"
  override: boolean
  manual: number | null
  plan: number | null
}

export interface BudgetBar {
  month: string
  label: string
  budget: number
  spent: number
  left: number
  pct: number
  over: boolean
  days_left: number
  bonus_month: boolean
  bonus: number | null
  saving_target: number | null
  in_plan: boolean
}

export interface LinkCashflow {
  budget: BudgetBar | null
  saving_goal: SourcedValue
  reserve_target: SourcedValue
  bonus_months: string[]
  published: string | null
}

export interface NetworthPlanPoint {
  month: string
  label: string
  actual: number | null
  plan: number | null
}

export interface LinkNetworth {
  series: NetworthPlanPoint[]
  published?: string | null
  status: { month: string; actual: number; plan: number; diff: number; months: number; text: string; tone: string } | null
}

export interface EtfMonth {
  month: string
  label: string
  plan: number
  actual: number | null
  note: string
  status: "green" | "amber" | "red" | null
  bonus_month: boolean
}

export interface LinkPortfolio {
  year: number
  months: EtfMonth[]
  free: { liquid: number; need: number; pct: number; free_age: number | null } | null
  etf_month: number | null
  published: string | null
}

export interface CheckRecord {
  month: string
  date: string
  free_age: number | null
  dream_age: number | null
  home_age: number | null
  net_worth: number | null
  net_worth_plan: number | null
  net_worth_diff: number | null
  over_budget_months: number
  todo?: string | null
}

export interface ImpactYears {
  before: number | null
  after: number | null
  years: number | null
  text: string
}

export interface ImpactResult {
  kind: string
  amount: number
  age: number
  year: number
  label: string
  free: ImpactYears
  dream: ImpactYears
  home: ImpactYears
  liquid_year: { year: number; diff: number | null }
  target_note?: string | null
}

const LINK = ["lifeplan", "link"]

export function useLinkToday() {
  return useQuery({
    queryKey: [...LINK, "today"],
    queryFn: () => api.get<LinkToday>("/api/lifeplan/link/today"),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  })
}

export function useLinkCashflow(month?: string) {
  return useQuery({
    queryKey: [...LINK, "cashflow", month ?? ""],
    queryFn: () => api.get<LinkCashflow>(`/api/lifeplan/link/cashflow${month ? `?month=${month}` : ""}`),
    staleTime: 60_000,
  })
}

export function useSetPlanOverride() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { kind: "saving" | "reserve"; override: boolean; value?: number | null }) =>
      api.post<{ kind: string; info: SourcedValue }>("/api/lifeplan/link/cashflow/override", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: LINK })
      qc.invalidateQueries({ queryKey: ["cashflow"] })
    },
  })
}

export function useLinkNetworth() {
  return useQuery({
    queryKey: [...LINK, "networth"],
    queryFn: () => api.get<LinkNetworth>("/api/lifeplan/link/networth"),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  })
}

export function useLinkPortfolio() {
  return useQuery({
    queryKey: [...LINK, "portfolio"],
    queryFn: () => api.get<LinkPortfolio>("/api/lifeplan/link/portfolio"),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  })
}

export function useCheckHistory() {
  return useQuery({
    queryKey: [...LINK, "history"],
    queryFn: () => api.get<{ history: CheckRecord[] }>("/api/lifeplan/check/history"),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  })
}

export function planImpact(body: { kind: "purchase" | "income" | "spending"; amount: number; month?: string; label?: string }) {
  return api.post<ImpactResult>("/api/lifeplan/impact", body)
}
