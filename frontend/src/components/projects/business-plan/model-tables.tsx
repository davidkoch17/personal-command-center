import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react"
import { ChevronDown, ChevronRight, ExternalLink, Search } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  obsidianDocUrl,
  useBpTables,
  type BpTableCell,
  type BpTableRow,
  type BpTableSheet,
} from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"
import { BpBlock } from "./shared"

/** Excel tab colours for the three groups. */
const GROUPS: { key: string; title: string; color: string }[] = [
  { key: "outputs", title: "Outputs", color: "#1F3864" },
  { key: "inputs", title: "Inputs", color: "#808080" },
  { key: "calculations", title: "Calculations", color: "#8EA9DB" },
]

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ")
const rowDomId = (sheet: string, row: number) => `bp-row-${sheet}-${row}`
const sheetDomId = (sheet: string) => `bp-sheet-${sheet}`

/** Label of a row = the text in column D. */
function rowLabel(r: BpTableRow): string {
  return String(r.cells.D?.d ?? r.cells.D?.v ?? "")
}

/** sheet → normalised label → row number, for resolving `[Sheet: Label]` references. */
function buildIndex(sheets: BpTableSheet[]) {
  const idx = new Map<string, Map<string, number>>()
  for (const sh of sheets) {
    const m = new Map<string, number>()
    for (const r of sh.rows) {
      const l = rowLabel(r)
      if (l && !m.has(norm(l))) m.set(norm(l), r.row)
    }
    idx.set(sh.name, m)
  }
  return idx
}

interface Target {
  sheet: string
  row?: number
}

/**
 * Block 14 — "All model sheets": every sheet of `bp_model_tables.json` as a
 * table like in Excel. Loaded only when the drop-down is first opened. Cell
 * text is Excel's own formatted value (`d`), never reformatted.
 */
