import { Fragment, useState } from "react"
import type { LifePlanInputs, V2Inputs, V2Result } from "@/hooks/useLifeplan"
import { e } from "./fmt"
import type { SetPath } from "./plan-screen"
import { Head, Num, Sel } from "./ui"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Item = Record<string, any>

const RULES: [string, string][] = [
  ["free", "buy only once free"],
  ["affordable", "buy when affordable"],
]

/** Price of a built-in item lives where the rest of the model reads it (Excel draft or Dream life). */
function setPrice(key: string, v: number, setV1: SetPath, setV2: SetPath) {
  if (key === "house_munich" || key === "main_car" || key === "sports_car" || key === "fun_car")
    setV1(["one_off", key, "price"], v)
  else if (key === "steinway") setV2(["dream", "steinp"], v)
  else if (key === "house_cape") setV2(["dream", "sh"], v)
}

/** Purchases: price, age (auto rule or fixed), financing, running cost, value loss, and the cost in years. */
export function PurchasesTable({
  result,
  v1,
  v2,
  setV1,
  setV2,
}: {
  result: V2Result
  v1: LifePlanInputs
  v2: V2Inputs
  setV1: SetPath
  setV2: SetPath
}) {
  void v1
  const [open, setOpen] = useState<string | null>(null)
  const p = result.plan
  const items = p.purchase_items as Item[]
  const bought = new Map((result.timeline.purchases ?? []).map((x) => [x.key, x.age]))
  const costs = new Map((p.purchase_costs ?? []).map((c) => [c.key, c]))
  const edits: Record<string, Item> = v2.plan?.purchase_edits ?? {}
  const custom: Item[] = v2.plan?.custom_purchases ?? []
  const ages: Record<string, unknown> = v2.plan?.purchase_ages ?? {}

  const setEdit = (it: Item, field: string, value: unknown) => {
    if (it.custom) {
      setV2(["plan", "custom_purchases"], custom.map((c) => (c.key === it.key ? { ...c, [field]: value } : c)))
    } else {
      setV2(["plan", "purchase_edits"], { ...edits, [it.key]: { ...(edits[it.key] ?? {}), [field]: value } })
    }
  }
  const setAge = (key: string, v: "auto" | number) => setV2(["plan", "purchase_ages"], { ...ages, [key]: v })
  const addItem = () => {
    const key = `custom_${Date.now().toString(36)}`
    setV2(["plan", "custom_purchases"], [
      ...custom,
      { key, label: "New item", price: 50000, financing: "cash", own_pct: 30, rate: 3.5, repay: 2, running: 0, depr: 0, on: true },
    ])
    setOpen(key)
  }
  const removeItem = (key: string) => {
    setV2(["plan", "custom_purchases"], custom.filter((c) => c.key !== key))
    const { [key]: _drop, ...rest } = ages
    void _drop
    setV2(["plan", "purchase_ages"], rest)
  }

  return (
    <div className="lp3-card">
      <Head
        title="Purchases"
        right={
          <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            Rule:{" "}
            <Sel value={p.auto_rule === "affordable" ? "affordable" : "free"} onChange={(v) => setV2(["plan", "auto_rule"], v)} options={RULES} bold ariaLabel="Auto rule" />
            <span>(house: house test)</span>
            <button type="button" className="lp3-btn" onClick={addItem}>
              + Add item
            </button>
          </span>
        }
      />
      <div className="lp3-scroll" style={{ marginTop: 10 }}>
        <table className="lp3-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Price</th>
              <th>Age</th>
              <th>Paid with</th>
              <th>Running / yr</th>
              <th>Costs you (free)</th>
              <th>Costs you (dream)</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => {
              const age = bought.get(it.key)
              const mode = it.mode === "auto" || it.mode == null ? "auto" : "fixed"
              const c = costs.get(it.key)
              const big = (c?.cost_free.years ?? 0) > 2
              const off = it.on === false
              return (
                <Fragment key={it.key}>
                  <tr style={{ opacity: off ? 0.5 : 1 }}>
                    <td>
                      <b>{it.label}</b>
                    </td>
                    <td>{e(it.price)}</td>
                    <td>{off ? "off" : `${age ?? (mode === "fixed" && Number(it.mode) > 75 ? "never" : "not by 75")} · ${mode}`}</td>
                    <td>
                      {it.loan > 0
                        ? `${Math.round(it.own_pct ?? (1 - it.loan / it.price) * 100)} % own, mortgage ${((it.rate ?? 0.035) * 100).toFixed(1)} %`
                        : "cash"}
                    </td>
                    <td>{it.running ? e(it.running) : "–"}</td>
                    <td style={big ? { color: "#B42318", fontWeight: 600 } : undefined}>{off ? "–" : (c?.cost_free.text ?? "–")}</td>
                    <td>{off ? "–" : (c?.cost_dream.text ?? "–")}</td>
                    <td>
                      {c?.move && big && (
                        <button type="button" className="lp3-btn" style={{ padding: "3px 8px", marginRight: 6 }} onClick={() => setAge(it.key, c.move!.age)}>
                          move to {c.move.age} → {c.move.cost_free.text === "0" ? "0" : c.move.cost_free.text.replace(" years", " y").replace(" year", " y")}
                        </button>
                      )}
                      <a
                        href="#"
                        onClick={(ev) => {
                          ev.preventDefault()
                          setOpen(open === it.key ? null : it.key)
                        }}
                      >
                        {open === it.key ? "close" : "edit"}
                      </a>
                    </td>
                  </tr>
                  {open === it.key && (
                    <tr>
                      <td colSpan={8} style={{ whiteSpace: "normal", background: "#F4F4F1" }}>
                        <EditRow
                          it={it}
                          ageMode={ages[it.key] ?? "auto"}
                          onAge={(v) => setAge(it.key, v)}
                          onPrice={(v) => (it.custom ? setEdit(it, "price", v) : setPrice(it.key, v, setV1, setV2))}
                          onEdit={(f, v) => setEdit(it, f, v)}
                          onRemove={it.custom ? () => removeItem(it.key) : undefined}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="lp3-sub" style={{ marginTop: 8 }}>
        "Costs you" = how many years later "free" / the full dream comes because of the item (dropped from the plan to compare).
        Auto: the house is bought the first year the house test passes; everything else by the rule above.
      </div>
    </div>
  )
}

function EditRow({
  it,
  ageMode,
  onAge,
  onPrice,
  onEdit,
  onRemove,
}: {
  it: Item
  ageMode: unknown
  onAge: (v: "auto" | number) => void
  onPrice: (v: number) => void
  onEdit: (field: string, v: unknown) => void
  onRemove?: () => void
}) {
  const fixed = ageMode !== "auto" && ageMode != null
  const mort = (it.financing ?? (it.loan > 0 ? "mortgage" : "cash")) === "mortgage"
  const field = (label: string, el: React.ReactNode) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#5B6461" }}>
      {label}
      {el}
    </label>
  )
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "flex-end", padding: "6px 0" }}>
      {field(
        "On",
        <input type="checkbox" checked={it.on !== false} onChange={(ev) => onEdit("on", ev.target.checked)} style={{ width: 18, height: 18 }} />,
      )}
      {it.custom &&
        field(
          "Name",
          <input className="lp3-input" style={{ width: 160 }} defaultValue={it.label} onBlur={(ev) => ev.target.value.trim() && onEdit("label", ev.target.value.trim())} />,
        )}
      {field("Price €", <Num value={Math.round(it.price)} onChange={onPrice} step={1000} width={120} ariaLabel="Price" />)}
      {field(
        "Age",
        <span style={{ display: "inline-flex", gap: 6 }}>
          <Sel value={fixed ? "fixed" : "auto"} onChange={(v) => onAge(v === "auto" ? "auto" : Number(ageMode) || 40)} options={[["auto", "auto rule"], ["fixed", "fixed age"]]} ariaLabel="Age mode" />
          {fixed && <Num value={Number(ageMode)} onChange={(v) => onAge(Math.round(v))} min={26} max={75} width={64} ariaLabel="Fixed age" />}
        </span>,
      )}
      {field(
        "Paid with",
        <Sel value={mort ? "mortgage" : "cash"} onChange={(v) => onEdit("financing", v)} options={[["cash", "cash"], ["mortgage", "mortgage"]]} ariaLabel="Financing" />,
      )}
      {mort && field("Own money %", <Num value={Math.round(it.own_pct ?? (1 - it.loan / it.price) * 100)} onChange={(v) => onEdit("own_pct", v)} width={64} ariaLabel="Own money" />)}
      {mort && field("Rate %", <Num value={+((it.rate ?? 0.035) * 100).toFixed(2)} onChange={(v) => onEdit("rate", v)} step={0.1} width={64} ariaLabel="Interest rate" />)}
      {mort && field("Repay %", <Num value={+((it.repay ?? 0.02) * 100).toFixed(2)} onChange={(v) => onEdit("repay", v)} step={0.5} width={64} ariaLabel="Repayment" />)}
      {field("Running € / yr", <Num value={Math.round(it.running ?? 0)} onChange={(v) => onEdit("running", v)} step={500} width={96} ariaLabel="Running cost" />)}
      {field("Value loss % / yr", <Num value={+((it.depr ?? 0) * 100).toFixed(1)} onChange={(v) => onEdit("depr", v)} step={1} width={64} ariaLabel="Value loss" />)}
      {onRemove && (
        <button type="button" className="lp3-btn" onClick={onRemove}>
          Remove item
        </button>
      )}
    </div>
  )
}
