import type { ReactNode } from "react"
import type { LifePlanInputs, Sensitivity, V2Catalog, V2Inputs, V2Result, YearsEffect } from "@/hooks/useLifeplan"
import { pageUrl } from "../v2/common"
import { ageOr, e, ee, em } from "./fmt"
import type { SetPath } from "./plan-screen"
import { Card, ConfTag, Num, Sel, Slide } from "./ui"

const MOVES: [string, string][] = [
  ["off", "off"],
  ["ib:uk", "London (banking)"],
  ["ib:ch", "Zurich (banking)"],
  ["ib:ae", "Dubai (banking)"],
  ["pe:de", "PE Germany"],
  ["pe:uk", "PE London"],
  ["corp:de", "Corporate M&A"],
]

const STOP: [string, string][] = [
  ["goal:free", "when Free, not before"],
  ["goal:home", "when Home, not before"],
  ["goal:dream", "when Full dream, not before"],
  ["fixed", "at a fixed age"],
]

/** Inputs screen (mockups_v3/Inputs.html). */
export function InputsScreen({
  result,
  base,
  v1,
  v2,
  setV1,
  setV2,
  pages,
  catalog,
  onOpenPurchases,
}: {
  result: V2Result
  base: V2Result
  v1: LifePlanInputs
  v2: V2Inputs
  setV1: SetPath
  setV2: SetPath
  pages: Record<string, string>
  catalog: V2Catalog
  onOpenPurchases: () => void
}) {
  const p = result.plan
  const k = p.kpis
  const bk = base.plan.kpis
  const plan = v2.plan
  const sens = p.sensitivity ?? []
  const conf = (v2.confidence ?? {}) as Record<string, string>
  const setConf = (key: string, val: string) => setV2(["confidence"], { ...conf, [key]: val })
  const tags = (card: string) =>
    sens
      .filter((s) => s.card === card)
      .map((s) => (
        <span key={s.key} style={{ display: "inline-flex", gap: 4, alignItems: "center", marginRight: 8 }}>
          {s.label}: <ConfTag value={s.confidence} onChange={(v) => setConf(s.key, v)} />
        </span>
      ))
  const line = (card: string) => <SensLine effects={p.card_lines?.[card] ?? []} level={p.level_label ?? "Free"} />
  const details = (page: string, label: string) => {
    const url = pageUrl(pages, page)
    return url ? (
      <a href={url} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>
        {label} ›
      </a>
    ) : (
      <span className="lp3-sub">{label}</span>
    )
  }
  const delta = (a: number | null, b: number | null) => {
    if (a == null || b == null) return a === b ? "(+0)" : "(changed)"
    const d = a - b
    return `(${d > 0 ? "+" : d < 0 ? "−" : "+"}${Math.abs(d)})`
  }
  const c = plan.career
  const move = (i: number) => {
    const m = c.moves?.[i]
    const val = m?.on ? `${m.track}:${m.loc}` : "off"
    return (
      <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
        <Sel
          value={val}
          options={MOVES}
          ariaLabel={`Move ${i + 1}`}
          onChange={(v) => {
            const moves = [...(c.moves ?? [])]
            const [track, loc] = v.split(":")
            moves[i] = v === "off" ? { ...moves[i], on: false } : { ...moves[i], on: true, track, loc, level: track === "ib" ? 3 : 0 }
            setV2(["plan", "career", "moves"], moves)
          }}
        />
        {m?.on && <Num value={m.age} onChange={(a) => setV2(["plan", "career", "moves", i, "age"], Math.round(a))} width={60} suffix="age" />}
      </span>
    )
  }
  const pp = plan.partner
  const stopVal = plan.stop?.rule === "fixed" ? "fixed" : `goal:${plan.stop?.goal ?? "free"}`
  const d = v2.dream
  const houseAge = plan.purchase_ages?.house_munich ?? "auto"
  const house = (p.purchase_items as { key: string; loan: number; price: number }[]).find((x) => x.key === "house_munich")

  return (
    <>
      {/* pinned live KPIs */}
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 2,
          background: "#1F4E4A",
          color: "#fff",
          borderRadius: 12,
          padding: "12px 18px",
          display: "flex",
          flexWrap: "wrap",
          gap: 22,
          alignItems: "center",
          fontSize: 14,
        }}
      >
        <span>
          Free <b style={{ fontSize: 18 }}>{ageOr(k.free_age)}</b> <span style={{ color: "#F6C38B" }}>{delta(k.free_age, bk.free_age)}</span>
        </span>
        <span>
          Home <b style={{ fontSize: 18 }}>{ageOr(k.home_age, "never")}</b> <span style={{ color: "#F6C38B" }}>{delta(k.home_age, bk.home_age)}</span>
        </span>
        <span>
          Full dream <b style={{ fontSize: 18 }}>{ageOr(k.dream_age)}</b>
        </span>
        <span>
          Net worth 50 <b style={{ fontSize: 18 }}>{em(k.nw50)}</b>
        </span>
        <span style={{ marginLeft: "auto", color: "#CFE3DF", fontSize: 12 }}>updates live while you drag · change vs base in brackets</span>
      </div>

      {/* how the plan works */}
      <Card>
        <div className="lp3-lbl">How the plan works</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 14, marginTop: 8 }}>
          <Flow href="#income" bg="#E6F2EC" fg="#1E6B48" title="① Income" sub="career + partner + business" />
          <span style={{ color: "#5B6461" }}>−</span>
          <Flow href="#spending" bg="#FCEEEC" fg="#8F1D13" title="② Spending" sub="today + lifestyle creep" />
          <span style={{ color: "#5B6461" }}>=</span>
          <Flow bg="#F4F4F1" title="Saving" sub="every year" />
          <span style={{ color: "#5B6461" }}>→</span>
          <Flow href="#market" bg="#E3ECF6" fg="#1C4A7A" title="⑥ Portfolio × return" sub={`${plan.ret} % after inflation`} />
          <span style={{ color: "#5B6461" }}>→</span>
          <Flow
            bg="#F4F4F1"
            title="Free"
            sub={`portfolio × ${((result.dream.params.wr ?? 3.5) * (1 - (result.dream.params.tax ?? 20) / 100)).toFixed(1)} % ≥ spending`}
          />
          <span style={{ color: "#5B6461" }}>→</span>
          <Flow href="#dream" bg="#FDF1E3" fg="#8A4B08" title="④ Purchases" sub="homes, cars, piano" />
          <span style={{ color: "#5B6461" }}>→</span>
          <Flow bg="#1F4E4A" fg="#fff" title="Full dream" sub={e(p.totals.total)} />
        </div>
      </Card>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(420px, 100%), 1fr))", gap: 18 }}>
        <InputCard id="income" title="① Income" link={details("M4", "details (M4)")}
          text="Your gross pay by age, taxed by country. Moves change the ladder and the location. Carry is paid out later and cut by the haircut."
          meta={<>Default from: Excel career table + M4 ladder · {tags("income")}</>} sens={line("income")}>
          <Row label="Career path">
            <Sel value={c.plan ?? "ladder"} onChange={(v) => setV2(["plan", "career", "plan"], v)} options={[["ladder", "Banking ladder (M6)"], ["excel", "Excel career table"]]} />
          </Row>
          <Row label="How far you get">
            <Sel value={c.ceiling ?? "md"} onChange={(v) => setV2(["plan", "career", "ceiling"], v)} options={[["md", "MD / Partner"], ["dir", "Director"], ["vp", "VP"]]} />
            {p.md_chance != null && <span className="lp3-sub">MD chance ~{Math.round(p.md_chance * 100)} %</span>}
          </Row>
          <Row label="Move 1">{move(0)}</Row>
          <Row label="Move 2">{move(1)}</Row>
          <Row label="Carry kept after haircut" value={`${c.carry_cut} %`}>
            <Slide value={c.carry_cut} onChange={(v) => setV2(["plan", "career", "carry_cut"], v)} min={0} max={100} step={5} ariaLabel="Carry kept" />
          </Row>
          {c.plan === "excel" && (
            <Row label="Bonus vs table" value={`${Math.round(v1.career.bonus_factor * 100)} %`}>
              <Slide value={v1.career.bonus_factor} onChange={(v) => setV1(["career", "bonus_factor"], v)} min={0.5} max={1.5} step={0.05} ariaLabel="Bonus factor" />
            </Row>
          )}
        </InputCard>

        <InputCard id="spending" title="② Spending and lifestyle" link={details("M3", "details (M0 / M3)")}
          text="What you spend today (from the ledger) plus a share of every raise that goes into lifestyle. This is the lever you control most."
          meta={<>Default from: ledger, last 4 months · {tags("spending")}</>} sens={line("spending")}>
          <Row label={`Spending today (${result.start.source === "live" ? "live" : "manual"})`} value={`${ee(result.start.spending_year / 12)}/mo`}>
            <label className="lp3-sub" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={!!v2.live} onChange={(ev) => setV2(["live"], ev.target.checked)} /> from the ledger
            </label>
          </Row>
          <Row label="Cut from now" value={`${ee(plan.cut)}/mo`}>
            <Slide value={plan.cut} onChange={(v) => setV2(["plan", "cut"], v)} min={-1000} max={2000} step={50} ariaLabel="Cut per month" />
          </Row>
          <Row label="Share of each raise into lifestyle" value={`${plan.creep} %`}>
            <Slide value={plan.creep} onChange={(v) => setV2(["plan", "creep"], v)} min={0} max={60} step={1} ariaLabel="Lifestyle creep" />
          </Row>
        </InputCard>

        <InputCard id="partner" title="③ Partner and family" link={details("M6", "details")}
          text="Her net pay joins the household from the shared-budget age; splitting from marriage. Parental leave means no pay (no Elterngeld above the income cap), then part time."
          meta={<>Default from: your choice 08.12. · {tags("partner")}</>} sens={line("partner")}>
          <Row label="Partner income">
            <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={!!pp.on} onChange={(ev) => setV2(["plan", "partner", "on"], ev.target.checked)} /> on
            </label>
          </Row>
          <Row label="Shared budget from / married from">
            <Num value={pp.together} onChange={(v) => setV2(["plan", "partner", "together"], Math.round(v))} width={56} />
            <Num value={pp.married} onChange={(v) => setV2(["plan", "partner", "married"], Math.round(v))} width={56} />
          </Row>
          <Row label="Her gross at start · raise / yr">
            <Num value={pp.gross} onChange={(v) => setV2(["plan", "partner", "gross"], v)} step={1000} width={92} suffix="€" />
            <Num value={pp.growth} onChange={(v) => setV2(["plan", "partner", "growth"], v)} step={0.5} width={56} suffix="%" />
          </Row>
          <Row label="Children at your age">
            {[0, 1].map((i) => (
              <Num key={i} value={pp.kids?.[i] ?? null} onChange={(v) => {
                const kids = [...(pp.kids ?? [null, null])]
                kids[i] = v > 0 ? Math.round(v) : null
                setV2(["plan", "partner", "kids"], kids)
              }} width={56} />
            ))}
          </Row>
          <Row label="After leave: part time until youngest is">
            <Num value={pp.pt_share} onChange={(v) => setV2(["plan", "partner", "pt_share"], v)} width={56} suffix="%" />
            <Num value={pp.pt_until} onChange={(v) => setV2(["plan", "partner", "pt_until"], Math.round(v))} width={56} suffix="y" />
          </Row>
          <Row label="Her living cost · per child">
            <Num value={pp.cost} onChange={(v) => setV2(["plan", "partner", "cost"], v)} step={100} width={80} suffix="€/mo" />
            <Num value={pp.kid_cost} onChange={(v) => setV2(["plan", "partner", "kid_cost"], v)} step={100} width={80} suffix="€/mo" />
          </Row>
        </InputCard>

        <InputCard id="dream" title="④ Dream life and purchases" link={details("M1", "details (M1 / M2)")}
          text="The target = one-off purchases + a portfolio big enough to pay the running costs forever + a reserve. Each purchase has a price, an age and how it's paid."
          meta={<>Default from: Excel + Dream life 08.12. · {tags("dream")}</>} sens={line("dream")}>
          <Row label="Preset">
            <Sel
              value={d.preset ?? "mine"}
              options={Object.entries(catalog.presets).map(([kk, pr]) => [kk, pr.label] as [string, string])}
              onChange={(key) => {
                const pr = catalog.presets[key]
                if (!pr) return
                for (const [dotted, value] of Object.entries(pr.v1)) setV1(dotted.split("."), value)
                for (const [kk, value] of Object.entries(pr.v2)) setV2(["dream", kk], value)
                setV2(["dream", "preset"], key)
              }}
            />
          </Row>
          <Row label="Running costs (family life)" value={`${em(result.dream.result.running)}/mo`}>
            <span className="lp3-sub">monthly lines in M1</span>
          </Row>
          <Row label="Grünwald house · age · paid with">
            <Num value={v1.one_off.house_munich.price} onChange={(v) => setV1(["one_off", "house_munich", "price"], v)} step={100000} width={110} suffix="€" />
            <Sel
              value={houseAge === "auto" ? "auto" : String(houseAge)}
              options={[["auto", `auto (${ageOr(k.home_age, "never")})`], ...Array.from({ length: 30 }, (_, i) => [String(28 + i), String(28 + i)] as [string, string])]}
              onChange={(v) => setV2(["plan", "purchase_ages"], { ...(plan.purchase_ages ?? {}), house_munich: v === "auto" ? "auto" : Number(v) })}
            />
            <span className="lp3-sub">{house && house.loan > 0 ? `${Math.round((1 - house.loan / house.price) * 100)} % own` : "cash"}</span>
          </Row>
          <Row label="Cape Town · Steinway · cars">
            <button type="button" className="lp3-btn" onClick={onOpenPurchases}>
              {(p.purchase_items ?? []).length} items, edit in table ›
            </button>
          </Row>
          <Row label="Auto rule">
            <Sel value={plan.auto_rule === "affordable" ? "affordable" : "free"} onChange={(v) => setV2(["plan", "auto_rule"], v)} options={[["free", "only once free"], ["affordable", "when affordable"]]} />
          </Row>
        </InputCard>

        <InputCard id="business" title="⑤ Business" link={details("M5", "details (M5)")}
          text="A side business adds profit after tax (~45 %); buying a company swaps salary for an owner salary and a sale later."
          meta={<>Default from: your choice · {tags("business")}</>} sens={line("business")}>
          <Row label="Side business from · profit / yr">
            <input type="checkbox" checked={!!plan.side.on} onChange={(ev) => setV2(["plan", "side", "on"], ev.target.checked)} aria-label="Side business on" />
            <Num value={plan.side.age} onChange={(v) => setV2(["plan", "side", "age"], Math.round(v))} width={56} />
            <Num value={plan.side.profit} onChange={(v) => setV2(["plan", "side", "profit"], v)} step={1000} width={92} suffix="€" />
          </Row>
          <Row label="Buy a company · age · exit">
            <input type="checkbox" checked={!!plan.buy.on} onChange={(ev) => setV2(["plan", "buy", "on"], ev.target.checked)} aria-label="Buy a company" />
            <Num value={plan.buy.age} onChange={(v) => setV2(["plan", "buy", "age"], Math.round(v))} width={56} />
            <Num value={plan.buy.payout} onChange={(v) => setV2(["plan", "buy", "payout"], v)} step={500000} width={110} suffix="€" />
          </Row>
        </InputCard>

        <InputCard id="market" title="⑥ Market and rules" link={<a href="#glossary" style={{ fontSize: 13 }}>glossary ›</a>}
          text="How fast the portfolio grows, how much you can safely take out, and when you stop working."
          meta={<>Default from: Excel + your choice · {tags("market")}</>} sens={line("market")}>
          <Row label="Return after inflation" value={`${Number(plan.ret).toFixed(1)} %`}>
            <Slide value={plan.ret} onChange={(v) => setV2(["plan", "ret"], v)} min={1} max={8} step={0.25} ariaLabel="Return" />
          </Row>
          <Row label="Withdrawal rate · tax on it">
            <Num value={+(v1.assumptions.withdrawal_rate * 100).toFixed(2)} onChange={(v) => setV1(["assumptions", "withdrawal_rate"], v / 100)} step={0.25} width={64} suffix="%" />
            <Num value={+(v1.assumptions.withdrawal_tax * 100).toFixed(1)} onChange={(v) => setV1(["assumptions", "withdrawal_tax"], v / 100)} step={1} width={64} suffix="%" />
          </Row>
          <Row label="Stop working">
            <Sel
              value={stopVal}
              options={STOP}
              onChange={(v) =>
                setV2(["plan", "stop"], v === "fixed" ? { ...plan.stop, rule: "fixed" } : { ...plan.stop, rule: "goal", goal: v.split(":")[1] })
              }
            />
            {plan.stop?.rule === "fixed" ? (
              <Num value={plan.end_age} onChange={(v) => setV2(["plan", "end_age"], Math.round(v))} width={56} suffix="age" />
            ) : (
              <Num value={plan.stop?.min_age ?? 45} onChange={(v) => setV2(["plan", "stop", "min_age"], Math.round(v))} width={56} suffix="age" />
            )}
            <span className="lp3-sub">now: stops at {ageOr(p.end_age, "75 (never)")}</span>
          </Row>
        </InputCard>
      </div>

      <div className="lp3-flex">
        <Card style={{ flex: "1 1 520px" }}>
          <h2 className="lp3-h2">Worth finding out</h2>
          <p style={{ margin: "4px 0 8px", fontSize: 13, color: "#5B6461" }}>
            Guesses that move the plan most: research these next. Tag an input "guess" on its card to add it.
          </p>
          <div style={{ fontSize: 14, lineHeight: 1.7 }}>
            {(p.worth_finding_out ?? []).length === 0 && <span className="lp3-sub">No inputs tagged "guess".</span>}
            {(p.worth_finding_out ?? []).map((s: Sensitivity, i) => (
              <div key={s.key}>
                {i + 1}. {s.label}: <b>±{s.size} year{s.size === 1 ? "" : "s"}</b>{" "}
                <span className="lp3-sub">({s.effects.map((x) => `${x.label}: ${x.text}`).join(" · ")})</span>
              </div>
            ))}
          </div>
        </Card>
        <Card style={{ flex: "1 1 520px" }} id="glossary">
          <details open>
            <summary style={{ cursor: "pointer" }}>
              <h2 className="lp3-h2" style={{ display: "inline" }}>
                Glossary
              </h2>
            </summary>
            <div style={{ fontSize: 13, lineHeight: 1.6, color: "#3B4341", marginTop: 8 }}>
              <b>Free</b>: the portfolio pays your household spending then, incl. homes, cars, partner and children
              ({+Number(result.dream.params.wr).toFixed(2)} % withdrawal, after {+Number(result.dream.params.tax).toFixed(1)} % tax); a remaining mortgage is paid off from it first.{" "}
              <b>Today's money</b>: all amounts without inflation. <b>Withdrawal rate</b>: the share of the portfolio you take out each year.{" "}
              <b>Creep</b>: share of each raise you spend. <b>Liquid</b>: cash + ETF, without houses and cars.{" "}
              <b>Net worth</b>: liquid + houses and cars − mortgage.
            </div>
          </details>
        </Card>
      </div>
    </>
  )
}

