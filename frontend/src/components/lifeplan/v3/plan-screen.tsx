import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  solvePlan,
  useSaveNext3,
  type GoalKey,
  type LifePlanInputs,
  type SolveResult,
  type TimelineRow,
  type V2Inputs,
  type V2Result,
} from "@/hooks/useLifeplan"
import { YearTable } from "../v2/overview-section"
import { ageOr, e, eMo, em, pctTxt, range } from "./fmt"
import { LifeLanes, PlanChart, type ActualPoint } from "./plan-chart"
import { PurchasesTable } from "./purchases-table"
import { Card, Head, Sel } from "./ui"

export type SetPath = (path: (string | number)[], value: unknown) => void

export interface CompareVersion {
  name: string
  result: V2Result
}

const GOAL_OPTS: [GoalKey, string][] = [
  ["free", "Free"],
  ["home", "Home"],
  ["dream", "Full dream"],
]
const AGE_OPTS: [number, string][] = Array.from({ length: 46 }, (_, i) => [30 + i, String(30 + i)])

/** Plan screen: one scroll, same order as mockups_v3/Plan.html. */
export function PlanScreen({
  result,
  v1,
  v2,
  setV2,
  setV1,
  actual,
  compare,
  next3State,
  freeTrend,
  onOpenInputs,
}: {
  result: V2Result
  v1: LifePlanInputs
  v2: V2Inputs
  setV2: SetPath
  setV1: SetPath
  actual: ActualPoint[]
  compare: CompareVersion | null
  next3State: Record<string, unknown>
  freeTrend?: ReactNode
  onOpenInputs: (card: string) => void
}) {
  const p = result.plan
  const k = p.kpis
  const purchasesInChart = (result.timeline.purchases ?? []).map((x) => ({ key: x.key, label: x.label, age: x.age }))
  const cp = compare?.result.plan

  return (
    <>
      {/* KPI row, Full dream total as the lead card */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        <Card style={{ background: "#1F4E4A", color: "#fff", borderColor: "#1F4E4A" }}>
          <div className="lp3-lbl" style={{ color: "#CFE3DF" }}>
            Full dream
          </div>
          <div style={{ fontSize: 30, fontWeight: 700, marginTop: 4 }}>{e(k.dream_total)}</div>
          <div style={{ fontSize: 12, color: "#CFE3DF", marginTop: 2 }}>
            reached: {k.dream_age == null ? `not by 75 · gap ${em(k.dream_gap)}` : `age ${k.dream_age}`}
          </div>
        </Card>
        <Kpi label="Free" value={ageOr(k.free_age)} note="at the life you have then" danger={k.free_age == null} />
        <Kpi
          label="Home (Grünwald)"
          value={ageOr(k.home_age, "never")}
          note={`${em(k.home_price)}${k.home_own_pct != null ? `, ${k.home_own_pct} % own money` : ""}`}
        />
        <Kpi label="€1m" value={ageOr(k.m1_age)} note="net worth" />
        <Kpi label="Net worth 40 / 50" value={`${em(k.nw40)} / ${em(k.nw50).replace("€", "")}`} note="today's money" />
      </div>

      {/* verdict + on track this year */}
      <Card style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", justifyContent: "space-between" }}>
        <p
          style={{ margin: 0, fontSize: 17, lineHeight: 1.5, flex: "1 1 520px" }}
          dangerouslySetInnerHTML={{ __html: p.verdict }}
        />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {(p.on_track?.chips ?? []).map((c) => (
            <span key={c.key} className={`lp3-chip ${c.tone}`} title="this year, from your ledger vs the saved base">
              ● {c.text}
            </span>
          ))}
          {!p.on_track?.chips?.length && <span className="lp3-sub">On-track check needs ledger data.</span>}
        </div>
      </Card>

      {/* key issues + goal ladder */}
      <div className="lp3-flex">
        <Card style={{ flex: "999 1 640px" }}>
          <Head title="Key issues with the current plan" right={<span className="lp3-sub">updates with every change</span>} />
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
            {(p.issues?.issues ?? []).map((i, n) => (
              <div
                key={i.key}
                style={{
                  display: "flex",
                  gap: 12,
                  padding: 12,
                  borderRadius: 10,
                  background: i.severity === "red" ? "#FCEEEC" : "#FDF4E6",
                }}
              >
                <span style={{ color: i.severity === "red" ? "#B42318" : "#B45309", fontWeight: 700 }}>{n + 1}</span>
                <div style={{ fontSize: 14, lineHeight: 1.45 }}>
                  <b>{i.title}</b> {i.why}{" "}
                  {i.fix && <span style={{ color: "#1F4E4A", fontWeight: 600 }}>{i.fix}</span>}
                </div>
              </div>
            ))}
            {p.issues?.summary && (
              <div className="lp3-soft" style={{ fontSize: 14 }}>
                {p.issues.summary}
              </div>
            )}
            {(p.issues?.total ?? 0) > (p.issues?.issues.length ?? 0) && (
              <div className="lp3-sub">
                {p.issues!.total - p.issues!.issues.length} smaller issue(s) not shown (max 5).
              </div>
            )}
          </div>
        </Card>
        <Card style={{ flex: "1 1 380px" }}>
          <h2 className="lp3-h2">Goal ladder</h2>
          <div style={{ fontSize: 13, color: "#5B6461", marginTop: 4 }}>
            Full dream {e(p.totals.total)} = purchases {em(p.totals.one_off)} + portfolio for running costs{" "}
            {e(p.totals.portfolio)} + reserve {e(p.totals.reserve)}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 16 }}>
            {p.ladder.map((lv, i) => {
              const other = cp?.ladder.find((x) => x.key === lv.key)
              return (
                <div key={lv.key}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14 }}>
                    <b>
                      {i + 1} · {lv.label}
                    </b>
                    <span style={{ color: lv.age == null ? "#B42318" : undefined, textAlign: "right" }}>
                      {em(lv.need)}
                      {lv.cash ? " cash" : ""} · {lv.age == null ? "not by 75" : `age ${lv.age}`}
                      {other && (
                        <span style={{ color: "#5B6461" }}> · {compare!.name}: {ageOr(other.age)}</span>
                      )}
                    </span>
                  </div>
                  <div className="lp3-bar" style={{ marginTop: 6 }}>
                    <div style={{ width: `${Math.max(0.5, lv.progress * 100)}%` }} />
                  </div>
                  <div style={{ fontSize: 12, color: "#5B6461", marginTop: 4 }}>
                    {lv.note} · {Math.round(lv.progress * 100)} % there
                    {lv.key === "dream" && lv.age == null && lv.gap ? ` · gap at 75 ${em(lv.gap)}` : ""}
                  </div>
                </div>
              )
            })}
          </div>
        </Card>
      </div>

      {/* chart + lanes */}
      <Card>
        <Head
          title="Net worth and liquid money, age 26–75"
          right={<span className="lp3-sub">drag a purchase marker to move it · click a lane to edit it</span>}
        />
        <div className="lp3-scroll" style={{ marginTop: 12 }}>
          <div style={{ minWidth: 900 }}>
            <PlanChart
              rows={result.timeline.rows}
              start={result.start.net_worth}
              dreamLine={p.totals.liquid_needed}
              freeAge={k.free_age}
              endAge={p.end_age}
              purchases={purchasesInChart}
              actual={actual}
              compare={compare?.result.timeline.rows as TimelineRow[] | undefined}
              compareName={compare?.name}
              onMovePurchase={(key, age) => setV2(["plan", "purchase_ages", key], age)}
            />
            <LifeLanes lanes={result.overview.lanes} onOpen={onOpenInputs} />
          </div>
        </div>
      </Card>

      {/* what does it take + what moves the plan */}
      <div className="lp3-flex">
        <WhatDoesItTake v1={v1} v2={v2} result={result} />
        <Tornado result={result} />
      </div>

      {/* purchases */}
      <div id="purchases" style={{ scrollMarginTop: 12 }}>
        <PurchasesTable result={result} v1={v1} v2={v2} setV1={setV1} setV2={setV2} />
      </div>

      {/* next 3 years */}
      <Next3 result={result} state={next3State} />

      {freeTrend}

      {/* your targets */}
      <YourTargets result={result} v2={v2} setV2={setV2} />

      {/* year by year */}
      <YearByYear rows={result.timeline.rows} />
    </>
  )
}

