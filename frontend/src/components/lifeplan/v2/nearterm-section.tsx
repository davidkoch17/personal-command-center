import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { AXIS_PROPS, CHART_COLORS, CHART_SERIES, GRID_PROPS } from "@/components/charts/theme"
import { CockpitTooltip } from "@/components/charts/cockpit-tooltip"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { V2Catalog, V2Result } from "@/hooks/useLifeplan"
import { NumField } from "../controls"
import { axisM, eurE } from "../format"
import { Card, DataTable, DetailsLink, SelectField, Tile, Toggle, type V2SectionProps } from "./common"

const MONTH_OPTS: [string, string][] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map(
  (m, i) => [String(i + 1), m],
)
const MODES: [string, string][] = [
  ["cash", "Buy used, cash"],
  ["loan", "Buy used, loan"],
  ["lease", "Lease new"],
  ["abo", "Subscription"],
]
const PART_LABELS: Record<string, string> = {
  energy: "Fuel / charging",
  ins: "Insurance",
  tax: "Vehicle tax",
  serv: "Service, tyres, repairs",
  park: "Parking (lost rent on your spot)",
  value: "Value loss",
  capital: "Lost return on the money in the car",
  interest: "Extra interest vs. investing",
  lease: "Lease rate",
  subscription: "Subscription rate",
  fees: "One-off fees, spread",
}

