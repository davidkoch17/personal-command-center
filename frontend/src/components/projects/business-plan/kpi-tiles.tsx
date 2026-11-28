import type { ReactNode } from "react"
import { ChevronDown } from "lucide-react"
import type { BpSetupResult, BpSummary, Scenario } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"
import { eur, fmtUnit, isNum, kpi, signTone } from "./format"

/**
 * The values for the selected set-up and scenario. For the set-up the detail
 * was exported for, the precise `kpis[]` values are used; for any other
 * set-up, `setups[id].results[scenario]` (only the fields it has).
 */
export function selectedValues(bp: BpSummary, scenario: Scenario, setupId: number | undefined) {
  const active = bp.setup?.active_setup
  const fromKpi = (id: string) => kpi(bp, id)?.values[scenario]
  const isActive = setupId === undefined || setupId === active
  const r: BpSetupResult | undefined = bp.setups?.find((s) => s.id === setupId)?.results[scenario]
  const pick = (id: keyof BpSetupResult) => (isActive ? fromKpi(id) : r?.[id])
  return {
    isActive,
    contrib: pick("contrib"),
    op: pick("op"),
    netrev_h: pick("netrev_h"),
    cash_upfront: pick("cash_upfront"),
    peak_need: pick("peak_need"),
    ni24: pick("ni24"),
    payback: pick("payback"),
    // Not in setups[].results — only known for the exported set-up.
    drv_h: isActive ? fromKpi("drv_h") : undefined,
    be_fare: isActive ? fromKpi("be_fare") : undefined,
  }
}

function Tile({
  label,
  children,
  sub,
  onClick,
  pressed,
}: {
  label: string
  children: ReactNode
  sub?: ReactNode
  onClick?: () => void
  pressed?: boolean
}) {
  const body = (
    <>
      <span className="label flex items-center justify-between gap-1">
        {label}
        {onClick && <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", pressed && "rotate-180")} />}
      </span>
      <span className="mt-1 block font-mono text-xl font-semibold tabular-nums">{children}</span>
      {sub && <span className="mt-0.5 block text-[11px] leading-snug text-text-label">{sub}</span>}
    </>
  )
  const cls = "min-w-0 rounded-md border border-border bg-bg px-3 py-2.5 text-left"
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={pressed}
      className={cn(cls, "transition-colors hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info/50", pressed && "border-info/50")}
    >
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  )
}

/** Block 2 — five KPI tiles for the selected scenario and set-up. */
export function KpiTiles({
  bp,
  scenario,
  setupId,
  peakOpen,
  onTogglePeak,
}: {
  bp: BpSummary
  scenario: Scenario
  setupId: number | undefined
  peakOpen: boolean
  onTogglePeak: () => void
}) {
  const v = selectedValues(bp, scenario, setupId)
  const plan = bp.sensitivity?.plan_fare_h_base
  const onlyActive = "only exported for the detailed set-up"
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      <Tile label="Contribution per car / month">
        <span className={signTone(v.contrib)}>{eur(v.contrib)}</span>
      </Tile>
      <Tile label="Net revenue vs. driver cost / h" sub={v.drv_h === undefined ? `driver cost ${onlyActive}` : undefined}>
        <span className="flex flex-col text-base leading-tight">
          <span className="flex items-baseline justify-between gap-2">
            <span className="font-sans text-[11px] font-normal text-text-label">net revenue</span>
            <span className="text-text">{fmtUnit(v.netrev_h, "EUR/h")}</span>
          </span>
          <span className="flex items-baseline justify-between gap-2">
            <span className="font-sans text-[11px] font-normal text-text-label">driver cost</span>
            <span className="text-danger">{v.drv_h === undefined ? "–" : fmtUnit(v.drv_h, "EUR/h")}</span>
          </span>
        </span>
      </Tile>
      <Tile label="Break-even gross fare / h" sub={isNum(plan) ? `plan ${fmtUnit(plan, "EUR/h")} (base)` : undefined}>
        <span className="text-text">{v.be_fare === undefined ? "–" : fmtUnit(v.be_fare, "EUR/h")}</span>
      </Tile>
      <Tile label="Cash needed before launch">
        <span className="text-text">{eur(v.cash_upfront)}</span>
      </Tile>
      <Tile label="Peak funding need" sub="click for the bridge" onClick={onTogglePeak} pressed={peakOpen}>
        <span className="text-text">{eur(v.peak_need)}</span>
      </Tile>
    </div>
  )
}
