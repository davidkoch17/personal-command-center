import type { V2Result } from "@/hooks/useLifeplan"
import { NumField } from "../controls"
import { eurM } from "../format"
import { Card, DataTable, Delta, DetailsLink, ageText, type V2SectionProps } from "./common"

const years = (n: number) => `${n < 0 ? "−" : ""}${Math.abs(n)} y`

/** Section 7: levers / trade-offs. Every row changes one thing from the current plan. */
export function LeversSection({ v2, setV2, pages, result }: V2SectionProps & { result: V2Result }) {
  const L = result.levers
  const set = (k: string) => (v: number) => setV2(["levers", k], v)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-secondary">
          Each row runs the whole timeline with one change. Green = earlier / more. This is the strategy view: which moves are worth the most.
        </p>
        <DetailsLink pages={pages} page="M6" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Card title="Variation sizes">
          <NumField label="Spend EUR X a month less" kind="eur" value={v2.levers.spend_less} onChange={set("spend_less")} />
          <NumField label="Creep X points lower" kind="pts" value={v2.levers.creep_down} onChange={set("creep_down")} />
          <NumField label="Creep X points higher" kind="pts" value={v2.levers.creep_up} onChange={set("creep_up")} />
        </Card>
        <Card title="What each lever does">
          {L ? (
            <DataTable
              head={["If you...", "Free (today's spending)", "Change", "Net worth 40", "Net worth 50", "Change at 50", "Dream", "Change"]}
              right={[1, 2, 3, 4, 5, 6, 7]}
              rows={[
                [
                  <b key="c">Current plan</b>,
                  <b key="f">{ageText(L.current.free_age)}</b>,
                  "",
                  eurM(L.current.nw40),
                  eurM(L.current.nw50),
                  "",
                  ageText(L.current.dream_age),
                  "",
                ],
                ...L.rows.map((r) => [
                  r.label,
                  ageText(r.free_age),
                  <Delta key="df" v={r.d_free} kind="age" fmt={years} />,
                  eurM(r.nw40),
                  eurM(r.nw50),
                  <Delta key="dn" v={r.d_nw50} kind="money" fmt={eurM} />,
                  ageText(r.dream_age),
                  <Delta key="dd" v={r.d_dream} kind="age" fmt={years} />,
                ]),
              ]}
            />
          ) : (
            <p className="text-xs text-text-label">Computing…</p>
          )}
          <p className="mt-2 text-[11px] text-text-label">
            Dubai is an upper bound: same progression, decades there, German tax residence given up. Leaving Germany has tax side effects that
            need an adviser.
          </p>
        </Card>
      </div>
    </div>
  )
}
