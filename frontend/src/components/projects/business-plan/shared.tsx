import type { ReactNode } from "react"
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { ExternalLink } from "lucide-react"
import { AXIS_PROPS, CHART_COLORS, GRID_PROPS } from "@/components/charts/theme"
import { obsidianDocUrl, type BpSummary, type BpWaterfallStep } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"

/** A titled block inside the business plan panel. */
export function BpBlock({
  id,
  title,
  meta,
  children,
  className,
}: {
  id?: string
  title: string
  meta?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section id={id} className={cn("scroll-mt-4 border-t border-border pt-5", className)} aria-label={title}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="label">{title}</h3>
        {meta && <span className="text-xs text-text-secondary">{meta}</span>}
      </div>
      {children}
    </section>
  )
}

/** Grey note on detailed blocks when another set-up than the exported one is selected. */
export function DetailNote({ bp, setupId }: { bp: BpSummary; setupId: number | undefined }) {
  const active = bp.setup?.active_setup
  if (active === undefined || setupId === undefined || setupId === active) return null
  const label = bp.setups?.find((s) => s.id === active)?.label ?? bp.setup?.label ?? ""
  return (
    <p className="mb-2 text-xs text-text-label">
      Detail shown for set-up {active}
      {label && ` (${label})`}; switch the model's set-up switch and re-export for others.
    </p>
  )
}

/**
 * Opens a source: https URLs in a new tab, a path relative to the JSON file
 * (e.g. `1 - Assumptions/01_Revenue.md`) in Obsidian.
 */
export function SourceLink({
  src,
  vaultDir,
  children,
  className,
}: {
  src?: string | null
  vaultDir?: string | null
  children?: ReactNode
  className?: string
}) {
  if (!src) return null
  const isUrl = /^https?:\/\//i.test(src)
  if (!isUrl && !vaultDir) return <span className={className}>{children ?? src}</span>
  const href = isUrl ? src : obsidianDocUrl(vaultDir!, src)
  return (
    <a
      href={href}
      target={isUrl ? "_blank" : undefined}
      rel={isUrl ? "noreferrer" : undefined}
      title={src}
      className={cn("inline-flex items-center gap-1 text-info hover:underline", className)}
    >
      <ExternalLink className="h-3 w-3 shrink-0" />
      {children ?? (isUrl ? new URL(src).hostname.replace(/^www\./, "") : src.split("/").pop())}
    </a>
  )
}

/**
 * Waterfall: `total` steps are full bars from 0, change steps float from the
 * previous level. Bars are recharts range bars ([low, high]) — that also works
 * when the running level crosses zero, where stacked bars on an invisible base
 * would draw wrongly. The running level is only used to place the bars; each
 * label shows the step's own value from the JSON.
 */
export function Waterfall({
  steps,
  format,
  height = 260,
  totalColor = CHART_COLORS.accent,
}: {
  steps: BpWaterfallStep[]
  format: (v: number) => string
  height?: number
  totalColor?: string
}) {
  let level = 0
  const data = steps.map((s) => {
    let lo: number
    let hi: number
    if (s.total) {
      lo = Math.min(0, s.value)
      hi = Math.max(0, s.value)
      level = s.value
    } else {
      const next = level + s.value
      lo = Math.min(level, next)
      hi = Math.max(level, next)
      level = next
    }
    return { label: s.label, range: [lo, hi] as [number, number], value: s.value, total: !!s.total }
  })
  const color = (d: (typeof data)[number]) =>
    d.total ? (d.value < 0 ? CHART_COLORS.danger : totalColor) : d.value < 0 ? CHART_COLORS.danger : CHART_COLORS.success

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 22, right: 8, bottom: 4, left: 4 }}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis
          dataKey="label"
          {...AXIS_PROPS}
          interval={0}
          height={54}
          tick={<WrappedTick />}
        />
        <YAxis {...AXIS_PROPS} width={56} tickFormatter={(v: number) => format(v)} />
        <ReferenceLine y={0} stroke={CHART_COLORS.axis} />
        <Tooltip
          cursor={{ fill: "rgb(var(--color-bg-panel-hover))" }}
          content={({ active, payload }) => {
            const d = active && payload?.[0]?.payload
            if (!d) return null
            return (
              <div className="rounded-sm border border-border bg-bg-panel px-2.5 py-1.5 text-xs shadow-md">
                <div className="text-text-secondary">{d.label}</div>
                <div className="font-mono tabular-nums text-text">
                  {d.total ? "level " : d.value > 0 ? "+" : ""}
                  {format(d.value)}
                </div>
              </div>
            )
          }}
        />
        <Bar dataKey="range" isAnimationActive={false} radius={2}>
          {data.map((d, i) => (
            <Cell key={i} fill={color(d)} fillOpacity={d.total ? 1 : 0.8} />
          ))}
          <LabelList
            dataKey="value"
            position="top"
            className="fill-text-secondary"
            style={{ fontSize: 10, fontFamily: "Inter, system-ui, sans-serif" }}
            // non-breaking space keeps "−19,42 €" on one line above narrow bars
            formatter={(v: number) => format(v).replace(/ /g, " ")}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/** X-axis tick that wraps long labels onto up to three short lines. */
function WrappedTick(props: { x?: number; y?: number; payload?: { value: string } }) {
  const { x = 0, y = 0, payload } = props
  const words = String(payload?.value ?? "").split(" ")
  const lines: string[] = []
  for (const w of words) {
    const last = lines[lines.length - 1]
    if (last && (last + " " + w).length <= 14) lines[lines.length - 1] = `${last} ${w}`
    else lines.push(w)
  }
  const shown = lines.slice(0, 3)
  if (lines.length > 3) shown[2] = `${shown[2]}…`
  return (
    <g transform={`translate(${x},${y + 10})`}>
      {shown.map((l, i) => (
        <text key={i} x={0} y={i * 12} textAnchor="middle" fill={CHART_COLORS.axis} fontSize={10}>
          {l}
        </text>
      ))}
    </g>
  )
}
