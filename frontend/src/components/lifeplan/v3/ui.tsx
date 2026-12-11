import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** White card (border #E2E3DE, radius 12). */
export function Card({ children, className, id, style }: { children: ReactNode; className?: string; id?: string; style?: React.CSSProperties }) {
  return (
    <div id={id} className={cn("lp3-card", className)} style={style}>
      {children}
    </div>
  )
}

/** Card title row: h2 left, note right. */
export function Head({ title, right }: { title: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
      <h2 className="lp3-h2">{title}</h2>
      {right && <span style={{ fontSize: 13 }}>{right}</span>}
    </div>
  )
}

/** Native select styled like the mockup buttons (phone-friendly). */
export function Sel<T extends string | number>({
  value,
  onChange,
  options,
  bold,
  ariaLabel,
}: {
  value: T
  onChange: (v: T) => void
  options: [T, string][]
  bold?: boolean
  ariaLabel?: string
}) {
  return (
    <select
      aria-label={ariaLabel}
      className={cn("lp3-select", bold && "bold")}
      value={String(value)}
      onChange={(ev) => {
        const raw = ev.target.value
        const hit = options.find(([v]) => String(v) === raw)
        if (hit) onChange(hit[0])
      }}
    >
      {options.map(([v, l]) => (
        <option key={String(v)} value={String(v)}>
          {l}
        </option>
      ))}
    </select>
  )
}

const CONF_ORDER = ["known", "estimate", "guess", "your choice"] as const

/** Confidence tag; click cycles known → estimate → guess → your choice. */
export function ConfTag({ value, onChange, title }: { value: string; onChange?: (v: string) => void; title?: string }) {
  const next = () => {
    const i = CONF_ORDER.indexOf(value as (typeof CONF_ORDER)[number])
    onChange?.(CONF_ORDER[(i + 1) % CONF_ORDER.length])
  }
  return (
    <button type="button" className={cn("lp3-tag", value.replace(" ", "-"))} onClick={next} title={title ?? "click to change"}>
      {value}
    </button>
  )
}

/** Number field that commits on blur / Enter. */
export function Num({
  value,
  onChange,
  step,
  min,
  max,
  suffix,
  width = 96,
  ariaLabel,
}: {
  value: number | null | undefined
  onChange: (v: number) => void
  step?: number
  min?: number
  max?: number
  suffix?: string
  width?: number
  ariaLabel?: string
}) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <input
        key={String(value)}
        aria-label={ariaLabel}
        className="lp3-input"
        style={{ width, textAlign: "right" }}
        type="number"
        inputMode="decimal"
        defaultValue={value ?? ""}
        step={step}
        min={min}
        max={max}
        onBlur={(ev) => {
          const n = Number(ev.target.value)
          if (ev.target.value !== "" && Number.isFinite(n) && n !== value) onChange(n)
        }}
        onKeyDown={(ev) => {
          if (ev.key === "Enter") (ev.target as HTMLInputElement).blur()
        }}
      />
      {suffix && <span style={{ fontSize: 12, color: "var(--lp-muted)" }}>{suffix}</span>}
    </span>
  )
}

/** Range slider with the value in bold on the right (mockup "trk" rows). */
export function Slide({
  value,
  onChange,
  min,
  max,
  step = 1,
  ariaLabel,
}: {
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step?: number
  ariaLabel?: string
}) {
  return (
    <input
      aria-label={ariaLabel}
      type="range"
      min={min}
      max={max}
      step={step}
      value={Math.min(max, Math.max(min, value))}
      onChange={(ev) => onChange(Number(ev.target.value))}
    />
  )
}
