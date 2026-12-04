import { useEffect, useState, type ReactNode } from "react"
import { FileText, File as FileIcon, X } from "lucide-react"
import { InlineMd } from "@/components/ui/inline-markdown"
import { ChatMarkdown } from "@/components/chat/chat-markdown"
import { openInOs } from "@/lib/open-in-os"
import { ddmm } from "@/hooks/useProjectOverview"
import { knowledgeVisualUrl } from "@/hooks/useProjectKnowledge"
import type { KnowledgeHypothesis, KnowledgeNote, KnowledgeRef, KnowledgeSource, KnowledgeTopic } from "@/lib/types"
import { cn } from "@/lib/utils"
import { TopicLink, useKnowledge } from "./knowledge-context"
import { showNewMarkers } from "./graph-views"

/**
 * Detail box for the selected topic or hypothesis: takeaway, key points, key
 * visual, sources (opened from OneDrive via the OS), links, open questions and
 * David's own view at the bottom. `compact` = the pop-out's right-hand panel.
 */
export function TopicDetail({ compact = false }: { compact?: boolean }) {
  const { note } = useKnowledge()
  if (!note) {
    return <p className="text-sm text-text-secondary">Select a topic on the map.</p>
  }
  return note.kind === "hypothesis" ? (
    <HypothesisDetail h={note} compact={compact} />
  ) : (
    <TopicBody t={note} compact={compact} />
  )
}

function Label({ children }: { children: ReactNode }) {
  return <div className="label mb-1.5">{children}</div>
}

function Meta({ note }: { note: KnowledgeNote }) {
  const { data } = useKnowledge()
  const parts: string[] = []
  if (note.kind === "topic") {
    parts.push(note.archived ? "archived note" : "topic", note.archived ? "" : note.role)
  } else {
    parts.push("hypothesis", note.id)
  }
  if (note.updated) parts.push(`updated ${ddmm(note.updated)}`)
  const crossLinks =
    note.kind === "topic" ? note.related_refs.filter((r) => r.project_id !== data.project_id).length : 0
  if (crossLinks) parts.push(`links to another project`)
  return (
    <span className="shrink-0 font-mono text-xs text-text-label">{parts.filter(Boolean).join(" · ")}</span>
  )
}

function Header({ note, badges }: { note: KnowledgeNote; badges?: ReactNode }) {
  const { data } = useKnowledge()
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold normal-case text-text">
          {note.kind === "hypothesis" && <span className="mr-1.5 text-warning">{note.id}</span>}
          {note.title}
        </h2>
        {badges}
        {note.new && showNewMarkers(data) && (
          <span className="rounded-full bg-info/10 px-1.5 py-0.5 text-[10px] font-medium text-info">new</span>
        )}
      </div>
      <Meta note={note} />
    </div>
  )
}

function Bullets({ items, className }: { items: string[]; className?: string }) {
  return (
    <ul className={cn("space-y-1.5 text-sm text-text", className)}>
      {items.map((k, i) => (
        <li key={i} className="flex gap-2">
          <span className="select-none text-text-label">•</span>
          <span>
            <InlineMd text={k} />
          </span>
        </li>
      ))}
    </ul>
  )
}

