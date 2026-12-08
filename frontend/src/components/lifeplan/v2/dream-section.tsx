import { Button } from "@/components/ui/button"
import type { LifePlanInputs, V2Catalog, V2Result } from "@/hooks/useLifeplan"
import { NumField, SliderField } from "../controls"
import { eurE, eurM } from "../format"
import { Card, DataTable, DetailsLink, SelectField, Tile, Toggle, type V2SectionProps } from "./common"

type SetV1 = (path: (string | number)[], value: unknown) => void

const LINES: [string, string][] = [
  ["household_help", "Household help, cleaning, garden"],
  ["groceries", "Groceries and household"],
  ["dining", "Eating out"],
  ["travel", "Travel"],
  ["leisure", "Sport, clubs, hobbies"],
  ["insurance", "Health insurance family, disability cover"],
  ["misc", "Clothes, phone, subscriptions, gifts"],
]

/** Section 3: Dream life (M1). Excel-backed values edit the Excel inputs, the rest v2. */
export function DreamSection({
  v2,
  setV2,
  pages,
  result,
  catalog,
  inputs,
  set,
}: V2SectionProps & { result: V2Result; catalog: V2Catalog; inputs: LifePlanInputs; set: SetV1 }) {
  const d = v2.dream
  const r = result.dream.result
  const setD = (k: string) => (v: unknown) => setV2(["dream", k], v)
  const owns = d.loc !== "none" && d.loc !== "rent"

  const applyPreset = (key: string) => {
    const p = catalog.presets[key]
    if (!p) return
    for (const [dotted, value] of Object.entries(p.v1)) set(dotted.split("."), value)
    for (const [k, value] of Object.entries(p.v2)) setV2(["dream", k], value)
    setV2(["dream", "preset"], key)
  }

  const parts: [string, number][] = [
    ["Main home incl. purchase costs", r.house_all],
    ["Second home incl. purchase costs", r.second_home_all],
    ["Cars", r.cars_all],
    ["Steinway", r.steinway],
    ["Portfolio that pays the running costs", r.portfolio_needed],
    ["Cash reserve", r.reserve],
  ]
  const maxPart = Math.max(...parts.map((p) => p[1]))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-secondary">
          Target = one-off purchases + (running costs + car value loss) x 12 / (withdrawal rate x (1 - tax)) + reserve. House price, car prices,
          monthly lines and money assumptions are Excel inputs; the rest is stored in lifeplan_v2.json.
        </p>
        <DetailsLink pages={pages} page="M1" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-text-label">Presets</span>
        {Object.entries(catalog.presets).map(([k, p]) => (
          <Button key={k} size="sm" variant={d.preset === k ? "secondary" : "ghost"} onClick={() => applyPreset(k)}>
            {p.label}
          </Button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Target wealth" value={eurM(r.target)} />
        <Tile label="One-off purchases" value={eurM(r.one_off)} note="homes, cars, piano incl. costs" />
        <Tile label="Running costs / month" value={eurE(r.running)} note="incl. buffer, without car value loss" />
        <Tile label="Portfolio that pays for it" value={eurM(r.portfolio_needed)} note={`${Math.round((100 * r.portfolio_needed) / r.target)} % of the target`} />
        <Tile label="EUR 1.000 a month costs" value={eurE(r.per_1k_month)} note="of extra target wealth" />
        <Tile label="Gross pay to live it while working" value={eurE(r.gross_to_live)} note="per year, net = 55 %" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
        <Card title="Homes">
          <SliderField
            label="Main home price (Grünwald)"
            value={inputs.one_off.house_munich.price}
            onChange={(v) => set(["one_off", "house_munich", "price"], v)}
            min={1_000_000}
            max={6_000_000}
            step={250_000}
            display={eurE(inputs.one_off.house_munich.price)}
          />
          <SelectField
            label="Second home"
            value={d.loc}
            onChange={(v) => {
              setD("loc")(v)
              const price = catalog.second_homes[v]?.price
              if (price) setD("sh")(price)
            }}
            options={Object.entries(catalog.second_homes).map(([k, x]) => [k, x.name] as [string, string])}
          />
          {owns && (
            <SliderField label="Second home price" value={d.sh} onChange={setD("sh")} min={500_000} max={4_000_000} step={100_000} display={eurE(d.sh)} />
          )}
          {d.loc === "rent" && <NumField label="Holiday rentals / year" kind="eur" value={d.rentyr} onChange={setD("rentyr")} />}
          <Toggle label="Steinway grand piano" checked={!!d.stein} onChange={setD("stein")} />
          <NumField label="Steinway price" kind="eur" value={d.steinp} onChange={setD("steinp")} />
        </Card>
        <Card title="Cars">
          {(
            [
              ["car1", "main_car", "Main car (X5 / Range Rover)"],
              ["car2", "sports_car", "Sports car (911 / Ferrari)"],
              ["car3", "fun_car", "Fun car / oldtimer"],
            ] as const
          ).map(([k, path, label]) => (
            <div key={k} className="border-b border-border/50 pb-1 last:border-b-0">
              <Toggle label={label} checked={!!d[k]} onChange={setD(k)} />
              <NumField label="Price" kind="eur" value={inputs.one_off[path].price} onChange={(v) => set(["one_off", path, "price"], v)} />
            </div>
          ))}
        </Card>
        <Card title="Family and daily life (per month)">
          <SelectField label="Children" value={String(d.kids)} onChange={(v) => setD("kids")(Number(v))} options={[["0", "0"], ["1", "1"], ["2", "2"], ["3", "3"]]} />
          <SelectField
            label="School"
            value={d.school}
            onChange={setD("school")}
            options={[
              ["intl", "International school"],
              ["public", "Public school (Gymnasium)"],
            ]}
          />
          {LINES.map(([k, label]) => (
            <NumField key={k} label={label} kind="eur" value={inputs.running[k]} onChange={(v) => set(["running", k], v)} />
          ))}
        </Card>
        <Card title="Money assumptions">
          <NumField label="Buffer on running costs" kind="pct" value={inputs.running.buffer} onChange={(v) => set(["running", "buffer"], v)} />
          <NumField
            label="Withdrawal rate"
            kind="pct"
            value={inputs.assumptions.withdrawal_rate}
            onChange={(v) => set(["assumptions", "withdrawal_rate"], v)}
          />
          <NumField
            label="Tax and costs on withdrawals"
            kind="pct"
            value={inputs.assumptions.withdrawal_tax}
            onChange={(v) => set(["assumptions", "withdrawal_tax"], v)}
          />
          <NumField label="Cash reserve (months)" kind="num" value={inputs.assumptions.reserve_months} onChange={(v) => set(["assumptions", "reserve_months"], v)} />
          <p className="mt-1 text-[11px] text-text-label">These also set "free" and the dream target in the timeline.</p>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="What the target is made of">
          <div className="space-y-1.5">
            {parts
              .filter((p) => p[1] > 0)
              .map(([label, v]) => (
                <div key={label} className="grid grid-cols-[200px_1fr_90px] items-center gap-2 text-xs">
                  <span className="text-text-secondary">{label}</span>
                  <div className="h-2 rounded-sm bg-border/50">
                    <div className="h-2 rounded-sm bg-accent" style={{ width: `${Math.max(1, (100 * v) / maxPart)}%` }} />
                  </div>
                  <span className="text-right font-mono">{eurM(v)}</span>
                </div>
              ))}
          </div>
          <div className="mt-3 text-[11px] font-medium tracking-wider text-text-label">Running costs per month</div>
          <DataTable
            className="mt-1"
            head={["Item", "Per month"]}
            right={[1]}
            rows={[
              ...(r.lines as { label: string; monthly: number }[]).filter((l) => l.monthly > 0).map((l) => [l.label, eurE(l.monthly)]),
              [`Buffer (${Math.round(inputs.running.buffer * 100)} %)`, eurE(r.buffer)],
              [<b key="t">Running costs</b>, <b key="v">{eurE(r.running)}</b>],
              ["Car value loss (counted like a running cost)", eurE(r.car_value_loss)],
            ]}
          />
        </Card>
        <div className="space-y-4">
          <Card title="What moves the number">
            <DataTable
              head={["If you change...", "Target changes by", "New target"]}
              right={[1, 2]}
              rows={result.dream.levers.map((l) => [
                l.label,
                <span key="d" className={l.delta < 0 ? "text-success" : l.delta > 0 ? "text-danger" : ""}>
                  {l.delta > 0 ? "+" : ""}
                  {eurM(l.delta)}
                </span>,
                eurM(l.target),
              ])}
            />
          </Card>
          <Card title="Presets side by side">
            <DataTable
              head={["Preset", "One-off", "Running / month", "Target"]}
              right={[1, 2, 3]}
              rows={[
                ...result.dream.presets.map((p) => [p.label, eurM(p.one_off), eurE(p.running), <b key="t">{eurM(p.target)}</b>]),
                ["Your current settings", eurM(r.one_off), eurE(r.running), <b key="t">{eurM(r.target)}</b>],
              ]}
            />
          </Card>
        </div>
      </div>
    </div>
  )
}
