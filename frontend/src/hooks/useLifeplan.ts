import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

// --- Types (mirror modules/lifeplan/inputs.py + model.py) --------------------

export interface CareerStage {
  name: string
  age: number
  fix: number
  bonus: number
}

export interface PriceRange {
  low: number
  high: number
  price: number
}

export interface CarPrice extends PriceRange {
  fees_pct: number
}

export type MilestoneKey = "main_car" | "fun_car" | "house_munich" | "sports_car" | "house_cape"

export interface LifePlanInputs {
  start: {
    birth_year: number
    start_year: number
    start_wealth: number
    wealth_source: "manual" | "dashboard"
  }
  career: {
    path: string
    paths: Record<string, CareerStage[]>
    work_until_age: number
    bonus_factor: number
    md_age: number | null
  }
  spending: { bands: { age: number; pct: number }[] }
  family: {
    marriage_age: number
    partner_gross: number
    child1_age: number
    child2_age: number
  }
  milestones: Record<MilestoneKey, number>
  assumptions: Record<string, number>
  one_off: {
    house_munich: PriceRange
    main_car: CarPrice
    sports_car: CarPrice
    fun_car: CarPrice
  }
  running: Record<string, number>
}

export interface YearRow {
  year: number
  age: number
  salary: number
  social: number
  partner_gross: number
  partner_social: number
  taxable: number
  splitting: number
  income_tax: number
  soli_church: number
  employer_pkv: number
  net_income: number
  spend_pct: number
  lifestyle: number
  rent: number
  kids: number
  insurance: number
  homes_cars: number
  buffer: number
  loan_payment: number
  spending: number
  savings: number
  purchases: number
  new_loan: number
  debt: number
  liquid: number
  real_assets: number
  net_worth: number
  goal_reached: boolean
  warning: string
  purchased: MilestoneKey[]
}

export interface MilestoneRow {
  idx: number
  key: MilestoneKey | null
  label: string
  purchase_price: number
  loan: number
  equity: number
  fees_lost: number
  in_asset: number
  reserve: number
  liquid_needed: number
  living: number
  car_depreciation: number
  loan_payment: number
  amortization: number
  spending: number
  net_income_needed: number
  gross_income_needed: number
  purchase_age: number | null
  purchase_year: number | null
  financeable: boolean | null
}

export interface OneOffRow {
  key: string
  label: string
  price: number
  fees_pct: number
  fees: number
  total: number
}

export interface LifePlanResult {
  summary: {
    target: number
    goal_age: number | null
    goal_year: number | null
    net_worth_at: Record<string, number | null>
    min_liquid: number
    warnings: number
  }
  years: YearRow[]
  milestones: MilestoneRow[]
  one_off: OneOffRow[]
  lifestyle_variable_monthly: number
  one_off_total: number
  running_total_monthly: number
  career: CareerStage[]
}

export interface LiveWealth {
  total: number
  date: string
  components?: Record<string, number>
}

export interface LifePlanBase {
  inputs: LifePlanInputs
  result: LifePlanResult
  live_wealth: LiveWealth | null
  excel_path: string
}

export interface Scenario {
  id: string
  name: string
  created: string
  updated?: string
  overrides: Record<string, unknown>
  inputs: LifePlanInputs
  v2_overrides?: Record<string, unknown>
  v2_inputs?: Record<string, unknown>
}

const BASE_KEY = ["lifeplan"]
const SCEN_KEY = ["lifeplan", "scenarios"]

/** Base inputs from the Excel + computed plan + live net worth. */
export function useLifePlanBase() {
  return useQuery({
    queryKey: BASE_KEY,
    queryFn: () => api.get<LifePlanBase>("/api/lifeplan"),
    refetchOnWindowFocus: false,
  })
}

export function useScenarios() {
  return useQuery({
    queryKey: SCEN_KEY,
    queryFn: () => api.get<{ scenarios: Scenario[] }>("/api/lifeplan/scenarios"),
    refetchOnWindowFocus: false,
  })
}

/** One-off compute (base + overrides → plan). */
export function computePlan(overrides: unknown) {
  return api.post<{ inputs: LifePlanInputs; result: LifePlanResult }>(
    "/api/lifeplan/compute",
    { overrides },
  )
}

export function useSaveScenario() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { name: string; inputs: LifePlanInputs; id?: string; v2_inputs?: Record<string, unknown> }) =>
      api.post<Scenario>("/api/lifeplan/scenarios", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: SCEN_KEY }),
  })
}

export function useDeleteScenario() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/lifeplan/scenarios/${encodeURIComponent(id)}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: SCEN_KEY }),
  })
}

export function usePromote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (inputs: LifePlanInputs) =>
      api.post<{ backup: string; changed: string[]; inputs: LifePlanInputs; result: LifePlanResult }>(
        "/api/lifeplan/promote",
        { inputs },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: BASE_KEY })
    },
  })
}

export function openExcel() {
  return api.post<{ ok: boolean; opened: string }>("/api/lifeplan/open-excel")
}

// --- v2 (modules/lifeplan/v2.py) ---------------------------------------------