function TopicBody({ t, compact }: { t: KnowledgeTopic; compact: boolean }) {
  const { data } = useKnowledge()
  const visual = t.key_visual && t.key_visual_exists ? knowledgeVisualUrl(data.project_id, t.key_visual) : null
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Header
          note={t}
          badges={
            t.archived ? (
              <span className="rounded-full border border-border px-1.5 py-0.5 text-[10px] text-text-label">
                archived · reading material
              </span>
            ) : null
          }
        />
        {t.takeaway && (
          <p className="text-sm text-text-secondary">
            <InlineMd text={t.takeaway} />
          </p>
        )}
      </div>

      <div className={cn("grid gap-5", !compact && visual && "lg:grid-cols-2")}>
        <div>
          <Label>key points</Label>
          {t.key_points.length ? <Bullets items={t.key_points} /> : <p className="text-sm text-text-label">none yet</p>}
        </div>
        {visual && (
          <div>
            <Label>key visual</Label>
            <KeyVisual src={visual} alt={`${t.title}: key visual`} />
          </div>
        )}
        {t.key_visual && !t.key_visual_exists && (
          <p className="text-xs text-warning">key visual not found: {t.key_visual}</p>
        )}
      </div>

      {t.details_md && (
        <div>
          <Label>details</Label>
          <div className="text-sm text-text-secondary">
            <ChatMarkdown text={t.details_md} />
          </div>
        </div>
      )}

      {t.open_questions.length > 0 && (
        <div>
          <Label>open questions</Label>
          <Bullets items={t.open_questions} className="text-text-secondary" />
        </div>
      )}

      <Connected
        compact={compact}
        groups={[
          ["sub-topics", t.children],
          ["part of", t.parent_ref ? [t.parent_ref] : []],
          ["related", t.related_refs],
          ["hypotheses", t.hypothesis_refs],
        ]}
      />
      <Tickers tickers={t.tickers} />
      <Sources sources={t.sources} />

      <MyView note={t} />
    </div>
  )
}

const HYP_STATUS: Record<KnowledgeHypothesis["status"], string> = {
  proposed: "border-dashed border-warning text-warning",
  open: "border-info/50 text-info",
  supported: "border-success/60 text-success",
  weakened: "border-warning/60 text-warning",
  rejected: "border-danger/60 text-danger",
}

function HypothesisDetail({ h, compact }: { h: KnowledgeHypothesis; compact: boolean }) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Header
          note={h}
          badges={
            <>
              <span className={cn("rounded-full border px-1.5 py-0.5 text-[10px] font-medium", HYP_STATUS[h.status])}>
                {h.status}
              </span>
              {h.origin === "claude-proposed" && (
                <span className="rounded-full border border-dashed border-warning/70 bg-warning/5 px-1.5 py-0.5 text-[10px] text-warning">
                  proposed by Claude
                </span>
              )}
            </>
          }
        />
        {h.intro && (
          <p className="text-sm text-text-secondary">
            <InlineMd text={h.intro} />
          </p>
        )}
      </div>

      {h.statement_md && (
        <div>
          <Label>statement</Label>
          <div className="text-sm text-text">
            <ChatMarkdown text={h.statement_md} />
          </div>
        </div>
      )}

      <div className={cn("grid gap-5", !compact && "lg:grid-cols-2")}>
        <div>
          <Label>evidence for</Label>
          {h.evidence_for.length ? <Bullets items={h.evidence_for} /> : <p className="text-sm text-text-label">none yet</p>}
        </div>
        <div>
          <Label>evidence against</Label>
          {h.evidence_against.length ? (
            <Bullets items={h.evidence_against} />
          ) : (
            <p className="text-sm text-text-label">none yet</p>
          )}
        </div>
      </div>

      {h.confirm_refute_md && (
        <div>
          <Label>what would confirm or refute it</Label>
          <div className="text-sm text-text-secondary">
            <ChatMarkdown text={h.confirm_refute_md} />
          </div>
        </div>
      )}

      <Connected compact={compact} groups={[["linked topics", h.link_refs]]} />
      <Tickers tickers={h.tickers} />
      <Sources sources={h.sources} />
      <MyView note={h} />
    </div>
  )
}