function Kpi({ label, value, note, danger }: { label: string; value: string; note: string; danger?: boolean }) {
  return (
    <Card>
      <div className="lp3-lbl">{label}</div>
      <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4, color: danger ? "#B42318" : undefined }}>{value}</div>
      <div style={{ fontSize: 12, color: "#5B6461" }}>{note}</div>
    </Card>
  )
}

// --------------------------------------------------------------------------- what does it take
function WhatDoesItTake({ v1, v2, result }: { v1: LifePlanInputs; v2: V2Inputs; result: V2Result }) {
  const [goal, setGoal] = useState<GoalKey>("dream")
  const [age, setAge] = useState<number>(60)
  const [res, setRes] = useState<SolveResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const seq = useRef(0)
  // re-solve when the goal, age or the plan changes
  const planKey = useMemo(() => JSON.stringify([result.plan.kpis, result.plan.end_age]), [result])
  useEffect(() => {
    const id = ++seq.current
    setBusy(true)
    const t = setTimeout(() => {
      solvePlan(v1, v2, goal, age)
        .then((r) => id === seq.current && (setRes(r), setErr(null)))
        .catch((x) => id === seq.current && setErr(String(x)))
        .finally(() => id === seq.current && setBusy(false))
    }, 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goal, age, planKey])
  return (
    <Card style={{ flex: "1 1 520px" }}>
      <h2 className="lp3-h2">What does it take?</h2>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12, fontSize: 14, alignItems: "center" }}>
        <span>Reach</span>
        <Sel value={goal} onChange={setGoal} options={GOAL_OPTS} bold ariaLabel="Goal" />
        <span>by age</span>
        <Sel value={age} onChange={setAge} options={AGE_OPTS} bold ariaLabel="Target age" />
        {busy && <span className="lp3-sub">solving…</span>}
      </div>
      {res && (
        <div className="lp3-sub" style={{ marginTop: 8 }}>
          Plan now: {res.goal_label.toLowerCase()} {res.plan_age == null ? "not by 75" : `at ${res.plan_age}`}
          {res.reached ? " (already on target; answers show the room you have)" : ""}. One change at a time, the rest
          fixed:
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10, fontSize: 14, lineHeight: 1.45 }}>
        {err && <div style={{ color: "#B42318" }}>{err}</div>}
        {res?.answers.map((a, i) => (
          <div key={a.key} className="lp3-soft">
            {boldNumbers(i < res.answers.length - 1 ? a.text.replace(/\.$/, "") : a.text)}
            {i < res.answers.length - 1 && (
              <>
                , <i>or</i>
              </>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}

/** Bold the money / age in an answer sentence. */
function boldNumbers(text: string): ReactNode {
  const parts = text.split(/(€[\d,.]+[mk]?(?: a month| gross a year)?|until at least \d+)/g)
  return parts.map((t, i) => (i % 2 ? <b key={i}>{t}</b> : <span key={i}>{t}</span>))
}

// --------------------------------------------------------------------------- tornado
function Tornado({ result }: { result: V2Result }) {
  const rows = result.plan.tornado ?? []
  const span = 6
  const w = (bar: number) => `${(Math.min(span, Math.abs(bar)) / span) * 100}%`
  return (
    <Card style={{ flex: "1 1 520px" }}>
      <h2 className="lp3-h2">What moves the plan</h2>
      <div style={{ fontSize: 12, color: "#5B6461", marginTop: 4 }}>
        years earlier (green) or later (red) for "{result.plan.level_label ?? "Free"}"
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(120px, 170px) 1fr", rowGap: 10, marginTop: 14, fontSize: 13, alignItems: "center" }}>
        {rows.map((r) => {
          const eff = [r.a, r.b]
          const left = eff.filter((x) => x.bar < 0)
          const right = eff.filter((x) => x.bar > 0)
          const tip = eff.map((x) => `${x.label}: ${x.text}`).join(" · ")
          return (
            <Fragment2 key={r.key}>
              <span title={tip}>{r.label}</span>
              <div style={{ display: "flex", alignItems: "center" }} title={tip}>
                <div style={{ flex: 1, display: "flex", justifyContent: "flex-end" }}>
                  {left.map((x, i) => (
                    <div key={i} style={{ width: w(x.bar), height: 14, background: "#2F7D5B", borderRadius: "3px 0 0 3px" }} />
                  ))}
                </div>
                <div style={{ width: 2, height: 22, background: "#1A1F1E" }} />
                <div style={{ flex: 1 }}>
                  {right.map((x, i) => (
                    <div
                      key={i}
                      style={{
                        width: w(x.bar),
                        height: 14,
                        background: x.never ? "repeating-linear-gradient(45deg,#B42318 0 4px,#D9786F 4px 8px)" : "#B42318",
                        borderRadius: "0 3px 3px 0",
                      }}
                    />
                  ))}
                </div>
              </div>
            </Fragment2>
          )
        })}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#5B6461", margin: "6px 0 0 min(170px, 35%)" }}>
        <span>−6 y</span>
        <span>0</span>
        <span>+6 y</span>
      </div>
      <div style={{ marginTop: 10, fontSize: 12, color: "#3B4341", lineHeight: 1.6 }}>
        {rows.map((r) => (
          <div key={r.key}>
            {r.label}: {r.a.label} <b>{r.a.text}</b> · {r.b.label} <b>{r.b.text}</b>
          </div>
        ))}
      </div>
    </Card>
  )
}

function Fragment2({ children }: { children: ReactNode }) {
  return <>{children}</>
}

// --------------------------------------------------------------------------- next 3 years
function Next3({ result, state }: { result: V2Result; state: Record<string, unknown> }) {
  const save = useSaveNext3()
  const n3 = result.plan.next3
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState<number | null>(null)
  if (!n3) return null
  const custom = (state.custom as { id: string; year: number; text: string }[] | undefined) ?? []
  const put = (s: Record<string, unknown>) => save.mutate(s)
  return (
    <Card>
      <Head title="Next 3 years" right={<span className="lp3-sub">ticks from your ledger where possible · click a goal to edit</span>} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14, marginTop: 14, fontSize: 14, lineHeight: 1.5 }}>
        {n3.years.map((y) => (
          <div key={y.year} style={{ background: "#F4F4F1", borderRadius: 10, padding: "14px 16px" }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>
              {y.year} · age {y.age}
            </div>
            {y.goals.map((g) => (
              <div key={g.id} style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
                <input
                  type="checkbox"
                  checked={g.done}
                  style={{ marginTop: 4 }}
                  aria-label={`done: ${g.text.replace(/<[^>]+>/g, "")}`}
                  onChange={(ev) => put({ [g.id]: { done: ev.target.checked } })}
                  title={g.auto_done != null ? "ticked from your ledger (click to override)" : "tick when done"}
                />
                {editing === g.id ? (
                  <input
                    className="lp3-input"
                    autoFocus
                    defaultValue={g.text.replace(/<[^>]+>/g, "")}
                    onBlur={(ev) => {
                      setEditing(null)
                      if (ev.target.value.trim()) put({ [g.id]: { text: ev.target.value.trim() } })
                    }}
                    onKeyDown={(ev) => ev.key === "Enter" && (ev.target as HTMLInputElement).blur()}
                  />
                ) : (
                  <span
                    style={{ flex: 1, cursor: "text", textDecoration: g.done ? "line-through" : undefined, color: g.done ? "#5B6461" : undefined }}
                    onClick={() => setEditing(g.id)}
                    dangerouslySetInnerHTML={{ __html: g.text }}
                  />
                )}
                <button
                  type="button"
                  aria-label="hide goal"
                  title="hide"
                  onClick={() => put({ [g.id]: { hidden: true } })}
                  style={{ border: 0, background: "none", color: "#5B6461", cursor: "pointer" }}
                >
                  ×
                </button>
              </div>
            ))}
            {adding === y.year ? (
              <input
                className="lp3-input"
                autoFocus
                placeholder="new goal"
                onBlur={(ev) => {
                  setAdding(null)
                  const t = ev.target.value.trim()
                  if (t) put({ custom: [...custom, { id: `c-${y.year}-${Date.now()}`, year: y.year, text: t }] })
                }}
                onKeyDown={(ev) => ev.key === "Enter" && (ev.target as HTMLInputElement).blur()}
              />
            ) : (
              <button type="button" className="lp3-sub" style={{ border: 0, background: "none", cursor: "pointer", padding: 0, marginTop: 6 }} onClick={() => setAdding(y.year)}>
                + add goal
              </button>
            )}
          </div>
        ))}
      </div>
      {n3.later.length > 0 && (
        <details style={{ marginTop: 14 }}>
          <summary className="lp3-sub" style={{ cursor: "pointer" }}>
            Later checkpoints ({n3.later.length})
          </summary>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10, marginTop: 10, fontSize: 13 }}>
            {n3.later.map((d) => (
              <div key={d.id} className="lp3-soft">
                <b>{d.when}</b> · {d.check}
                <div style={{ color: "#1E6B48" }}>Yes: {d.if_yes}</div>
                <div style={{ color: "#8F1D13" }}>No: {d.if_no}</div>
              </div>
            ))}
          </div>
        </details>
      )}
    </Card>
  )
}

// --------------------------------------------------------------------------- your targets
function YourTargets({ result, v2, setV2 }: { result: V2Result; v2: V2Inputs; setV2: SetPath }) {
  const t = result.plan.targets
  if (!t) return null
  const goal = (v2.targets?.goal ?? "free") as GoalKey
  const age = Number(v2.targets?.age ?? 40)
  const status = t.reached
    ? `the plan reaches it (at ${t.plan_age}) → targets = the plan's own path`
    : t.fix
      ? `plan doesn't reach it (${t.plan_age == null ? "not by 75" : `at ${t.plan_age}`}) → fix used: `
      : `plan doesn't reach it (${t.plan_age == null ? "not by 75" : `at ${t.plan_age}`}) and no single realistic change does → the plan's own path is shown`
  const ty = t.this_year
  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <h2 className="lp3-h2">Your targets</h2>
        <span style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          Goal: <Sel value={goal} onChange={(g) => setV2(["targets", "goal"], g)} options={GOAL_OPTS} bold ariaLabel="Target goal" />
          by <Sel value={age} onChange={(a) => setV2(["targets", "age"], a)} options={AGE_OPTS} bold ariaLabel="Target age" />
          <span>
            · {status}
            {t.fix && <b>{t.fix.text}</b>}
          </span>
        </span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginTop: 14 }}>
        <Tile label={`This year (${ty.year}): earn at least`} value={`${e(ty.gross)} gross`} />
        <Tile label="Save at least" value={`${eMo(ty.save_month)} / mo`} />
        <Tile label="Spend at most" value={`${eMo(ty.spend_month)} / mo`} />
        <Tile label="Net worth by December" value={e(ty.net_worth_dec)} />
      </div>
      <div className="lp3-sub" style={{ marginTop: 8 }}>
        These numbers go to the rest of the dashboard only when you press "Save as base".
      </div>
      <div className="lp3-scroll" style={{ marginTop: 16 }}>
        <table className="lp3-table">
          <thead>
            <tr>
              <th>Period</th>
              <th>Gross income (you + partner)</th>
              <th>Net income</th>
              <th>Max spending / mo</th>
              <th>Saving / mo</th>
              <th>Saving / yr</th>
              <th>Savings rate</th>
              <th>Net worth at end</th>
              <th>Purchases</th>
            </tr>
          </thead>
          <tbody>
            {t.periods.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                {r.working ? (
                  <>
                    <td>{range(r.gross.min, r.gross.max)}</td>
                    <td>{range(r.net.min, r.net.max)}</td>
                    <td>{range(r.spend_month.min, r.spend_month.max, eMo)}</td>
                    <td>{range(r.save_month.min, r.save_month.max, eMo)}</td>
                    <td>{range(r.save_year.min, r.save_year.max)}</td>
                    <td>{r.rate ? (pctTxt(r.rate.min) === pctTxt(r.rate.max) ? pctTxt(r.rate.min) : `${pctTxt(r.rate.min).replace(" %", "")}–${pctTxt(r.rate.max)}`) : "–"}</td>
                    <td>{r.to >= (t.free_age ?? 99) && r.from <= (t.free_age ?? -1) ? `free ✓ · ${em(r.net_worth_end)}` : em(r.net_worth_end)}</td>
                  </>
                ) : (
                  <>
                    <td colSpan={6} style={{ color: "#5B6461" }}>
                      optional work · portfolio pays the life (spending {range(r.spend_month.min, r.spend_month.max, eMo)} / mo)
                    </td>
                    <td>{em(r.net_worth_end)}</td>
                  </>
                )}
                <td>{r.purchases.join(", ") || "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ background: "#1F4E4A", color: "#fff", borderRadius: 10, padding: "14px 16px" }}>
      <div className="lp3-lbl" style={{ color: "#CFE3DF" }}>
        {label}
      </div>
      <div style={{ fontSize: 26, fontWeight: 700 }}>{value}</div>
    </div>
  )
}

// --------------------------------------------------------------------------- year by year
function YearByYear({ rows }: { rows: TimelineRow[] }) {
  const [open, setOpen] = useState(false)
  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 className="lp3-h2">Year by year</h2>
          <div style={{ fontSize: 13, color: "#5B6461", marginTop: 4 }}>
            {rows.length} rows: income, partner, spending, purchases, liquid, net worth · click a year for its breakdown
          </div>
        </div>
        <button type="button" className="lp3-btn" onClick={() => setOpen(!open)}>
          {open ? "Hide table ▴" : "Show table ▾"}
        </button>
      </div>
      {open && (
        <div className="lp3-scroll">
          <YearTable rows={rows} />
        </div>
      )}
    </Card>
  )
}