/** v2 inputs as stored in lifeplan_v2.json (percent values as %, e.g. 15 = 15 %). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type V2Inputs = Record<string, any>

export interface Decision {
  id: string
  when: string
  check: string
  if_yes: string
  if_no: string
  status: "open" | "yes" | "no" | "done"
}

export interface V2Today {
  as_of: string | null
  net_worth: number | null
  cash: number | null
  portfolio: number | null
  net_salary_month: number | null
  salary_months: string[]
  spending_month: number | null
  spending_year: number | null
  spending_months: string[]
  surplus_month: number | null
  saving_target_month: number | null
  saving_vs_target: number | null
  buffer_target: number
  buffer_pct: number | null
}

export interface TimelineRow {
  age: number
  year: number
  title: string
  gross: number
  salary_net: number
  carry: number
  side: number
  other: number
  income: number
  /** partner gross pay and net pay (incl. splitting bonus and child benefit); 0 when off */
  partner_gross: number
  partner_net: number
  spending: number
  loc_extra: number
  liquid: number
  real_assets: number
  net_worth: number
  hours: number
  warning: string
  note: string
  loc?: string
  debt?: number
  purchases_out?: number
  /** portfolio needed to be free at the spending then (dashed "free" line) */
  free_need?: number
  flows?: { in: Record<string, number>; out: Record<string, number> }
}

export interface PurchasePlanItem {
  key: string
  label: string
  /** "auto" or a fixed age */
  mode: "auto" | number
  /** age the item is bought (null = never) */
  age: number | null
  price: number
  equity: number
  value: number
  running: number
}

export interface OverviewKpi {
  key: string
  label: string
  age?: number | null
  amount?: number | null
  tab: string
}

export interface OverviewEvent {
  age: number
  kind: "career" | "move" | "business" | "partner" | "child" | "purchase" | "stop"
  label: string
  detail?: string
  tab: string
  key?: string
}

export interface LaneSegment {
  from: number
  to: number
  label: string
  tone?: string
  loc?: string
}

export interface OverviewDriver {
  key: string
  label: string
  tab: string
  value: string
  variation?: string
  dream_age?: number | null
  d_dream?: number | null
  d_nw50?: number | null
  weight: number
}

export interface V2Overview {
  verdict: string
  kpis: OverviewKpi[]
  events: OverviewEvent[]
  lanes: { key: string; label: string; tab: string; segments: LaneSegment[] }[]
  drivers: OverviewDriver[]
  purchases: PurchasePlanItem[]
  dream_line: { value: number; label: string }
  locations: Record<string, string>
}

export interface MilestoneHit {
  key: string
  label: string
  age: number | null
  year: number | null
}

export interface LeverRow {
  key: string
  label: string
  free_age: number | null
  nw40: number | null
  nw50: number | null
  dream_age: number | null
  d_free: number | null
  d_nw40: number | null
  d_nw50: number | null
  d_dream: number | null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>

export interface V2Result {
  inputs: V2Inputs
  start: { source: "live" | "manual"; net_worth: number; spending_year: number; cash: number; etf: number }
  today: V2Today | null
  nearterm: {
    plan: { rows: Loose[]; years: Loose[]; buffer_full: string | null; etf_sold: number }
    car_compare: Loose
    car: { matrix: Loose[]; selected: Loose; detail: Loose | null; saving_before_car: number }
  }
  dream: { params: Loose; result: Loose; levers: Loose[]; presets: Loose[] }
  career: { series: Loose[]; paths: Loose[]; free_lean_target: number | null }
  founder: { reference: Loose; routes: Loose[]; settings: Loose }
  timeline: {
    rows: TimelineRow[]
    milestones: MilestoneHit[]
    net_worth_at: Record<string, number | null>
    warnings: number
    params: Loose
    purchases_on: boolean
    purchases: PurchasePlanItem[]
  }
  levers: { current: Loose; rows: LeverRow[] } | null
  overview: V2Overview
}

export interface V2Catalog {
  cars: Loose[]
  second_homes: Record<string, { name: string; pc: number; up: number; price: number }>
  presets: Record<string, { label: string; v1: Record<string, number>; v2: Loose }>
}

export interface V2Base {
  v2: V2Inputs
  decisions: Decision[]
  updated: string | null
  result: V2Result
  catalog: V2Catalog
  pages: Record<string, string>
  file: string
}

const V2_KEY = ["lifeplan", "v2"]

export function useLifePlanV2() {
  return useQuery({
    queryKey: V2_KEY,
    queryFn: () => api.get<V2Base>("/api/lifeplan/v2"),
    refetchOnWindowFocus: false,
  })
}

/** Excel inputs + v2 inputs → v1 plan and every v2 section. */
export function computeV2(inputs: unknown, v2: V2Inputs, levers = true) {
  return api.post<{ inputs: LifePlanInputs; result: LifePlanResult; v2: V2Result }>(
    "/api/lifeplan/v2/compute",
    { inputs, v2, levers },
  )
}

export function useSaveV2Inputs() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v2: V2Inputs) => api.put<{ v2: V2Inputs }>("/api/lifeplan/v2/inputs", { v2 }),
    onSuccess: () => qc.invalidateQueries({ queryKey: V2_KEY }),
  })
}

export function useSaveDecisions() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (decisions: Decision[]) =>
      api.put<{ decisions: Decision[] }>("/api/lifeplan/v2/decisions", { decisions }),
    onSuccess: () => qc.invalidateQueries({ queryKey: V2_KEY }),
  })
}
