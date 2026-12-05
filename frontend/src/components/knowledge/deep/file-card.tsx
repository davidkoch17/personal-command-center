import { openInOs } from "@/lib/open-in-os"
import type { KnowledgeReadingItem, KnowledgeSource } from "@/lib/types"
import { cn } from "@/lib/utils"

const BADGE: Record<string, { label: string; cls: string }> = {
  pdf: { label: "PDF", cls: "bg-danger" },
  xlsx: { label: "XLS", cls: "bg-success" },
  xlsm: { label: "XLS", cls: "bg-success" },
  xls: { label: "XLS", cls: "bg-success" },
  csv: { label: "CSV", cls: "bg-success" },
  md: { label: "MD", cls: "bg-text-secondary" },
  web: { label: "WEB", cls: "bg-info" },
}

function badge(kind: string) {
  const k = kind.toLowerCase()
  return BADGE[k] ?? { label: (k || "file").slice(0, 4).toUpperCase(), cls: "bg-text-label" }
}

function hint(kind: string): string {
  const k = kind.toLowerCase()
  if (k === "web") return "opens in the browser"
  if (k.startsWith("xls") || k === "csv") return "click opens in Excel"
  return "click opens the file"
}

/**
 * A file or web page as a card: coloured type badge (PDF red, XLS green, MD
 * grey, WEB blue), the label, and a small line with folder / minutes / why.
 * Web pages open in a new browser tab, vault files open in the OS.
 */
export function FileCard({ item }: { item: KnowledgeSource | KnowledgeReadingItem }) {
  const b = badge(item.kind)
  const reading = "minutes" in item
  const meta = [
    reading && item.minutes ? `${item.minutes} min` : null,
    reading ? item.why : null,
    !reading ? (item.url ? item.name : item.folder) : null,
    !reading ? hint(item.kind) : null,
  ].filter(Boolean)
  const body = (
    <>
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-[9px] font-bold tracking-wide text-white",
          b.cls,
        )}
        aria-hidden
      >
        {b.label}
      </span>
      <span className="min-w-0">
        <span className={cn("block text-[14px] font-medium leading-snug", item.exists ? "text-text" : "text-text-label line-through")}>
          {item.label}
        </span>
        {meta.length > 0 && (
          <span className="mt-0.5 block text-[12px] leading-snug text-text-label">
            {reading && item.minutes ? (
              <span className="mr-1 text-[11px] font-medium uppercase tracking-wide">{item.minutes} min ·</span>
            ) : null}
            {(reading && item.minutes ? meta.slice(1) : meta).join(" · ")}
          </span>
        )}
        {!item.exists && <span className="mt-0.5 block text-[11px] text-warning">file not found</span>}
      </span>
    </>
  )
  const cls =
    "flex w-full items-start gap-3 rounded-sm border border-border bg-bg-panel px-3 py-2.5 text-left transition-colors hover:border-accent/50 hover:bg-bg-panel-hover"
  if (item.url) {
    return (
      <a href={item.url} target="_blank" rel="noreferrer noopener" className={cls} title={item.url}>
        {body}
      </a>
    )
  }
  return (
    <button type="button" className={cls} title={item.path ?? undefined} onClick={() => item.path && void openInOs(item.path)}>
      {body}
    </button>
  )
}
