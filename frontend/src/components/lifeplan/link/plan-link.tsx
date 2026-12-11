import { useState } from "react"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Panel } from "@/components/ui/panel"
import { Skeleton } from "@/components/ui/skeleton"
import { AXIS_PROPS, CATEGORY_AXIS_PROPS, CHART_COLORS, formatEuroTick, GRID_PROPS } from "@/components/charts/theme"
import { CockpitTooltip } from "@/components/charts/cockpit-tooltip"
import { cn } from "@/lib/utils"
import {
  planImpact,
  useCheckHistory,
  useLinkCashflow,
  useLinkNetworth,
  useLinkPortfolio,
  useLinkToday,
  useSetPlanOverride,
  type CheckRecord,
  type ImpactResult,
  type SourcedValue,
} from "@/hooks/useLifeplanLink"

/** Lebensplan v3 part B (mockups_v3/Integration.html): the saved plan on the other pages. */

const PLAN_URL = "/workspace/lebensplan"

function eur(v: number | null | undefined, dp = 0): string {
  if (v == null || !Number.isFinite(v)) return "–"
  const sign = v < 0 ? "−" : ""
  return `${sign}€${Math.abs(v).toLocaleString("en-GB", { maximumFractionDigits: dp, minimumFractionDigits: dp })}`
}

function eurK(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "–"
  const a = Math.abs(v)
  const sign = v < 0 ? "−" : ""
  if (a >= 1e6) return `${sign}€${(a / 1e6).toFixed(1)}m`
  if (a >= 1e4) return `${sign}€${Math.round(a / 1e3)}k`
  return eur(v)
}

function dm(iso?: string | null): string {
  if (!iso) return ""
  const [, m, d] = iso.slice(0, 10).split("-")
  return `${d}.${m}.`
}

const TONE: Record<string, string> = {
  green: "bg-success/12 text-success",
  amber: "bg-warning/15 text-warning",
  red: "bg-danger/12 text-danger",
}

