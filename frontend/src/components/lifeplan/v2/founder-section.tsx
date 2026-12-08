import { useState } from "react"
import { Button } from "@/components/ui/button"
import type { V2Result } from "@/hooks/useLifeplan"
import { NumField, NumInput } from "../controls"
import { eurE, eurM } from "../format"
import { Card, DataTable, DetailsLink, SelectField, Toggle, ageText, type V2SectionProps } from "./common"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>

/** Routes from the result back into the stored shape (scenarios as [label, chance, profit, payout]). */
function routesFromResult(routes: Loose[]): Record<string, Loose> {
  const out: Record<string, Loose> = {}
  for (const r of routes) {
    out[r.key] = {
      name: r.name,
      start: r.start,
      years: r.years,
      salary: r.salary,
      capital: r.capital,
      hours: r.hours,
      scenarios: r.scenarios.map((s: Loose) => [s.label, s.chance, s.profit, s.payout]),
    }
  }
  return out
}

/** Section 5: Own company (M5). Side business and company purchase feed the timeline. */
export function FounderSection({ v2, setV2, pages, result }: V2SectionProps & { result: V2Result }) {
  const side = v2.plan.side
  const buy = v2.plan.buy
  const f = v2.founder
  const setS = (k: string) => (v: unknown) => setV2(["plan", "side", k], v)
  const setB = (k: string) => (v: unknown) => setV2(["plan", "buy", k], v)
  const setF = (k: string) => (v: unknown) => setV2(["founder", k], v)
  const [sel, setSel] = useState("search")
  const routes = result.founder.routes
  const ref = result.founder.reference
  const route = routes.find((r) => r.key === sel) ?? routes[0]

  const editRoute = (fn: (r: Loose) => void) => {
    const all = routesFromResult(routes)
    fn(all[route.key])
    setV2(["founder", "routes"], all)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-secondary">
          Your plan: side business from 27, buying a company as an option at about 39. Both go into the timeline. Below, the four founder routes
          as a bet with chances, compared with staying in banking.
        </p>
        <DetailsLink pages={pages} page="M5" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Side business (in the timeline)">
          <Toggle label="Side business" checked={!!side.on} onChange={setS("on")} />
          <NumField label="From age" kind="age" value={side.age} onChange={setS("age")} />
          <NumField label="Profit per year when running" kind="eur" value={side.profit} onChange={setS("profit")} hint="taxed ~45 %" />
          <NumField label="Years to get there" kind="num" value={side.ramp} onChange={setS("ramp")} />
          <NumField label="Sale price (0 = keep)" kind="eur" value={side.sale} onChange={setS("sale")} />
          <NumField label="Sold at age" kind="age" value={side.sale_age} onChange={setS("sale_age")} />
        </Card>
        <Card title="Buy a company (in the timeline)">
          <Toggle label="Buy a company" checked={!!buy.on} onChange={setB("on")} />
          <NumField label="At age" kind="age" value={buy.age} onChange={setB("age")} />
          <NumField label="Own money in" kind="eur" value={buy.equity} onChange={setB("equity")} />
          <NumField label="Years until sale" kind="num" value={buy.years} onChange={setB("years")} />
          <NumField label="Your payout at sale" kind="eur" value={buy.payout} onChange={setB("payout")} hint="taxed 28.5 %" />
          <NumField label="Salary as owner-CEO" kind="eur" value={buy.ceo_salary} onChange={setB("ceo_salary")} hint="replaces career pay" />
        </Card>
      </div>

      <Card title="Founder routes vs. staying in banking">
        <div className="mb-2 grid gap-x-6 sm:grid-cols-3">
          <NumField label="Lifestyle creep for this check" kind="pts" value={f.creep} onChange={setF("creep")} />
          <NumField label="Tax on the exit payout" kind="pts" value={f.exit_tax} onChange={setF("exit_tax")} />
          <NumField label="Salary back in a job after founding" kind="eur" value={f.after_salary} onChange={setF("after_salary")} />
          <SelectField
            label="Banking reference"
            value={f.ib_top}
            onChange={setF("ib_top")}
            options={[
              ["dir", "stalls at Director"],
              ["md", "reaches MD"],
            ]}
          />
          <Toggle label="Stop working once free" checked={!!f.stop_when_free} onChange={setF("stop_when_free")} />
          {f.routes && (
            <div className="flex items-center justify-end">
              <Button size="sm" variant="ghost" onClick={() => setF("routes")(null)}>
                Reset route numbers
              </Button>
            </div>
          )}
        </div>
        <DataTable
          head={["Route", "Start", "Own money in", "Hours / week", "Expected at 40", "Expected at 50", "Chance of beating banking", "Worst case at 50"]}
          right={[1, 2, 3, 4, 5, 6, 7]}
          highlight={(i) => i > 0 && routes[i - 1]?.key === sel}
          rows={[
            [
              <b key="r">Reference: stay in banking, {f.ib_top === "md" ? "reaching MD" : "stalling at Director"}</b>,
              "–",
              "–",
              "60-75",
              eurM(ref.nw40),
              eurM(ref.nw50),
              "–",
              "–",
            ],
            ...routes.map((r) => [
              <button key="n" type="button" className="text-left hover:text-text" onClick={() => setSel(r.key)}>
                {r.name}
              </button>,
              r.start,
              eurE(r.capital),
              r.hours,
              eurM(r.expected40),
              <b key="e">{eurM(r.expected50)}</b>,
              `${Math.round(r.beat_chance * 100)} %`,
              eurM(r.worst50),
            ]),
          ]}
        />
        {route && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
            <div>
              <div className="mb-1 text-[11px] font-medium tracking-wider text-text-label">{route.name}</div>
              <NumField label="Start at age" kind="age" value={route.start} onChange={(v) => editRoute((r) => (r.start = v))} />
              <NumField label="Years until exit" kind="num" value={route.years} onChange={(v) => editRoute((r) => (r.years = v))} />
              {route.salary != null && (
                <NumField label="Founder salary (gross)" kind="eur" value={route.salary} onChange={(v) => editRoute((r) => (r.salary = v))} />
              )}
              <NumField label="Own money put in" kind="eur" value={route.capital} onChange={(v) => editRoute((r) => (r.capital = v))} />
            </div>
            <DataTable
              head={["Scenario", "Chance", "Profit / year", "Payout at exit", "Net worth 40", "50", "Free at", "Dream at"]}
              right={[4, 5, 6, 7]}
              rows={[
                ...route.scenarios.map((s: Loose, i: number) => [
                  s.label,
                  <NumInput key="c" kind="num" className="w-[70px]" value={s.chance} onChange={(v) => editRoute((r) => (r.scenarios[i][1] = v))} />,
                  <NumInput key="p" kind="eur" className="w-[100px]" value={s.profit} onChange={(v) => editRoute((r) => (r.scenarios[i][2] = v))} />,
                  <NumInput key="x" kind="eur" className="w-[120px]" value={s.payout} onChange={(v) => editRoute((r) => (r.scenarios[i][3] = v))} />,
                  eurM(s.nw40),
                  eurM(s.nw50),
                  ageText(s.free_age),
                  ageText(s.dream_age),
                ]),
                [
                  <b key="b">Banking reference</b>,
                  <span key="t" className={Math.abs(route.chance_total - 1) > 0.01 ? "text-danger" : ""}>
                    {Math.round(route.chance_total * 100)} % total
                  </span>,
                  "",
                  "",
                  eurM(ref.nw40),
                  eurM(ref.nw50),
                  ageText(ref.free_age),
                  ageText(ref.dream_age),
                ],
              ]}
            />
          </div>
        )}
      </Card>
    </div>
  )
}
