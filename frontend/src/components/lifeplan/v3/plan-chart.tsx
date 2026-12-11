import { useMemo, useRef, useState } from "react"
import type { TimelineRow, V2Overview } from "@/hooks/useLifeplan"
import { em } from "./fmt"

const A0 = 25 // "now" (end of 2026)
const A1 = 75
const W = 1000
const H = 270
const TOP = 22
const BASE = 250

export interface ChartPurchase {
  key: string
  label: string
  age: number | null
}

export interface ActualPoint {
  month: string
  net_worth: number
}

const x = (age: number) => ((age - A0) / (A1 - A0)) * W

/** Net worth / liquid chart with draggable purchase markers, ledger "actual" and a compared version. */
export function PlanChart({
  rows,
  start,
  dreamLine,
  freeAge,
  endAge,
  purchases,
  actual,
  compare,
  compareName,
  onMovePurchase,
}: {
  rows: TimelineRow[]
  start: number
  dreamLine: number
  freeAge: number | null
  endAge: number | null
  purchases: ChartPurchase[]
  actual: ActualPoint[]
  compare?: TimelineRow[] | null
  compareName?: string
  onMovePurchase: (key: string, age: number) => void
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<{ key: string; age: number } | null>(null)
  const maxY = useMemo(() => {
    const vals = rows.map((r) => r.net_worth).concat(compare?.map((r) => r.net_worth) ?? [], [dreamLine * 1.04])
    return Math.max(1, ...vals)
  }, [rows, compare, dreamLine])
  const y = (v: number) => BASE - (Math.max(0, Math.min(v, maxY)) / maxY) * (BASE - TOP)
  const yNeg = (v: number) => (v < 0 ? BASE + 6 : y(v))
  const pts = (key: "net_worth" | "liquid", list: TimelineRow[]) =>
    [`${x(A0)},${y(start)}`, ...list.map((r) => `${x(r.age)},${yNeg(r[key])}`)].join(" ")
  const freeLine = rows
    .filter((r) => r.free_need != null)
    .map((r) => `${x(r.age)},${y(r.free_need_life ?? 0)}`)
    .join(" ")
  const byAge = new Map(rows.map((r) => [r.age, r]))
  const actualPts = actual
    .map((p) => {
      const [yy, mm] = p.month.split("-").map(Number)
      return { a: yy - 2001 - 1 + mm / 12, v: p.net_worth }
    })
    .filter((p) => p.a >= A0 - 1 && p.a <= A1)
    .map((p) => `${x(Math.max(A0, p.a))},${y(p.v)}`)
    .join(" ")

  const ageFromEvent = (clientX: number): number => {
    const svg = svgRef.current
    if (!svg) return A0
    const r = svg.getBoundingClientRect()
    const vx = ((clientX - r.left) / r.width) * W
    return Math.max(26, Math.min(A1, Math.round(A0 + (vx / W) * (A1 - A0))))
  }

  const bought = purchases.filter((p) => p.age != null) as (ChartPurchase & { age: number })[]
  // stack labels of the same age
  const labelRow = new Map<number, number>()
  const free = freeAge != null ? byAge.get(freeAge) : undefined

  return (
    <div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H + 8}`}
        width="100%"
        role="img"
        aria-label="Net worth and liquid money by age"
        style={{ touchAction: drag ? "none" : "pan-x pan-y", userSelect: "none" }}
        onPointerMove={(ev) => drag && setDrag({ ...drag, age: ageFromEvent(ev.clientX) })}
        onPointerUp={() => {
          if (drag) onMovePurchase(drag.key, drag.age)
          setDrag(null)
        }}
        onPointerLeave={() => setDrag(null)}
      >
        <line x1="0" y1={BASE} x2={W} y2={BASE} stroke="#C9CBC4" />
        {[0.25, 0.5, 0.75].map((f) => (
          <g key={f}>
            <line x1="0" y1={y(maxY * f)} x2={W} y2={y(maxY * f)} stroke="#EEEFEA" />
            <text x={W - 4} y={y(maxY * f) - 3} fontSize="10" fill="#5B6461" textAnchor="end">
              {em(maxY * f)}
            </text>
          </g>
        ))}
        <line x1="0" y1={y(dreamLine)} x2={W} y2={y(dreamLine)} stroke="#1F4E4A" strokeDasharray="6 5" />
        <text x="6" y={y(dreamLine) - 6} fontSize="11" fill="#1F4E4A">
          Full dream: liquid {em(dreamLine)} for running costs + reserve
        </text>
        {freeLine && <polyline fill="none" stroke="#B45309" strokeDasharray="3 4" strokeWidth="1.5" points={freeLine} />}
        {compare && (
          <polyline fill="none" stroke="#8A8F8C" strokeWidth="2" strokeDasharray="7 4" points={pts("net_worth", compare)} />
        )}
        <polyline fill="none" stroke="#1F4E4A" strokeWidth="3" points={pts("net_worth", rows)} />
        <polyline fill="none" stroke="#7FA9A3" strokeWidth="2.5" points={pts("liquid", rows)} />
        {actualPts && <polyline fill="none" stroke="#1A1F1E" strokeWidth="2" strokeDasharray="2 3" points={actualPts} />}
        {endAge != null && endAge < A1 && (
          <g>
            <line x1={x(endAge + 0.5)} y1="30" x2={x(endAge + 0.5)} y2={BASE} stroke="#5B6461" strokeDasharray="2 3" />
            <text x={x(endAge + 0.5) + 6} y="44" fontSize="11" fill="#1A1F1E">
              Stop working {endAge}
            </text>
          </g>
        )}
        {free && (
          <g>
            <circle cx={x(free.age)} cy={y(free.liquid)} r="6" fill="#2F7D5B" />
            <text x={x(free.age) - 18} y={y(free.liquid) + 18} fontSize="11" fill="#1A1F1E">
              Free {free.age}
            </text>
          </g>
        )}
        {bought.map((p) => {
          const a = drag?.key === p.key ? drag.age : p.age
          const r = byAge.get(p.age)
          const cy = r ? yNeg(r.liquid) : BASE
          const n = labelRow.get(p.age) ?? 0
          labelRow.set(p.age, n + 1)
          const house = p.key.startsWith("house")
          return (
            <g key={p.key} style={{ cursor: "ew-resize" }}>
              <circle
                cx={x(a)}
                cy={cy}
                r={house ? 8 : 6}
                fill="#fff"
                stroke={house ? "#B42318" : "#1F4E4A"}
                strokeWidth="2.5"
                style={{ touchAction: "none" }}
                onPointerDown={(ev) => {
                  ;(ev.target as Element).setPointerCapture?.(ev.pointerId)
                  setDrag({ key: p.key, age: p.age })
                }}
                onPointerUp={(ev) => {
                  ev.stopPropagation()
                  if (drag) onMovePurchase(drag.key, drag.age)
                  setDrag(null)
                }}
                onPointerMove={(ev) => drag?.key === p.key && setDrag({ key: p.key, age: ageFromEvent(ev.clientX) })}
              >
                <title>{`${p.label} at ${p.age}: drag to move (sets a fixed age)`}</title>
              </circle>
              <text x={x(a) - 14} y={Math.min(H, cy + 22 + n * 12)} fontSize="11" fill="#1A1F1E">
                {p.label.replace(" house", "").replace(" / oldtimer", "")} {a}
              </text>
            </g>
          )
        })}
        <g fontSize="10" fill="#5B6461">
          <text x={x(A0)} y={H + 6}>
            now
          </text>
          {[30, 35, 40, 45, 50, 55, 60, 65, 70].map((a) => (
            <text key={a} x={x(a) - 6} y={H + 6}>
              {a}
            </text>
          ))}
          <text x={x(A1) - 14} y={H + 6}>
            75
          </text>
        </g>
      </svg>
      <div style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: 12, color: "#5B6461", margin: "4px 0 14px" }}>
        <span>
          <b style={{ color: "#1F4E4A" }}>━</b> Net worth
        </span>
        <span>
          <b style={{ color: "#7FA9A3" }}>━</b> Liquid money
        </span>
        <span>
          <b style={{ color: "#B45309" }}>┄</b> "Free" portfolio (spending then)
        </span>
        <span>
          <b>┄</b> Actual (from your ledger)
        </span>
        {compare && (
          <span>
            <b style={{ color: "#8A8F8C" }}>╍</b> {compareName ?? "Compared version"}
          </span>
        )}
        <span>
          <b style={{ color: "#B42318" }}>○</b> purchase marker (draggable)
        </span>
      </div>
    </div>
  )
}

const LANE_TONE: Record<string, string> = {
  de: "#9CC3BB", uk: "#82B2A9", ch: "#B5D3CD", ae: "#CFE3DF",
  full: "#E5DDF2", part: "#EFE7F8", leave: "#F4EEDB", child: "#F4EEDB",
  side: "#E3ECF6", company: "#C9DAEE", home: "#FCEEEC", car: "#FDF1E3",
  work: "#E9EAE5", free: "#E6F2EC", stop: "#EEEFEA",
}

const LANE_CARD: Record<string, string> = {
  career: "income", partner: "partner", children: "partner", business: "business", homes: "dream", work: "market",
}

/** Life lanes in the mockup style (label column + bar), on the chart's age axis. */
export function LifeLanes({ lanes, onOpen }: { lanes: V2Overview["lanes"]; onOpen: (card: string) => void }) {
  const pct = (a: number) => ((a - A0) / (A1 - A0)) * 100
  return (
    <div style={{ display: "grid", gridTemplateColumns: "130px 1fr", rowGap: 6, fontSize: 12, alignItems: "center" }}>
      {lanes.map((lane) => {
        const rowsOf = lane.key === "homes" || lane.key === "children" ? lane.segments.map((s) => [s]) : [lane.segments]
        return rowsOf.map((segs, j) => (
          <FragmentRow key={`${lane.key}-${j}`}>
            <button
              type="button"
              onClick={() => onOpen(LANE_CARD[lane.key] ?? "income")}
              style={{ color: "#5B6461", textAlign: "left", background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer" }}
              title="edit on the Inputs screen"
            >
              {j === 0 ? (lane.key === "homes" ? "Homes and cars" : lane.label) : ""}
            </button>
            <div style={{ position: "relative", height: 22 }}>
              {segs.length === 0 && <span style={{ color: "#5B6461", fontSize: 11 }}>none</span>}
              {segs.map((s, i) => {
                const l = pct(Math.max(A0, s.from - 0.5))
                const r = pct(Math.min(A1, s.to + 0.5))
                return (
                  <div
                    key={i}
                    title={`${s.label}: ${s.from}–${s.to}`}
                    style={{
                      position: "absolute",
                      left: `${l}%`,
                      width: `calc(${r - l}% - 2px)`,
                      top: 0,
                      height: 22,
                      borderRadius: 6,
                      background: LANE_TONE[s.tone ?? "work"] ?? "#EEEFEA",
                      padding: "3px 6px",
                      boxSizing: "border-box",
                      overflow: "hidden",
                      whiteSpace: "nowrap",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {s.label}
                  </div>
                )
              })}
            </div>
          </FragmentRow>
        ))
      })}
    </div>
  )
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