function Sources({ sources }: { sources: KnowledgeSource[] }) {
  if (!sources.length) return null
  return (
    <div>
      <Label>sources · click opens the file from OneDrive</Label>
      <ul className="space-y-1">
        {sources.map((s) => {
          const Icon = s.name.toLowerCase().endsWith(".md") ? FileText : FileIcon
          return (
            <li key={s.path}>
              <button
                type="button"
                onClick={() => void openInOs(s.path)}
                title={s.path}
                className={cn(
                  "group inline-flex max-w-full items-start gap-2 text-left text-sm",
                  s.exists ? "text-accent hover:underline" : "text-text-label line-through",
                )}
              >
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-label" />
                <span className="min-w-0">
                  <span>{s.label}</span>
                  <span className="ml-2 font-code text-[10px] text-text-label no-underline">{s.name}</span>
                  {!s.exists && <span className="ml-2 text-[10px] text-warning">file not found</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Topics connected to this one, each with its one-line takeaway, so the box explains the neighbourhood. */
function Connected({ groups, compact }: { groups: [string, KnowledgeRef[]][]; compact: boolean }) {
  const { data } = useKnowledge()
  const nonEmpty = groups.filter(([, refs]) => refs.length)
  if (!nonEmpty.length) return null
  const summary = (r: KnowledgeRef): string | null => {
    if (r.project_id !== data.project_id) return null
    if (r.kind === "hypothesis") {
      const h = data.hypotheses.find((x) => x.title === r.title)
      return h ? `${h.status}${h.proposed ? " · proposed by Claude" : ""}` : null
    }
    return data.topics.find((x) => x.title === r.title)?.takeaway ?? null
  }
  return (
    <div className="space-y-3">
      {nonEmpty.map(([name, refs]) => (
        <div key={name}>
          <Label>{name}</Label>
          <ul className={cn("grid gap-2", !compact && "md:grid-cols-2")}>
            {refs.map((r) => {
              const s = summary(r)
              return (
                <li key={r.title} className="rounded-sm border border-border bg-bg/50 px-3 py-2">
                  <TopicLink
                    refTo={r}
                    label={r.kind === "hypothesis" && r.id ? `${r.id} · ${r.title}` : r.title}
                    className={cn("text-sm font-medium no-underline hover:underline", r.kind === "hypothesis" ? "text-warning" : "text-text")}
                  />
                  {s && (
                    <p className="mt-0.5 text-xs leading-snug text-text-secondary">
                      <InlineMd text={s} />
                    </p>
                  )}
                  {r.project_id !== data.project_id && (
                    <p className="mt-0.5 text-xs text-text-label">in another project</p>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** Tickers named in the note, as plain text (on the watchlist = darker). */
function Tickers({ tickers }: { tickers: string[] }) {
  const { data } = useKnowledge()
  if (!tickers.length) return null
  const onList = new Map((data.watchlist_links ?? []).map((w) => [w.ticker, w.on_watchlist]))
  return (
    <p className="text-sm text-text-secondary">
      <span className="text-text-label">Tickers mentioned: </span>
      {tickers.map((tk, i) => (
        <span key={tk}>
          <span
            className={onList.get(tk) ? "font-semibold text-text" : "text-text-label"}
            title={onList.get(tk) ? "on your watchlist" : "not on your watchlist"}
          >
            {tk}
          </span>
          {i < tickers.length - 1 && ", "}
        </span>
      ))}
    </p>
  )
}

function MyView({ note }: { note: KnowledgeNote }) {
  return (
    <div className="rounded-sm border border-border bg-bg px-3 py-2.5">
      <Label>my view</Label>
      {note.my_view_empty ? (
        <p className="text-sm text-text-label">Not written yet. Only your own views go here.</p>
      ) : (
        <div className="text-sm text-text">
          <ChatMarkdown text={note.my_view_md} />
        </div>
      )}
    </div>
  )
}

function KeyVisual({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])
  if (failed) return <p className="text-xs text-warning">could not load the key visual</p>
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="block w-full overflow-hidden rounded-sm border border-border bg-white"
        title="click to enlarge"
      >
        <img src={src} alt={alt} className="h-auto w-full" onError={() => setFailed(true)} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={alt}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-8"
          onClick={() => setOpen(false)}
        >
          <button
            type="button"
            className="absolute right-4 top-4 rounded-full bg-bg-panel p-1.5 text-text"
            onClick={() => setOpen(false)}
            aria-label="close"
          >
            <X className="h-4 w-4" />
          </button>
          <img src={src} alt={alt} className="max-h-full max-w-full rounded bg-white" />
        </div>
      )}
    </>
  )
}
