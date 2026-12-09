import type { PurchasePlanItem } from "@/hooks/useLifeplan"
import { eurM } from "../format"
import { Card, Toggle, type SetV2 } from "./common"

/** Resulting purchase age as shown next to each item ("auto: 41", "fixed: 40", "never"). */
export function purchaseAgeText(it: PurchasePlanItem): string {
  const when = it.age == null ? "never" : String(it.age)
  return it.mode === "auto" ? `auto: ${when}` : it.age == null ? "never" : `fixed: ${when}`
}

/**
 * Dream purchases on the timeline: on/off and, per item, "auto" or a fixed age.
 * Auto rules: house = first age the house test passes; everything else only
 * once liquid money after paying is still at least the free portfolio.
 */
export function PurchasesCard({
  v2,
  setV2,
  items,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  v2: Record<string, any>
  setV2: SetV2
  items: PurchasePlanItem[]
}) {
  const on = !!v2.plan.purchases
  const ages: Record<string, unknown> = v2.plan.purchase_ages ?? {}
  const setAge = (key: string, value: unknown) =>
    setV2(["plan", "purchase_ages"], { ...ages, [key]: value })
  return (
    <Card title="Dream purchases on the timeline">
      <Toggle
        label="Buy the dream purchases"
        hint="houses, cars, Steinway, mortgage"
        checked={on}
        onChange={(v) => setV2(["plan", "purchases"], v)}
      />
      {on && (
        <div className="mt-1 space-y-1">
          {items.map((it) => {
            const mode = ages[it.key] ?? "auto"
            const auto = mode === "auto"
            return (
              <div
                key={it.key}
                className="grid grid-cols-[minmax(0,1fr)_auto_64px] items-center gap-2 text-xs"
              >
                <span className="truncate text-text-secondary" title={`${eurM(it.price)}, cash out ${eurM(it.equity)}`}>
                  {it.label} <span className="text-[10px] text-text-label">{eurM(it.price)}</span>
                </span>
                <span className="flex items-center gap-1">
                  <select
                    aria-label={`${it.label} mode`}
                    value={auto ? "auto" : "age"}
                    onChange={(e) =>
                      setAge(it.key, e.target.value === "auto" ? "auto" : (it.age ?? 45))
                    }
                    className="h-7 rounded-sm border border-border bg-bg px-1 text-xs"
                  >
                    <option value="auto">auto</option>
                    <option value="age">at age</option>
                  </select>
                  {!auto && (
                    <input
                      type="number"
                      aria-label={`${it.label} age`}
                      min={26}
                      max={75}
                      value={Number(mode)}
                      onChange={(e) => {
                        const n = Number(e.target.value)
                        if (Number.isFinite(n) && n > 0) setAge(it.key, Math.round(n))
                      }}
                      className="h-7 w-14 rounded-sm border border-border bg-bg px-1 text-right font-mono text-xs"
                    />
                  )}
                </span>
                <span
                  className={
                    "text-right font-mono tabular-nums " + (it.age == null ? "text-danger" : "text-text")
                  }
                >
                  {purchaseAgeText(it)}
                </span>
              </div>
            )
          })}
          <p className="pt-1 text-[10px] leading-snug text-text-label">
            Auto: the Grünwald house in the first year the house test passes (30 % own money, mortgage under
            40 % of income). Everything else, in this order, only once liquid money after paying is still at
            least the portfolio needed to be free at the spending then. Steinway not before the house.
            Dream reached = everything bought and liquid money at least the portfolio for the running costs
            + cash reserve.
          </p>
        </div>
      )}
    </Card>
  )
}
