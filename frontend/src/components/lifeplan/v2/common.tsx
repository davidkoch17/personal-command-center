import type { ReactNode } from "react"
import { ExternalLink } from "lucide-react"
import { API_BASE } from "@/lib/api"
import { cn } from "@/lib/utils"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { V2Inputs } from "@/hooks/useLifeplan"

/** Setter for a v2 input path, e.g. ["plan", "creep"]. */
export type SetV2 = (path: (string | number)[], value: unknown) => void

export interface V2SectionProps {
  v2: V2Inputs
  setV2: SetV2
  pages: Record<string, string>
}

/** URL of an M-page served by the backend. */
export function pageUrl(pages: Record<string, string>, key: string): string | null {
  const name = pages[key]
  return name ? `${API_BASE}/api/lifeplan/v2/pages/${encodeURIComponent(name)}` : null
}

/** Small "Details and sources" link that opens the matching M-page in a new tab. */
export function DetailsLink({ pages, page, label = "Details and sources" }: { pages: Record<string, string>; page: string; label?: string }) {
  const url = pageUrl(pages, page)
  if (!url) return <span className="text-[11px] text-text-label">{page} page not found</span>
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-[11px] text-text-label underline-offset-2 hover:text-text hover:underline"
    >
      {label} ({page}) <ExternalLink className="h-3 w-3" />
    </a>
  )
}

/** Panel with a title row and optional details link. */
export function Card({
  title,
  children,
  right,
  className,
}: {
  title?: ReactNode
  children: ReactNode
  right?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("panel", className)}>
      {(title || right) && (
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium tracking-wider text-text-label">{title}</span>
          {right}
        </div>
      )}
      {children}
    </div>
  )
}

/** KPI tile. */
export function Tile({
  label,
  value,
  note,
  tone,
  title,
}: {
  label: string
  value: ReactNode
  note?: ReactNode
  tone?: "danger" | "success" | "warning"
  title?: string
}) {
  return (
    <div className="panel !p-3" title={title}>
      <div className="mb-1 text-[11px] font-medium tracking-wider text-text-label">{label}</div>
      <div
        className={cn(
          "font-mono text-lg font-semibold tabular-nums",
          tone === "danger" && "text-danger",
          tone === "success" && "text-success",
          tone === "warning" && "text-warning",
        )}
      >
        {value}
      </div>
      {note && <div className="mt-0.5 text-[11px] text-text-label">{note}</div>}
    </div>
  )
}

/** Label + select in one row. */
export function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: ReactNode
  value: string
  onChange: (v: string) => void
  options: [string, string][]
}) {
  return (
    <label className="grid grid-cols-[1fr_170px] items-center gap-2 py-0.5">
      <span className="text-xs text-text-secondary">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-8 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([v, l]) => (
            <SelectItem key={v} value={v}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  )
}

/** Label + checkbox in one row (same grid as NumField). */
export function Toggle({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode }) {
  return (
    <label className="grid cursor-pointer grid-cols-[1fr_110px] items-center gap-2 py-0.5">
      <span className="text-xs text-text-secondary">
        {label}
        {hint && <span className="ml-1 text-[10px] text-text-label">{hint}</span>}
      </span>
      <span className="flex justify-end">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="h-3.5 w-3.5 accent-[rgb(var(--color-accent))]"
        />
      </span>
    </label>
  )
}

/** Compact data table. Cells are pre-rendered; `right` marks right-aligned columns. */
export function DataTable({
  head,
  rows,
  right = [],
  highlight,
  className,
}: {
  head: ReactNode[]
  rows: ReactNode[][]
  right?: number[]
  highlight?: (i: number) => boolean
  className?: string
}) {
  return (
    <div className={cn("overflow-auto rounded border border-border", className)}>
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border">
            {head.map((h, j) => (
              <th key={j} className={cn("px-2 py-1.5 font-medium text-text-label", right.includes(j) ? "text-right" : "text-left")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={cn("border-b border-border/50", highlight?.(i) && "bg-accent/10")}>
              {r.map((c, j) => (
                <td key={j} className={cn("px-2 py-1", right.includes(j) ? "whitespace-nowrap text-right font-mono tabular-nums" : "text-text-secondary")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Age or "not by 75". */
export function ageText(a: number | null | undefined): string {
  return a == null ? "not by 75" : String(a)
}

/** Signed delta with tone class: negative = good for ages, positive = good for money. */
export function Delta({ v, kind, fmt }: { v: number | null | undefined; kind: "age" | "money"; fmt: (n: number) => string }) {
  if (v == null || v === 0) return <span className="text-text-label">–</span>
  const good = kind === "age" ? v < 0 : v > 0
  return <span className={good ? "text-success" : "text-danger"}>{(v > 0 ? "+" : "") + fmt(v)}</span>
}