function Flow({ href, bg, fg, title, sub }: { href?: string; bg: string; fg?: string; title: string; sub: string }) {
  const style: React.CSSProperties = { textDecoration: "none", background: bg, color: fg ?? "#1A1F1E", borderRadius: 10, padding: "10px 14px", fontWeight: 600 }
  const body = (
    <>
      {title}
      <br />
      <span style={{ fontWeight: 400, fontSize: 12 }}>{sub}</span>
    </>
  )
  return href ? (
    <a
      href={href}
      style={style}
      onClick={(ev) => {
        ev.preventDefault()
        document.getElementById(href.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" })
      }}
    >
      {body}
    </a>
  ) : (
    <span style={style}>{body}</span>
  )
}

function InputCard({ id, title, link, text, meta, sens, children }: { id: string; title: string; link: ReactNode; text: string; meta: ReactNode; sens: ReactNode; children: ReactNode }) {
  return (
    <Card id={id} style={{ scrollMarginTop: 70 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>{title}</h2>
        {link}
      </div>
      <p style={{ margin: "6px 0 8px", fontSize: 14, lineHeight: 1.5, color: "#3B4341" }}>{text}</p>
      {children}
      <div className="lp3-meta" style={{ lineHeight: 1.9 }}>
        {meta}
      </div>
      {sens}
    </Card>
  )
}

function Row({ label, value, children }: { label: string; value?: string; children: ReactNode }) {
  return (
    <div className="lp3-row">
      <span>{label}</span>
      <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", minWidth: 0 }}>{children}</span>
      <b style={{ whiteSpace: "nowrap" }}>{value ?? ""}</b>
    </div>
  )
}

function SensLine({ effects, level }: { effects: (YearsEffect & { input: string })[]; level: string }) {
  if (!effects.length) return null
  return (
    <div className="lp3-sens">
      Sensitivity ({level.toLowerCase()}):{" "}
      {effects.map((x, i) => (
        <span key={i}>
          {i > 0 && " · "}
          {x.label}: <b style={{ color: x.bar > 0 ? "#B42318" : undefined }}>{x.level === "dream" ? `dream ${x.text}` : x.text}</b>
        </span>
      ))}
    </div>
  )
}
