import { useMemo, type ReactNode } from "react"
import type { KnowledgeHypothesis, KnowledgeNote, KnowledgeSection, KnowledgeTopic } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useKnowledge } from "../knowledge-context"
import { showNewMarkers } from "../graph-views"
import { FileCard } from "./file-card"
import { KnowledgeMarkdown } from "./knowledge-markdown"
import { RightWrongColumns } from "./right-wrong-columns"
import { Section } from "./section"
import { SectionNav, type NavItem } from "./section-nav"
import { ShortVersion } from "./short-version"
import { Timeline } from "./timeline"

/**
 * v2 deep notes (`format: deep`): every `## ` section renders in file order.
 * Only a few headings get special treatment (short version, right/wrong pair,
 * what it comes down to, my view); nothing else is hard-coded, so Claude may
 * add or drop sections per topic.
 */
type Block =
  | { kind: "short"; id: string; s: KnowledgeSection }
  | { kind: "pair"; id: string; right: KnowledgeSection; wrong: KnowledgeSection }
  | { kind: "timeline"; id: string; s: KnowledgeSection }
  | { kind: "md"; id: string; s: KnowledgeSection }

const key = (s: KnowledgeSection) => s.title.trim().toLowerCase().replace(/[?.:!]+$/, "")
const RIGHT = "why it could be right"
const WRONG = "why it could be wrong"

export function buildBlocks(sections: KnowledgeSection[]): Block[] {
  const out: Block[] = []
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i]
    const k = key(s)
    const next = sections[i + 1]
    const id = `deep-${s.slug}`
    if (k === "my view") continue // rendered last, from my_view_md
    if (k === "short version") out.push({ kind: "short", id, s })
    else if ((k === RIGHT || k === WRONG) && next && key(next) === (k === RIGHT ? WRONG : RIGHT)) {
      out.push({ kind: "pair", id, right: k === RIGHT ? s : next, wrong: k === RIGHT ? next : s })
      i++
    } else if (k === "what it comes down to") out.push({ kind: "timeline", id, s })
    else out.push({ kind: "md", id, s })
  }
  return out
}

function navLabel(b: Block): string {
  if (b.kind === "pair") return "Right / wrong"
  return b.s.title
}

function fullDate(iso: string | null): string | null {
  if (!iso) return null
  const [y, m, d] = iso.split("-")
  return d && m && y ? `${d}.${m}.${y}` : iso
}

function Badge({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn("rounded-full border border-border px-2 py-0.5 text-[11px] leading-none text-text-secondary", className)}>
      {children}
    </span>
  )
}

/** Shared frame of a deep topic / hypothesis: header, sticky nav, sections, read this, files, extras, my view. */
function DeepNoteBody({
  note,
  meta,
  title,
  badges,
  headerExtra,
  extras,
  extrasTitle = "Connected",
}: {
  note: KnowledgeNote
  meta: string[]
  title: ReactNode
  badges: ReactNode
  headerExtra?: ReactNode
  extras?: ReactNode
  extrasTitle?: string
}) {
  const blocks = useMemo(() => buildBlocks(note.sections), [note.sections])
  const files = [...note.models, ...note.sources]
  const nav: NavItem[] = useMemo(() => {
    const items = blocks.map((b) => ({ id: b.id, label: navLabel(b) }))
    if (note.reading.length) items.push({ id: "deep-read-this", label: "Read this" })
    if (files.length) items.push({ id: "deep-files", label: "Files" })
    if (extras) items.push({ id: "deep-connected", label: extrasTitle })
    items.push({ id: "deep-my-view", label: "My view" })
    return items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, note.reading.length, files.length, !!extras, extrasTitle])

  return (
    <article className="deep-note space-y-5">
      <header className="space-y-2">
        <div className="text-[11px] uppercase tracking-wider text-text-label">{meta.filter(Boolean).join(" · ")}</div>
        <h2 className="text-[22px] font-semibold normal-case leading-tight text-text">{title}</h2>
        <div className="flex flex-wrap items-center gap-1.5">{badges}</div>
        {headerExtra}
      </header>

      <SectionNav key={note.title} items={nav} />

      {blocks.map((b) => {
        switch (b.kind) {
          case "short":
            return <ShortVersion key={b.id} id={b.id} md={b.s.md} />
          case "pair":
            return (
              <Section key={b.id} id={b.id} title={`${b.right.title} / ${b.wrong.title.charAt(0).toLowerCase()}${b.wrong.title.slice(1)}`}>
                <RightWrongColumns right={b.right.md} wrong={b.wrong.md} />
              </Section>
            )
          case "timeline":
            return (
              <Section key={b.id} id={b.id} title={b.s.title}>
                <Timeline md={b.s.md} />
              </Section>
            )
          default:
            return (
              <Section key={b.id} id={b.id} title={b.s.title}>
                {b.s.md ? <KnowledgeMarkdown md={b.s.md} /> : <p className="text-sm text-text-label">empty</p>}
              </Section>
            )
        }
      })}

      {note.reading.length > 0 && (
        <Section id="deep-read-this" title="Read this">
          <div className="grid gap-2">
            {note.reading.map((r, i) => (
              <FileCard key={i} item={r} />
            ))}
          </div>
        </Section>
      )}

      {files.length > 0 && (
        <Section id="deep-files" title="Files">
          <div className="space-y-3">
            {note.models.length > 0 && (
              <div className="grid gap-2">
                {note.models.map((m, i) => (
                  <FileCard key={i} item={m} />
                ))}
              </div>
            )}
            {note.sources.length > 0 && (
              <div>
                <div className="label mb-1.5">sources</div>
                <div className="grid gap-2">
                  {note.sources.map((s, i) => (
                    <FileCard key={i} item={s} />
                  ))}
                </div>
              </div>
            )}
          </div>
        </Section>
      )}

      {extras && (
        <Section id="deep-connected" title={extrasTitle}>
          <div className="space-y-4">{extras}</div>
        </Section>
      )}

      <section id="deep-my-view" data-deep-section="deep-my-view" aria-label="my view" className="border-t border-border pt-4">
        <h3 className="mb-2 text-[16px] font-semibold normal-case text-text">My view</h3>
        <div className="rounded-sm bg-bg px-4 py-3">
          {note.my_view_empty ? (
            <p className="text-[14px] text-text-label">Not written yet. Only your own views go here.</p>
          ) : (
            <KnowledgeMarkdown md={note.my_view_md} />
          )}
        </div>
      </section>
    </article>
  )
}

