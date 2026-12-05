import { useState, type ReactNode } from "react"
import { ChevronRight, FileText, File as FileIcon } from "lucide-react"
import { InlineMd } from "@/components/ui/inline-markdown"
import { ChatMarkdown } from "@/components/chat/chat-markdown"
import { openInOs } from "@/lib/open-in-os"
import { ddmm } from "@/hooks/useProjectOverview"
import { knowledgeVisualUrl } from "@/hooks/useProjectKnowledge"
import type { KnowledgeHypothesis, KnowledgeNote, KnowledgeRef, KnowledgeSource, KnowledgeTopic } from "@/lib/types"
import { cn } from "@/lib/utils"
import { TopicLink, useKnowledge } from "./knowledge-context"
import { showNewMarkers } from "./graph-views"
import { ZoomImage } from "./zoom-image"
import { DeepHypothesisBody, DeepTopicBody } from "./deep/deep-topic-body"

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
  if (note.format === "deep") {
    return note.kind === "hypothesis" ? (
      <DeepHypothesisBody
        h={note}
        extras={note.link_refs.length ? <Connected compact={compact} groups={[["linked topics", note.link_refs]]} /> : null}
      />
    ) : (
      <DeepTopicBody t={note} extras={<DeepTopicExtras t={note} compact={compact} />} />
    )
  }
  return note.kind === "hypothesis" ? (
    <HypothesisDetail h={note} compact={compact} />
  ) : (
    <TopicBody t={note} compact={compact} />
  )
}

/** Sub-topics and connected topics of a deep topic (same blocks as the v1 detail), or null. */
function DeepTopicExtras({ t, compact }: { t: KnowledgeTopic; compact: boolean }) {
  const any = t.children.length || t.parent_ref || t.related_refs.length || t.hypothesis_refs.length
  if (!any) return null
  return (
    <>
      <SubTopics key={t.title} refs={t.children} />
      <Connected
        compact={compact}
        groups={[
          ["part of", t.parent_ref ? [t.parent_ref] : []],
          ["related", t.related_refs],
          ["hypotheses", t.hypothesis_refs],
        ]}
      />
    </>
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

      <SubTopics key={t.title} refs={t.children} />
      <Connected
        compact={compact}
        groups={[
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
          if (s.url) {
            return (
              <li key={s.url}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex max-w-full items-start gap-2 text-left text-sm text-accent hover:underline"
                >
                  <FileIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-label" />
                  <span className="min-w-0">
                    <span>{s.label}</span>
                    <span className="ml-2 font-code text-[10px] text-text-label no-underline">{s.name}</span>
                  </span>
                </a>
              </li>
            )
          }
          return (
            <li key={s.path}>
              <button
                type="button"
                onClick={() => s.path && void openInOs(s.path)}
                title={s.path ?? undefined}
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

/**
 * Sub-topics as drop-downs: closed they show title + takeaway, open they show
 * the whole note (key points, key visual, details, open questions, my view),
 * so a hub can be read in one place without clicking through.
 */
function SubTopics({ refs }: { refs: KnowledgeRef[] }) {
  const { data } = useKnowledge()
  const topics = refs
    .map((r) => (r.project_id === data.project_id ? data.topics.find((x) => x.title === r.title) : undefined))
    .filter((t): t is KnowledgeTopic => !!t)
  const [open, setOpen] = useState<Set<string>>(new Set())
  if (!topics.length) return null
  const allOpen = open.size === topics.length
  const toggle = (title: string) =>
    setOpen((o) => {
      const n = new Set(o)
      if (n.has(title)) n.delete(title)
      else n.add(title)
      return n
    })
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <div className="label">sub-topics</div>
        <button
          type="button"
          onClick={() => setOpen(allOpen ? new Set() : new Set(topics.map((t) => t.title)))}
          className="font-mono text-[11px] text-text-label hover:text-accent"
        >
          {allOpen ? "collapse all" : "expand all"}
        </button>
      </div>
      <ul className="space-y-2">
        {topics.map((t) => (
          <SubTopicItem key={t.title} t={t} open={open.has(t.title)} onToggle={() => toggle(t.title)} />
        ))}
      </ul>
    </div>
  )
}

function SubTopicItem({ t, open, onToggle }: { t: KnowledgeTopic; open: boolean; onToggle: () => void }) {
  const { data } = useKnowledge()
  const visual = t.key_visual && t.key_visual_exists ? knowledgeVisualUrl(data.project_id, t.key_visual) : null
  return (
    <li className="rounded-sm border border-border bg-bg/50">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-start gap-2 px-3 py-2 text-left"
      >
        <ChevronRight
          className={cn("mt-0.5 h-4 w-4 shrink-0 text-text-label transition-transform", open && "rotate-90")}
        />
        <span className="min-w-0">
          <span className="block text-sm font-medium text-text">{t.title}</span>
          {t.takeaway && (
            <span className="mt-0.5 block text-xs leading-snug text-text-secondary">
              <InlineMd text={t.takeaway} />
            </span>
          )}
        </span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-border px-3 pb-3 pl-9 pt-2.5">
          {t.key_points.length > 0 && (
            <div>
              <Label>key points</Label>
              <Bullets items={t.key_points} />
            </div>
          )}
          {visual && (
            <div>
              <Label>key visual</Label>
              <KeyVisual src={visual} alt={`${t.title}: key visual`} />
            </div>
          )}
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
          {!t.my_view_empty && (
            <div>
              <Label>my view</Label>
              <div className="text-sm text-text">
                <ChatMarkdown text={t.my_view_md} />
              </div>
            </div>
          )}
          <TopicLink
            refTo={{ title: t.title, project_id: data.project_id }}
            label="open this topic →"
            className="font-mono text-[11px] text-accent no-underline hover:underline"
          />
        </div>
      )}
    </li>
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
  return <ZoomImage src={src} alt={alt} />
}