function Chip({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", TONE[tone] ?? TONE.green)}>● {children}</span>
}

function PlanLink({ label = "open plan ›" }: { label?: string }) {
  return (
    <a href={PLAN_URL} target="_blank" rel="noreferrer" className="hover:text-text">
      {label}
    </a>
  )
}

// ---------------------------------------------------------------- Today
/** Today page: small "Life plan" card (free age + change, next goal, 3 chips). */
export function LifePlanCard() {
  const q = useLinkToday()
  const d = q.data
  return (
    <Panel title="life plan" statusDotColor="accent" meta={<PlanLink label="open ›" />}>
      {q.isLoading ? (
        <Skeleton className="h-20" />
      ) : !d ? (
        <p className="text-sm text-text-secondary">No plan published yet: open the plan and press "Save as base".</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-text-label">Free at</div>
              <div className="font-mono text-3xl font-semibold tabular-nums">{d.free_age ?? "not by 75"}</div>
              <div className={cn("text-xs", d.free_change == null ? "text-text-label" : d.free_change <= 0 ? "text-success" : "text-danger")}>
                {d.free_change == null
                  ? "first month of the check"
                  : d.free_change === 0
                    ? "same as last month"
                    : `${d.free_change > 0 ? "+" : "−"}${Math.abs(d.free_change)} vs last month`}
              </div>
            </div>
            {d.next_goal && (
              <div className="min-w-[160px] flex-1">
                <div className="text-[11px] uppercase tracking-wider text-text-label">Next goal</div>
                <div className="text-sm font-medium">{d.next_goal.text}</div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-border">
                  <div className="h-full rounded-full bg-success" style={{ width: `${Math.min(100, d.next_goal.pct * 100)}%` }} />
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {d.chips.map((c) => (
              <Chip key={c.key} tone={c.tone}>
                {c.text}
              </Chip>
            ))}
          </div>
        </div>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------- Cashflow
function SourcedTile({ label, info, kind, perMonth }: { label: string; info: SourcedValue; kind: "saving" | "reserve"; perMonth?: boolean }) {
  const setOverride = useSetPlanOverride()
  const [draft, setDraft] = useState<string>("")
  const manual = info.override
  return (
    <div className="rounded border border-border p-3">
      <div className="text-[11px] uppercase tracking-wider text-text-label">{label}</div>
      <div className="font-mono text-xl font-semibold tabular-nums">
        {eur(info.value)}
        {perMonth && <span className="text-sm font-normal text-text-secondary"> / mo</span>}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
        <span>
          {manual ? "manual" : "from plan"}
          {manual && info.plan != null && ` · plan ${eur(info.plan)}`}
          {!manual && info.manual != null && info.manual !== info.value && ` · was ${eur(info.manual)}`}
        </span>
        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            checked={manual}
            disabled={setOverride.isPending || info.plan == null}
            onChange={(e) =>
              setOverride.mutate({ kind, override: e.target.checked, value: e.target.checked ? (info.manual ?? info.value) : undefined })
            }
          />
          override
        </label>
      </div>
      {manual && (
        <div className="mt-2 flex gap-2">
          <input
            className="w-28 rounded border border-border bg-bg px-2 py-1 font-mono text-sm"
            inputMode="decimal"
            placeholder={String(Math.round(info.value ?? 0))}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && Number(draft) > 0) {
                setOverride.mutate({ kind, override: true, value: Number(draft) })
                setDraft("")
              }
            }}
            aria-label={`Manual ${label}`}
          />
          <button
            type="button"
            className="rounded border border-border px-2 py-1 text-xs hover:border-accent disabled:opacity-40"
            disabled={!(Number(draft) > 0) || setOverride.isPending}
            onClick={() => {
              setOverride.mutate({ kind, override: true, value: Number(draft) })
              setDraft("")
            }}
          >
            set
          </button>
        </div>
      )}
    </div>
  )
}

/** Cash flow page: plan budget bar for this month + saving goal and reserve from the plan. */
export function PlanBudgetPanel({ month }: { month?: string }) {
  const q = useLinkCashflow(month)
  const d = q.data
  const b = d?.budget
  return (
    <Panel
      title={b ? `${b.label.split(" ")[0].toLowerCase()}: plan budget` : "plan budget"}
      statusDotColor={b?.over ? "danger" : "success"}
      meta={<PlanLink label={d?.published ? `plan of ${dm(d.published)} ›` : "open plan ›"} />}
    >
      {q.isLoading ? (
        <Skeleton className="h-24" />
      ) : !d ? (
        <p className="text-sm text-text-secondary">Could not load the plan link.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            {b ? (
              <>
                <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="text-text-secondary">Spent</span>
                  <span className={cn("font-mono text-xl font-semibold tabular-nums", b.over && "text-danger")}>{eur(b.spent)}</span>
                  <span className="text-text-secondary">of {eur(b.budget)}</span>
                  <span className="text-xs text-text-label">· {b.days_left} days left</span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-border">
                  <div
                    className={cn("h-full rounded-full", b.over ? "bg-danger" : b.pct > 0.85 ? "bg-warning" : "bg-success")}
                    style={{ width: `${Math.min(100, b.pct * 100)}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-text-secondary">
                  {b.over
                    ? `${eur(-b.left)} over the plan budget.`
                    : `${eur(b.left)} left this month.`}{" "}
                  {b.bonus_month
                    ? `Bonus month: saving target ${eur(b.saving_target)} + bonus net ${eur(b.bonus)}.`
                    : d.bonus_months.length > 0
                      ? `Bonus month marked: ${d.bonus_months.map((m) => new Date(`${m}-01`).toLocaleString("en-GB", { month: "long" })).join(", ")}.`
                      : !b.in_plan
                        ? "The plan starts in January; this uses its first budget."
                        : ""}
                </p>
              </>
            ) : (
              <p className="text-sm text-text-secondary">No plan budget for this month.</p>
            )}
          </div>
          <SourcedTile label="Saving goal" info={d.saving_goal} kind="saving" perMonth />
          <SourcedTile label="Cash buffer target" info={d.reserve_target} kind="reserve" />
        </div>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------- Net worth
/** Net worth page: actual vs the plan path, "€X ahead / behind". */
export function NetworthPlanPanel() {
  const q = useLinkNetworth()
  const d = q.data
  const st = d?.status
  const today = new Date().toISOString().slice(0, 7)
  // show the actual months plus the next 12 planned months
  const data = (d?.series ?? []).filter((p) => p.actual != null || p.month <= addMonths(today, 12))
  return (
    <Panel
      title="actual vs plan"
      statusDotColor={st?.tone === "red" ? "danger" : st?.tone === "amber" ? "warning" : "success"}
      meta={st ? st.text : <PlanLink />}
    >
      {q.isLoading ? (
        <Skeleton className="h-56" />
      ) : data.length < 2 ? (
        <p className="text-sm text-text-secondary">No plan published yet.</p>
      ) : (
        <>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <CartesianGrid {...GRID_PROPS} />
              <XAxis dataKey="label" {...CATEGORY_AXIS_PROPS} interval="preserveStartEnd" />
              <YAxis {...AXIS_PROPS} width={56} tickFormatter={formatEuroTick} domain={["auto", "auto"]} />
              <Tooltip content={<CockpitTooltip />} />
              <Line type="monotone" dataKey="plan" name="plan" stroke={CHART_COLORS.accent} strokeDasharray="5 4" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="actual" name="actual" stroke={CHART_COLORS.invest} strokeWidth={2} dot={false} connectNulls={false} />
            </LineChart>
          </ResponsiveContainer>
          <p className="mt-2 text-xs text-text-label">Dashed = plan path from the saved base · solid = your ledger</p>
        </>
      )}
    </Panel>
  )
}

function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number)
  const t = y * 12 + (m - 1) + n
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`
}

// ---------------------------------------------------------------- Portfolio
/** Portfolio page: planned ETF contribution per month vs actual, progress to "Free". */
export function PortfolioPlanPanel() {
  const q = useLinkPortfolio()
  const d = q.data
  return (
    <Panel title="ETF contributions vs plan" statusDotColor="invest" meta={d ? `${d.year} · from the saved plan` : undefined}>
      {q.isLoading ? (
        <Skeleton className="h-20" />
      ) : !d || d.months.length === 0 ? (
        <p className="text-sm text-text-secondary">No plan published yet.</p>
      ) : (
        <div className="space-y-3">
          <div className="-mx-1 overflow-x-auto px-1">
            <div className="flex gap-2">
              {d.months.map((m) => (
                <div
                  key={m.month}
                  className={cn(
                    "min-w-[86px] rounded border px-2 py-1.5 text-xs",
                    m.status === "green" && "border-success/50",
                    m.status === "amber" && "border-warning/60",
                    m.status === "red" && "border-danger/50",
                    !m.status && "border-border",
                  )}
                >
                  <div className="font-medium">{m.label}</div>
                  <div className="font-mono tabular-nums text-text-secondary">
                    {m.note && m.plan <= 0 ? (
                      m.note
                    ) : m.actual != null ? (
                      <>
                        {eur(m.actual)} / {eur(m.plan)} {m.status === "green" && "✓"}
                      </>
                    ) : (
                      <>plan {eur(m.plan)}</>
                    )}
                  </div>
                  {m.bonus_month && <div className="text-[11px] text-warning">{m.note}</div>}
                </div>
              ))}
            </div>
          </div>
          {d.free && (
            <div className="text-sm">
              Portfolio vs "Free" line: <b className="font-mono">{(d.free.pct * 100).toFixed(1)} %</b> of the way ({eurK(d.free.liquid)} of{" "}
              {eurK(d.free.need)}) · free at {d.free.free_age ?? "not by 75"} on plan
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-border">
                <div className="h-full rounded-full bg-success" style={{ width: `${Math.max(0.5, Math.min(100, d.free.pct * 100))}%` }} />
              </div>
            </div>
          )}
          <p className="text-xs text-text-label">Actual = net new money into the Trade Republic depot (– where it can't be measured yet).</p>
        </div>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------- Plan screen
/** Plan screen: free age over time from the monthly check (lp3 styles). */
export function FreeAgeTrend() {
  const q = useCheckHistory()
  const hist: CheckRecord[] = q.data?.history ?? []
  return (
    <div className="lp3-card">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
        <h2 className="lp3-h2">Free age over time</h2>
        <span className="lp3-sub">saved on the 1st of each month: free age, dream age, net worth vs plan</span>
      </div>
      {hist.length === 0 ? (
        <p className="lp3-sub" style={{ marginTop: 8 }}>
          The first monthly check runs on the 1st; the trend appears from the second month.
        </p>
      ) : (
        <>
          <div style={{ width: "100%", height: 170, marginTop: 8 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={hist} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="#EEEFEA" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#5B6461" }} />
                <YAxis allowDecimals={false} reversed domain={["dataMin - 2", "dataMax + 2"]} tick={{ fontSize: 11, fill: "#5B6461" }} width={30} />
                <Tooltip />
                <Line type="stepAfter" dataKey="free_age" name="Free at" stroke="#1F4E4A" strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="lp3-scroll">
            <table className="lp3-table" style={{ marginTop: 6 }}>
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Free at</th>
                  <th>Full dream</th>
                  <th>Net worth vs plan</th>
                  <th>Over budget</th>
                </tr>
              </thead>
              <tbody>
                {hist
                  .slice()
                  .reverse()
                  .slice(0, 6)
                  .map((h) => (
                    <tr key={h.month}>
                      <td>{h.month}</td>
                      <td>{h.free_age ?? "not by 75"}</td>
                      <td>{h.dream_age ?? "not by 75"}</td>
                      <td style={{ color: (h.net_worth_diff ?? 0) < 0 ? "#B42318" : "#1E6B48" }}>
                        {h.net_worth_diff == null ? "–" : `${h.net_worth_diff >= 0 ? "+" : "−"}${eurK(Math.abs(h.net_worth_diff))}`}
                      </td>
                      <td>{h.over_budget_months ? `${h.over_budget_months} month(s)` : "–"}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Decision journal
/** Decision journal: run one decision through the saved plan and show the change in years. */
export function PlanImpactPanel() {
  const [kind, setKind] = useState<"purchase" | "income" | "spending">("purchase")
  const [label, setLabel] = useState("")
  const [amount, setAmount] = useState("")
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [res, setRes] = useState<ImpactResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    const a = Number(amount)
    if (!(a > 0)) return
    setBusy(true)
    setErr(null)
    try {
      setRes(await planImpact({ kind, amount: a, month, label: label.trim() || "Decision" }))
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const yrs = (x: ImpactResult["free"]) =>
    x.before == null && x.after == null ? "not by 75 either way" : x.years == null ? x.text : x.years === 0 ? "+0 years" : `${x.years > 0 ? "+" : "−"}${Math.abs(x.years)} year${Math.abs(x.years) === 1 ? "" : "s"}`
  return (
    <Panel title="plan impact" statusDotColor="accent" meta={<PlanLink label="saved plan ›" />}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] uppercase tracking-wider text-text-label">Decision</span>
            <select className="rounded border border-border bg-bg px-2 py-1.5" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="purchase">One-off purchase</option>
              <option value="spending">Spend more per month</option>
              <option value="income">Earn more per month (net)</option>
            </select>
          </label>
          <label className="flex min-w-[160px] flex-1 flex-col gap-1">
            <span className="text-[11px] uppercase tracking-wider text-text-label">What</span>
            <input className="rounded border border-border bg-bg px-2 py-1.5" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Buy BMW 118i" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] uppercase tracking-wider text-text-label">{kind === "purchase" ? "Price €" : "€ per month"}</span>
            <input
              className="w-28 rounded border border-border bg-bg px-2 py-1.5 font-mono"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && run()}
              placeholder={kind === "purchase" ? "25000" : "500"}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] uppercase tracking-wider text-text-label">{kind === "purchase" ? "When" : "From"}</span>
            <input type="month" className="rounded border border-border bg-bg px-2 py-1.5" value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
          <button
            type="button"
            className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
            disabled={busy || !(Number(amount) > 0)}
            onClick={run}
          >
            {busy ? "running…" : "plan impact"}
          </button>
        </div>
        {err && <p className="text-xs text-danger">{err}</p>}
        {res && (
          <div className="rounded border border-border bg-bg-panel p-3 text-sm">
            <div className="text-text-secondary">
              "{res.label}, {eur(res.amount)}
              {res.kind === "purchase" ? "" : " a month"}, {month}"
            </div>
            <div className="mt-1 font-medium">
              Free: {yrs(res.free)} · Full dream: {yrs(res.dream)} · Home: {yrs(res.home)}
            </div>
            <div className="mt-1 text-xs text-text-secondary">
              {res.target_note ? `${res.target_note} · ` : ""}
              liquid money end of {res.liquid_year.year}: {res.liquid_year.diff == null ? "–" : eurK(res.liquid_year.diff)} vs plan. Other purchases stay where the plan has them.
            </div>
          </div>
        )}
      </div>
    </Panel>
  )
}