/** A `format: deep` topic. `extras` = sub-topics and connected topics from the v1 detail. */
export function DeepTopicBody({ t, extras }: { t: KnowledgeTopic; extras?: ReactNode }) {
  const { data } = useKnowledge()
  const onList = new Map((data.watchlist_links ?? []).map((w) => [w.ticker, w.on_watchlist]))
  const hyps = t.hypothesis_refs.length
  const models = t.models.length
  return (
    <DeepNoteBody
      note={t}
      meta={[
        t.archived ? "archived note" : "topic",
        t.parent_ref ? `hub: ${t.parent_ref.title}` : t.role === "hub" ? "key topic" : "",
        t.updated ? `updated ${fullDate(t.updated)}` : "",
        t.read_minutes ? `${t.read_minutes} min read` : "",
      ]}
      title={t.title}
      badges={
        <>
          {t.new && showNewMarkers(data) && <Badge className="border-info/40 bg-info/10 text-info">new</Badge>}
          {t.tickers.map((tk) => (
            <Badge
              key={tk}
              className={onList.get(tk) ? "font-semibold text-text" : undefined}
              title={onList.get(tk) ? "on your watchlist" : "not on your watchlist"}
            >
              {tk}
            </Badge>
          ))}
          {hyps > 0 && <Badge>{hyps} {hyps === 1 ? "hypothesis" : "hypotheses"}</Badge>}
          {models > 0 && <Badge>{models} {models === 1 ? "model" : "models"}</Badge>}
        </>
      }
      extras={extras}
    />
  )
}

const HYP_STATUS: Record<KnowledgeHypothesis["status"], string> = {
  proposed: "border-dashed border-warning text-warning",
  open: "border-info/50 text-info",
  supported: "border-success/60 text-success",
  weakened: "border-warning/60 text-warning",
  rejected: "border-danger/60 text-danger",
}

/** A `format: deep` hypothesis: status + "proposed by Claude" badges, estimate and kill criteria in the header. */
export function DeepHypothesisBody({ h, extras }: { h: KnowledgeHypothesis; extras?: ReactNode }) {
  const { data } = useKnowledge()
  return (
    <DeepNoteBody
      note={h}
      meta={[
        "hypothesis",
        h.id,
        h.updated ? `updated ${fullDate(h.updated)}` : "",
        h.read_minutes ? `${h.read_minutes} min read` : "",
      ]}
      title={
        <>
          <span className="mr-1.5 text-warning">{h.id}</span>
          {h.title}
        </>
      }
      badges={
        <>
          <Badge className={cn("font-medium", HYP_STATUS[h.status])}>{h.status}</Badge>
          {h.origin === "claude-proposed" && (
            <Badge className="border-dashed border-warning/70 bg-warning/5 text-warning">proposed by Claude</Badge>
          )}
          {h.new && showNewMarkers(data) && <Badge className="border-info/40 bg-info/10 text-info">new</Badge>}
          {h.tickers.map((tk) => (
            <Badge key={tk}>{tk}</Badge>
          ))}
          {h.models.length > 0 && (
            <Badge>
              {h.models.length} {h.models.length === 1 ? "model" : "models"}
            </Badge>
          )}
        </>
      }
      headerExtra={
        h.probability || h.kill_criteria.length ? (
          <div className="flex flex-wrap gap-x-8 gap-y-2 rounded-sm border border-border bg-bg/60 px-3 py-2 text-[13px]">
            {h.probability && (
              <div>
                <span className="text-text-secondary">Claude's estimate: </span>
                <span className="font-semibold text-text">{h.probability}</span>
              </div>
            )}
            {h.kill_criteria.length > 0 && (
              <div className="min-w-0">
                <div className="text-text-secondary">What would kill it</div>
                <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-text marker:text-text-label">
                  {h.kill_criteria.map((k, i) => (
                    <li key={i}>{k}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : null
      }
      extras={extras}
      extrasTitle="Linked topics"
    />
  )
}