/** Section 2: Next 3 years (M3 cash plan + M2 car). */
export function NeartermSection({ v2, setV2, pages, result, catalog }: V2SectionProps & { result: V2Result; catalog: V2Catalog }) {
  const m = v2.money
  const car = v2.car
  const plan = result.nearterm.plan
  const rows = plan.rows
  const first = rows[11]
  const last = rows[rows.length - 1]
  const setM = (k: string) => (v: number | boolean) => setV2(["money", k], v)
  const setC = (k: string) => (v: unknown) => setV2(["car", k], v)
  const detail = result.nearterm.car.detail
  const cmp = result.nearterm.car_compare

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-secondary">
          Month by month from Jan 2027: the surplus first fills the cash buffer, everything above goes into the core ETF, the bonus is saved
          in July. With the car on, cash is held back for it until the purchase month.
        </p>
        <DetailsLink pages={pages} page="M3" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Buffer full by" value={plan.buffer_full ?? "not reached"} tone={plan.buffer_full ? "success" : "danger"} note={`${eurE(m.buffer)} cash`} />
        <Tile label="Net worth Dec 2027" value={eurE(first?.net_worth)} note="cash + ETF" />
        <Tile label={`Net worth Dec ${last?.year ?? ""}`} value={eurE(last?.net_worth)} />
        <Tile label="ETF sold to pay for things" value={plan.etf_sold > 0 ? eurE(plan.etf_sold) : "none"} tone={plan.etf_sold > 0 ? "danger" : "success"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Start and saving">
          <NumField label="Monthly saving from pay" kind="eur" value={m.save} onChange={setM("save")} />
          <NumField label="Pay rise, extra net / month" kind="eur" value={m.raise} onChange={setM("raise")} />
          <NumField label="Pay rise from month (2027)" kind="num" value={m.raise_from} onChange={setM("raise_from")} />
          <NumField label="Saving target / month" kind="eur" value={m.target} onChange={setM("target")} />
          <NumField label="Years to show" kind="num" value={m.years} onChange={setM("years")} />
        </Card>
        <Card title="Buffer, ETF, bonus">
          <NumField label="Cash buffer target" kind="eur" value={m.buffer} onChange={setM("buffer")} />
          <NumField label="ETF return / year" hint="before inflation" kind="pts" value={m.ret} onChange={setM("ret")} />
          <NumField label="Bonus 2027, net, July" kind="eur" value={m.bonus} onChange={setM("bonus")} />
          <NumField label="Bonus growth / year" kind="pts" value={m.bonus_growth} onChange={setM("bonus_growth")} />
        </Card>
        <Card title="Events in 2027">
          <Toggle label="Car" checked={!!car.on} onChange={setC("on")} hint="not decided" />
          <NumField label="Car price" kind="eur" value={car.price} onChange={setC("price")} />
          <SelectField label="Car bought in" value={String(car.month)} onChange={(v) => setC("month")(Number(v))} options={MONTH_OPTS} />
          <NumField label="Car running cost / month" kind="eur" value={car.run} onChange={setC("run")} />
          <NumField label="Trip" kind="eur" value={m.trip} onChange={setM("trip")} />
          <SelectField label="Trip month" value={String(m.trip_month)} onChange={(v) => setM("trip_month")(Number(v))} options={MONTH_OPTS} />
          <NumField label="Barcelona (Oct)" kind="eur" value={m.bcn} onChange={setM("bcn")} />
          <Toggle label="Old rent deposit (EUR 1.400) comes back" checked={!!m.deposit} onChange={setM("deposit")} />
          <SelectField label="Deposit back in" value={String(m.deposit_month)} onChange={(v) => setM("deposit_month")(Number(v))} options={MONTH_OPTS} />
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={`Yearly check against ${eurE(m.target)} a month`}>
          <DataTable
            head={["Year", "Saved (in minus out)", "Per month", "vs. target", "Into the ETF", "Net worth Dec"]}
            right={[1, 2, 3, 4, 5]}
            rows={plan.years.map((y) => [
              y.year,
              eurE(y.saved),
              eurE(y.per_month),
              <span key="d" className={y.vs_target < 0 ? "text-danger" : "text-success"}>
                {y.vs_target > 0 ? "+" : ""}
                {eurE(y.vs_target)}
              </span>,
              eurE(y.to_etf),
              <b key="n">{eurE(y.net_worth_end)}</b>,
            ])}
          />
          <div className="mt-3 text-[11px] font-medium tracking-wider text-text-label">With or without the car</div>
          <DataTable
            className="mt-1"
            head={["", "Without car", `With car (${eurE(car.price)})`]}
            right={[1, 2]}
            rows={[
              ["Net worth Dec 2027", eurE(cmp.without.nw_first), eurE(cmp.with.nw_first)],
              [`Net worth Dec ${last?.year}`, eurE(cmp.without.nw_end), eurE(cmp.with.nw_end)],
              ["Car still worth about", "", eurE(cmp.car_value_end)],
              ["ETF sold", cmp.without.etf_sold ? eurE(cmp.without.etf_sold) : "none", cmp.with.etf_sold ? eurE(cmp.with.etf_sold) : "none"],
            ]}
          />
        </Card>
        <Card title="How it grows">
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={rows} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid {...GRID_PROPS} />
              <XAxis dataKey="label" {...AXIS_PROPS} interval={5} />
              <YAxis tickFormatter={axisM} width={56} {...AXIS_PROPS} />
              <Tooltip content={<CockpitTooltip valueFormatter={eurE} />} />
              <Legend wrapperStyle={{ fontSize: 11, color: CHART_COLORS.axis }} />
              <Line dataKey="net_worth" name="Net worth" stroke={CHART_COLORS.accent} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="etf" name="ETF" stroke={CHART_SERIES[2]} strokeWidth={1.5} dot={false} isAnimationActive={false} />
              <Line dataKey="cash" name="Cash buffer" stroke={CHART_SERIES[4]} strokeWidth={1.5} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </Card>
      </div>

      <Card title="Car now (M2): every class, every way to pay" right={<DetailsLink pages={pages} page="M2" />}>
        <p className="mb-2 text-[11px] text-text-label">
          Real monthly cost incl. value loss, parking and lost return; green up to 10 % of net pay, red above 15 %. Click a row to select it.
          Shortlist cars are marked.
        </p>
        <div className="overflow-auto rounded border border-border">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border text-text-label">
                <th className="px-2 py-1.5 text-left font-medium">Car</th>
                {MODES.map(([k, l]) => (
                  <th key={k} className="px-2 py-1.5 text-right font-medium">
                    {l}
                  </th>
                ))}
                <th className="px-2 py-1.5 text-right font-medium">Earliest cash date</th>
              </tr>
            </thead>
            <tbody>
              {result.nearterm.car.matrix.map((c) => (
                <tr
                  key={c.id}
                  onClick={() => setC("car_id")(c.id)}
                  className={cn("cursor-pointer border-b border-border/50 hover:bg-bg-hover", c.id === car.car_id && "bg-accent/10")}
                >
                  <td className="px-2 py-1 text-text-secondary">
                    {c.name}
                    {c.shortlist && <span className="ml-1.5 rounded-sm bg-accent/15 px-1 text-[10px] text-accent">shortlist</span>}
                    <div className="text-[10px] text-text-label">used about {eurE(c.price)}</div>
                  </td>
                  {MODES.map(([k]) => {
                    const x = c.cells[k]
                    if (!x) return <td key={k} className="px-2 py-1 text-right text-text-label">n/a</td>
                    const p = x.pct_net ?? 0
                    return (
                      <td key={k} className="px-2 py-1 text-right font-mono tabular-nums">
                        {eurE(x.econ)}
                        <div className={cn("text-[10px]", p > 0.15 ? "text-danger" : p <= 0.1 ? "text-success" : "text-text-label")}>
                          {Math.round(p * 100)} % of net pay
                        </div>
                      </td>
                    )
                  })}
                  <td className="px-2 py-1 text-right font-mono">{c.earliest_cash ?? "not in 5 years"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <SelectField
              label="Car"
              value={car.car_id}
              onChange={setC("car_id")}
              options={catalog.cars.map((c) => [c.id, c.name] as [string, string])}
            />
            <SelectField label="How to pay" value={car.mode} onChange={setC("mode")} options={MODES} />
            <NumField label="Kilometres per year" kind="num" value={car.km} onChange={setC("km")} />
            <NumField label="Parking (lost rent) / month" kind="eur" value={car.park} onChange={setC("park")} />
            <NumField label="Net pay / month (from Jan)" kind="eur" value={car.net} onChange={setC("net")} />
            <NumField label="Car loan interest" kind="pts" value={car.loan_rate} onChange={setC("loan_rate")} />
            <Toggle label="Count the bonus in the monthly saving" checked={!!car.bonus_in_saving} onChange={setC("bonus_in_saving")} />
            <Toggle label="Allow using the portfolio for the car" checked={!!car.use_depot} onChange={setC("use_depot")} />
          </div>
          <div>
            {detail ? (
              <>
                <div className="space-y-1">
                  {Object.entries(detail.parts as Record<string, number>)
                    .filter(([, v]) => v > 0)
                    .map(([k, v]) => (
                      <div key={k} className="flex justify-between text-xs">
                        <span className="text-text-secondary">{PART_LABELS[k] ?? k}</span>
                        <span className="font-mono">{eurE(v)}</span>
                      </div>
                    ))}
                </div>
                <div className="mt-2 space-y-0.5 border-t border-border pt-2 text-xs">
                  <Row label="Real monthly cost" value={<b>{eurE(detail.econ)}</b>} />
                  <Row label="Money leaving your account / month" value={eurE(detail.cash_out)} />
                  <Row label="Up front" value={eurE(detail.upfront)} />
                  <Row label="Share of net pay" value={`${((detail.pct_net ?? 0) * 100).toFixed(1)} %`} />
                  <Row label="Monthly saving left" value={eurE(detail.saving_left)} tone={detail.saving_left < 0 ? "danger" : undefined} />
                  <Row label="Saving vs. EUR 2.000 target" value={eurE(detail.vs_target)} tone={detail.vs_target < 0 ? "danger" : "success"} />
                  <Row label="Earliest date to pay cash" value={detail.earliest_cash ?? "not within 5 years"} />
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-2"
                  onClick={() => {
                    setC("price")(result.nearterm.car.selected.price)
                    setC("run")(Math.round(detail.cash_out))
                  }}
                >
                  Use this car in the cash plan
                </Button>
              </>
            ) : (
              <p className="text-xs text-text-label">Not offered for this car in this mode.</p>
            )}
          </div>
        </div>
      </Card>

      <details className="panel">
        <summary className="cursor-pointer text-[11px] font-medium tracking-wider text-text-label">Month by month</summary>
        <DataTable
          className="mt-2"
          head={["Month", "In", "Out", "To ETF", "Cash", "ETF", "Net worth", "Note"]}
          right={[1, 2, 3, 4, 5, 6]}
          rows={rows.map((r) => [
            r.label,
            eurE(r.inflow),
            r.out ? eurE(r.out) : "–",
            r.to_etf ? eurE(r.to_etf) : "–",
            eurE(r.cash),
            eurE(r.etf),
            eurE(r.net_worth),
            r.note,
          ])}
        />
      </details>
    </div>
  )
}

function Row({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "danger" | "success" }) {
  return (
    <div className="flex justify-between">
      <span className="text-text-secondary">{label}</span>
      <span className={cn("font-mono", tone === "danger" && "text-danger", tone === "success" && "text-success")}>{value}</span>
    </div>
  )
}
