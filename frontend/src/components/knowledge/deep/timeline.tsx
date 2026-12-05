import { InlineMd } from "@/components/ui/inline-markdown"
import { KnowledgeMarkdown } from "./knowledge-markdown"

const ITEM_RE = /^\s*(?:[-*+]|\d+[.)])\s+\*\*(.+?)\*\*\s*[:–—-]?\s*(.*)$/
const LIST_RE = /^\s*(?:[-*+]|\d+[.)])\s+/
const MONTH = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/i
const YEAR = /\b(19|20)\d{2}\b/
const QUARTER = /\b(q[1-4]|h[12])\b/i

/** A bold lead token that reads as a date: a month name, a year or a quarter. */
export function isDateToken(s: string): boolean {
  return MONTH.test(s) || YEAR.test(s) || QUARTER.test(s)
}

type Chunk = { kind: "md"; md: string } | { kind: "timeline"; items: { date: string; text: string }[] }

/** Split markdown into runs of list items; a run where every item starts with a bold date becomes a timeline. */
export function splitTimeline(md: string): Chunk[] {
  const lines = md.split(/\r?\n/)
  const chunks: Chunk[] = []
  let buf: string[] = []
  const flushMd = () => {
    if (buf.join("").trim()) chunks.push({ kind: "md", md: buf.join("\n") })
    buf = []
  }
  let i = 0
  while (i < lines.length) {
    if (!LIST_RE.test(lines[i]) || /^\s/.test(lines[i])) {
      buf.push(lines[i])
      i++
      continue
    }
    // one list: top-level items plus their indented continuation lines
    const start = i
    const items: string[] = []
    while (i < lines.length && (LIST_RE.test(lines[i]) || (/^\s+\S/.test(lines[i]) && items.length))) {
      if (LIST_RE.test(lines[i]) && !/^\s/.test(lines[i])) items.push(lines[i])
      else items[items.length - 1] += " " + lines[i].trim()
      i++
    }
    const parsed = items.map((it) => it.match(ITEM_RE))
    if (parsed.every((m) => m && isDateToken(m[1]))) {
      flushMd()
      chunks.push({ kind: "timeline", items: parsed.map((m) => ({ date: m![1], text: m![2] })) })
    } else {
      buf.push(...lines.slice(start, i))
    }
  }
  flushMd()
  return chunks
}

/** `## What it comes down to`: date-led lists as a vertical timeline, the rest as markdown. */
export function Timeline({ md }: { md: string }) {
  return (
    <div className="space-y-3">
      {splitTimeline(md).map((c, i) =>
        c.kind === "md" ? (
          <KnowledgeMarkdown key={i} md={c.md} />
        ) : (
          <ol key={i} className="relative ml-1 border-l-2 border-accent/25 pl-0 text-[14px] leading-[1.5]">
            {c.items.map((it, j) => (
              <li key={j} className="relative grid grid-cols-[9.5rem_minmax(0,1fr)] gap-x-4 py-1.5 pl-5">
                <span className="absolute -left-[6px] top-[11px] h-2.5 w-2.5 rounded-full bg-accent ring-2 ring-bg-panel" />
                <span className="font-semibold leading-snug text-accent">{it.date}</span>
                <span className="text-text">
                  <InlineMd text={it.text} />
                </span>
              </li>
            ))}
          </ol>
        ),
      )}
    </div>
  )
}
