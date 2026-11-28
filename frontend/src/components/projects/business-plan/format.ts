/**
 * Display formatting for business plan numbers (German locale). Formatting only:
 * values are rounded for display, never combined or recomputed — every number
 * comes from the Excel model via bp_summary.json.
 */
import type { BpSummary, Scenario } from "@/hooks/useProjectOverview"

export const SCENARIOS: Scenario[] = ["worst", "base", "best"]
export const SCENARIO_LABEL: Record<Scenario, string> = { worst: "Worst", base: "Base", best: "Best" }

const de = (digits: number) =>
  new Intl.NumberFormat("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** True when the value is a real number (not a text like "none in 24 m"). */
export function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v)
}

/** "−2.580 €" (whole euros), with a real minus sign. Strings pass through. */
export function eur(v: number | string | null | undefined, digits = 0): string {
  if (v === null || v === undefined) return "–"
  if (!isNum(v)) return String(v)
  const s = de(digits).format(Math.abs(v))
  return `${v < 0 ? "−" : ""}${s} €`
}

/** "−2,6 k€" for compact cells. */
export function keur(v: number | null | undefined): string {
  if (!isNum(v)) return "–"
  const s = de(1).format(Math.abs(v) / 1000)
  return `${v < 0 ? "−" : ""}${s} k€`
}

/** Plain German number with up to `max` decimals ("1,5", "14,6"). */
export function num(v: number | string | null | undefined, max = 2): string {
  if (v === null || v === undefined || v === "") return "–"
  if (!isNum(v)) return String(v)
  const s = new Intl.NumberFormat("de-DE", { maximumFractionDigits: max }).format(Math.abs(v))
  return `${v < 0 ? "−" : ""}${s}`
}

/** Value + unit as the summary states it (EUR → €, EUR/h → €/h, % → %). */
export function fmtUnit(v: number | string | null | undefined, unit?: string): string {
  if (v === null || v === undefined || v === "") return "–"
  if (!isNum(v)) return String(v)
  switch (unit) {
    case "EUR":
      return eur(v, Math.abs(v) < 100 && !Number.isInteger(v) ? 2 : 0)
    case "EUR/h": {
      const s = de(2).format(Math.abs(v))
      return `${v < 0 ? "−" : ""}${s} €/h`
    }
    case "%":
      return `${num(v, 1)} %`
    case "month":
    case "months":
      return `month ${num(v, 0)}`
    case undefined:
    case "":
      return num(v)
    default:
      return `${num(v)} ${unit.replace("EUR", "€")}`
  }
}

/** Text colour for signed money values: negative red, positive green, zero neutral. */
export function signTone(v: unknown): string {
  if (!isNum(v) || v === 0) return "text-text"
  return v < 0 ? "text-danger" : "text-success"
}

/** Criterion check (v1 + v2). Text values ("none in 24 m") cannot be compared → null. */
export function passes(value: unknown, op: string, threshold: number): boolean | null {
  if (!isNum(value)) return null
  switch (op) {
    case ">=":
      return value >= threshold
    case ">":
      return value > threshold
    case "<=":
      return value <= threshold
    case "<":
      return value < threshold
    case "==":
      return value === threshold
    default:
      return null
  }
}

/** The KPI entry by id. */
export function kpi(bp: BpSummary, id: string) {
  return bp.kpis.find((k) => k.id === id)
}

/** Payback as shown: number → "month N", text as is. */
export function payback(v: number | string | null | undefined): string {
  if (v === null || v === undefined) return "–"
  return isNum(v) ? `month ${num(v, 0)}` : String(v)
}
