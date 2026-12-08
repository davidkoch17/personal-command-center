import type { V2Result } from "@/hooks/useLifeplan"
import { NumField } from "../controls"
import { eurE } from "../format"
import { Card, DetailsLink, Tile, Toggle, type V2SectionProps } from "./common"

const pctText = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v * 100)} %`)
const months = (ms: string[]) => (ms.length ? `${ms[0]} to ${ms[ms.length - 1]}` : "no ledger months")

/** Section 1: Today (M0), live from the ledger. */
export function TodaySection({ v2, setV2, pages, result }: V2SectionProps & { result: V2Result }) {
  const t = result.today
  const live = !!v2.live
  const target = t?.saving_target_month ?? v2.money.target
  const buffer = v2.money.buffer as number
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-secondary">
          Your starting point from the dashboard ledger{t?.as_of ? ` (net worth as of ${t.as_of})` : ""}. With "live" on, these values
          start every simulation below.
        </p>
        <DetailsLink pages={pages} page="M0" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Net worth" value={eurE(t?.net_worth)} note={t?.as_of ? `networth_daily.csv, ${t.as_of}` : "no data"} />
        <Tile label="Base net salary / month" value={eurE(t?.net_salary_month)} note={`"Salary" avg, ${months(t?.salary_months ?? [])}`} />
        <Tile label="Personal spending / month" value={eurE(t?.spending_month)} note={`avg ${months(t?.spending_months ?? [])}`} />
        <Tile
          label="Surplus / month"
          value={eurE(t?.surplus_month)}
          tone={t?.surplus_month != null && t.surplus_month < target ? "warning" : "success"}
          note={`target ${eurE(target)} · ${pctText(t?.saving_vs_target)} of it`}
        />
        <Tile
          label="Buffer (cash)"
          value={eurE(t?.cash)}
          tone={t?.buffer_pct != null && t.buffer_pct >= 1 ? "success" : "warning"}
          note={`target ${eurE(buffer)} · ${pctText(t?.buffer_pct)}`}
        />
        <Tile label="Portfolio" value={eurE(t?.portfolio)} note="ETFs + crypto" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Start values used by the plan">
          <Toggle label="Use live values from the ledger" checked={live} onChange={(v) => setV2(["live"], v)} />
          <div className="mt-2 grid grid-cols-2 gap-x-6 text-xs">
            <span className="text-text-secondary">Source</span>
            <span className="text-right font-mono">{result.start.source}</span>
            <span className="text-text-secondary">Net worth</span>
            <span className="text-right font-mono">{eurE(result.start.net_worth)}</span>
            <span className="text-text-secondary">Spending per year</span>
            <span className="text-right font-mono">{eurE(result.start.spending_year)}</span>
            <span className="text-text-secondary">Cash / ETF</span>
            <span className="text-right font-mono">
              {eurE(result.start.cash)} / {eurE(result.start.etf)}
            </span>
          </div>
        </Card>
        <Card title="Manual start values (used when live is off)">
          <NumField label="Net worth" kind="eur" value={v2.today.net_worth} onChange={(v) => setV2(["today", "net_worth"], v)} disabled={live} />
          <NumField label="Spending per year" kind="eur" value={v2.today.spending_year} onChange={(v) => setV2(["today", "spending_year"], v)} disabled={live} />
          <NumField label="Cash" kind="eur" value={v2.today.cash} onChange={(v) => setV2(["today", "cash"], v)} disabled={live} />
          <NumField label="ETF / portfolio" kind="eur" value={v2.today.etf} onChange={(v) => setV2(["today", "etf"], v)} disabled={live} />
        </Card>
      </div>
    </div>
  )
}