export function ModelTables({
  projectId,
  available,
  vaultDir,
  open,
  onToggle,
  focus,
}: {
  projectId: string
  available: boolean
  vaultDir?: string | null
  open: boolean
  onToggle: () => void
  /** Set from the model-flow boxes: open this sheet and scroll to it. */
  focus?: { sheet: string; nonce: number } | null
}) {
  const [loaded, setLoaded] = useState(open)
  useEffect(() => {
    if (open) setLoaded(true)
  }, [open])
  const { data, isLoading, isError, error } = useBpTables(projectId, loaded && available)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState("")
  const [openHow, setOpenHow] = useState<Set<string>>(new Set())
  const [flash, setFlash] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)

  const sheets = data?.sheets ?? []
  const index = useMemo(() => buildIndex(sheets), [sheets])
  const sheetNames = useMemo(() => new Set(sheets.map((s) => s.name)), [sheets])

  // Scroll to a pending target once it is rendered, then flash it briefly.
  useEffect(() => {
    if (!pending) return
    const t = window.setTimeout(() => {
      const el = document.getElementById(pending)
      if (el) {
        // instant (smooth can stall over long distances); a sheet to its top, a row to the centre
        el.scrollIntoView({ block: pending.startsWith("bp-sheet-") ? "start" : "center" })
        setFlash(pending)
        window.setTimeout(() => setFlash((f) => (f === pending ? null : f)), 1800)
      }
      setPending(null)
    }, 60)
    return () => window.clearTimeout(t)
  }, [pending, expanded, query])

  function jump(t: Target) {
    if (!sheetNames.has(t.sheet)) return
    setExpanded((prev) => new Set(prev).add(t.sheet))
    setQuery("")
    setPending(t.row !== undefined ? rowDomId(t.sheet, t.row) : sheetDomId(t.sheet))
  }

  // Model-flow boxes: open the drop-down (parent) and this sheet.
  useEffect(() => {
    if (focus && sheets.length) jump({ sheet: focus.sheet })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.nonce, sheets.length])

  /** `[Sheet: Label]` or `[Label]` (same sheet) → row number, if it resolves. */
  function resolve(ref: string, currentSheet: string): Target | null {
    const m = /^([^:]+):\s*(.+)$/.exec(ref)
    if (m && sheetNames.has(m[1].trim())) {
      const row = index.get(m[1].trim())?.get(norm(m[2]))
      return row !== undefined ? { sheet: m[1].trim(), row } : { sheet: m[1].trim() }
    }
    const row = index.get(currentSheet)?.get(norm(ref))
    return row !== undefined ? { sheet: currentSheet, row } : null
  }

  const ctx: Ctx = {
    resolve,
    jump,
    vaultDir,
    query,
    flash,
    openHow,
    toggleHow: (id) =>
      setOpenHow((prev) => {
        const n = new Set(prev)
        if (n.has(id)) n.delete(id)
        else n.add(id)
        return n
      }),
  }

  const toggleSheet = (name: string) =>
    setExpanded((prev) => {
      const n = new Set(prev)
      if (n.has(name)) n.delete(name)
      else n.add(name)
      return n
    })

  const q = norm(query)
  const matches = (sh: BpTableSheet) => !q || sh.rows.some((r) => r.type === "data" && norm(rowLabel(r)).includes(q))
  const cover = sheets.find((s) => s.section === "cover")

  return (
    <BpBlock id="bp-model-tables" title="model tables">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-md border border-border bg-bg px-3 py-2 text-left text-sm font-medium text-text hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info/50"
      >
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        All model sheets
        {!available && <span className="ml-auto text-xs font-normal text-text-label">bp_model_tables.json not found</span>}
      </button>

      {open && available && (
        <div className="mt-4 space-y-5">
          {isLoading && <Skeleton className="h-40" />}
          {isError && <p className="text-sm text-danger">could not load the model tables: {String(error)}</p>}
          {data && (
            <>
              {cover && (
                <div className="rounded-md border border-border bg-bg px-3 py-2.5 text-xs text-text-secondary">
                  <p className="text-sm font-semibold text-text">{cover.title}</p>
                  {cover.subtitle && <p className="mt-0.5">{cover.subtitle}</p>}
                  {cover.units_note && <p className="mt-0.5 text-text-label">{cover.units_note}</p>}
                  <dl className="mt-2 grid gap-x-4 gap-y-0.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                    {cover.rows
                      .filter((r) => r.type === "data")
                      .map((r) => (
                        <Fragment key={r.row}>
                          <dt className="text-text-label">{rowLabel(r)}</dt>
                          <dd className="text-text">
                            {r.cells.E ? r.cells.E.link ? <LinkedText cell={r.cells.E} ctx={ctx}>{r.cells.E.d}</LinkedText> : r.cells.E.d : ""}
                          </dd>
                        </Fragment>
                      ))}
                  </dl>
                  {data.note && <p className="mt-2 text-text-label">{data.note}</p>}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-label" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="search rows by label across all sheets"
                    className="h-8 pl-8"
                    aria-label="search model rows"
                  />
                </div>
                <button type="button" onClick={() => setExpanded(new Set(sheets.map((s) => s.name)))} className="rounded-sm border border-border px-2 py-1 text-xs text-text-secondary hover:text-text">
                  Expand all
                </button>
                <button type="button" onClick={() => setExpanded(new Set())} className="rounded-sm border border-border px-2 py-1 text-xs text-text-secondary hover:text-text">
                  Collapse all
                </button>
              </div>

              {GROUPS.map((g) => {
                const inGroup = sheets.filter((s) => s.section === g.key && matches(s))
                if (!inGroup.length) return null
                return (
                  <div key={g.key} className="space-y-2">
                    <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider" style={{ color: g.color }}>
                      <span className="h-2.5 w-6 rounded-sm" style={{ background: g.color }} />
                      {g.title}
                    </h4>
                    {inGroup.map((sh) => {
                      const isOpen = expanded.has(sh.name) || !!q
                      return (
                        <div key={sh.name} id={sheetDomId(sh.name)} className={cn("scroll-mt-24 rounded-md border border-border", flash === sheetDomId(sh.name) && "ring-2 ring-warning/50")}>
                          <button
                            type="button"
                            onClick={() => toggleSheet(sh.name)}
                            aria-expanded={isOpen}
                            className="flex w-full items-start gap-2 px-3 py-2 text-left"
                          >
                            {isOpen ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0" /> : <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" />}
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold text-text">
                                {sh.title ?? sh.name}
                                <span className="ml-2 font-mono text-[11px] font-normal text-text-label">{sh.name}</span>
                              </span>
                              {sh.subtitle && <span className="block text-xs text-text-secondary">{sh.subtitle}</span>}
                              {sh.units_note && <span className="block text-[11px] text-text-label">{sh.units_note}</span>}
                            </span>
                          </button>
                          {isOpen && (
                            <div className="px-3 pb-3">
                              <SheetTable sheet={sh} ctx={ctx} />
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </>
          )}
        </div>
      )}
    </BpBlock>
  )
}

// --- table pieces (top-level so they are not remounted on every parent render) ---

interface Ctx {
  resolve: (ref: string, sheet: string) => Target | null
  jump: (t: Target) => void
  vaultDir?: string | null
  query: string
  flash: string | null
  openHow: Set<string>
  toggleHow: (id: string) => void
}

/** The `how` text with every resolvable `[Sheet: Label]` / `[Label]` as a jump link. */
function HowText({ text, sheet, ctx }: { text: string; sheet: string; ctx: Ctx }) {
  const parts: ReactNode[] = []
  let last = 0
  const re = /\[([^\]]+)\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    const target = ctx.resolve(m[1], sheet)
    parts.push(
      target ? (
        <button
          key={m.index}
          type="button"
          onClick={() => ctx.jump(target)}
          className="rounded-sm bg-info/10 px-1 text-info hover:underline"
          title={target.row !== undefined ? `go to ${target.sheet}, row ${target.row}` : `go to ${target.sheet}`}
        >
          [{m[1]}]
        </button>
      ) : (
        <span key={m.index}>[{m[1]}]</span>
      ),
    )
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <>{parts}</>
}

/** A cell with a `link`: `#Sheet!A1` jumps to the sheet, URLs open in the browser, `.md` paths in Obsidian. */
function LinkedText({ cell, ctx, children }: { cell: BpTableCell; ctx: Ctx; children: ReactNode }) {
  const link = cell.link
  if (!link) return <>{children}</>
  if (link.startsWith("#")) {
    const sheet = link.slice(1).split("!")[0]
    return (
      <button type="button" onClick={() => ctx.jump({ sheet })} className="text-info hover:underline">
        {children}
      </button>
    )
  }
  const isUrl = /^https?:\/\//i.test(link)
  if (!isUrl && !ctx.vaultDir) return <>{children}</>
  return (
    <a
      href={isUrl ? link : obsidianDocUrl(ctx.vaultDir!, link)}
      target={isUrl ? "_blank" : undefined}
      rel={isUrl ? "noreferrer" : undefined}
      title={link}
      className="inline-flex items-center gap-1 text-info hover:underline"
    >
      <ExternalLink className="h-3 w-3 shrink-0" />
      {children}
    </a>
  )
}

function cellClass(c: BpTableCell | undefined): string {
  if (!c) return ""
  return cn(
    c.bold && "font-semibold",
    c.kind === "input" && "text-info",
    c.kind === "link" && "text-success",
    c.key && "bg-yellow-100 text-text",
    c.top_border && "border-t-2 border-t-text/50",
  )
}

/** One sheet as a table, like in Excel. */
function SheetTable({ sheet, ctx }: { sheet: BpTableSheet; ctx: Ctx }) {
  const valueCols = sheet.columns.filter((c) => c.col !== "D" && c.col !== "E")
  const wide = valueCols.length > 8 // Monthly: 24 month columns
  const commentCol = sheet.name === "Inputs" ? "L" : null
  const q = norm(ctx.query)
  const rows = q ? sheet.rows.filter((r) => r.type === "data" && norm(rowLabel(r)).includes(q)) : sheet.rows
  const colCount = sheet.columns.length + 1
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className={cn("w-full border-collapse", wide ? "text-[11px]" : "text-xs")}>
        <thead>
          <tr className="bg-accent text-bg-panel">
            {sheet.columns.map((c, i) => (
              <th
                key={c.col}
                className={cn(
                  "whitespace-nowrap px-2 py-1.5 font-medium",
                  i < 2 ? "text-left" : "text-right",
                  wide && i === 0 && "sticky left-0 z-10 bg-accent",
                  wide && i === 1 && "sticky left-[220px] z-10 bg-accent",
                )}
              >
                {c.header ?? ""}
              </th>
            ))}
            <th className="w-6" aria-label="formula" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const id = rowDomId(sheet.name, r.row)
            const label = rowLabel(r)
            if (r.type === "section") {
              return (
                <tr key={r.row} id={id} className={cn("scroll-mt-24", ctx.flash === id && "bg-warning/30")}>
                  <td colSpan={colCount} className="bg-bg-panel-hover px-2 py-1 font-semibold text-text">
                    <span className="sticky left-2">{label}</span>
                  </td>
                </tr>
              )
            }
            if (r.type === "note") {
              return (
                <tr key={r.row} id={id}>
                  <td colSpan={colCount} className="px-2 py-1 italic text-text-label">
                    <span className="sticky left-2">{Object.values(r.cells).map((c) => c.d).filter(Boolean).join(" ")}</span>
                  </td>
                </tr>
              )
            }
            const howOpen = ctx.openHow.has(id)
            return (
              <Fragment key={r.row}>
                <tr
                  id={id}
                  className={cn(
                    "scroll-mt-24 border-t border-border transition-colors",
                    r.type === "header" && "bg-bg-panel-hover font-semibold",
                    ctx.flash === id && "bg-warning/30",
                  )}
                >
                  {sheet.columns.map((c, i) => {
                    const cell = r.cells[c.col]
                    const text = cell?.d ?? ""
                    const isLabel = i === 0
                    return (
                      <td
                        key={c.col}
                        title={isLabel && r.how ? r.how : undefined}
                        className={cn(
                          "px-2 py-1 align-top",
                          i < 2 ? "text-left" : "text-right font-mono tabular-nums",
                          c.col === commentCol ? "min-w-[16rem] whitespace-normal text-left font-sans" : i >= 2 && "whitespace-nowrap",
                          isLabel && "min-w-[180px] text-text",
                          i === 1 && "whitespace-nowrap text-text-label",
                          wide && i === 0 && "sticky left-0 z-10 w-[220px] min-w-[220px] max-w-[220px] bg-bg-panel",
                          wide && i === 1 && "sticky left-[220px] z-10 bg-bg-panel",
                          cellClass(cell),
                        )}
                      >
                        {cell?.link ? <LinkedText cell={cell} ctx={ctx}>{text}</LinkedText> : text}
                      </td>
                    )
                  })}
                  <td className="px-1 py-1 text-center align-top">
                    {r.how && (
                      <button
                        type="button"
                        onClick={() => ctx.toggleHow(id)}
                        aria-expanded={howOpen}
                        aria-label={`how ${label} is calculated`}
                        title={r.how}
                        className={cn(
                          "rounded-sm px-1 font-serif text-[12px] font-bold leading-none",
                          howOpen ? "bg-info/15 text-info" : "text-text-label hover:text-info",
                        )}
                      >
                        f
                      </button>
                    )}
                  </td>
                </tr>
                {howOpen && r.how && (
                  <tr>
                    <td colSpan={colCount} className={cn("bg-bg px-2 py-1.5 text-text-secondary", wide && "sticky left-0")}>
                      <span className="mr-1 font-medium text-text">How:</span>
                      <HowText text={r.how} sheet={sheet.name} ctx={ctx} />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={colCount} className="px-2 py-2 text-text-label">
                no matching rows
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
