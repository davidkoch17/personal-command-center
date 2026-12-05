import { useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { InlineMd } from "@/components/ui/inline-markdown"
import { cn } from "@/lib/utils"
import { TopicLink, useKnowledge } from "./knowledge-context"
import { showNewMarkers } from "./graph-views"

/** id of the topic detail box on the project page (scroll target). */
export const TOPIC_DETAIL_ID = "knowledge-topic-detail"

/** Smooth-scroll the page to the topic detail box (after the selection has rendered). */
export function scrollToTopicDetail() {
  requestAnimationFrame(() =>
    document.getElementById(TOPIC_DETAIL_ID)?.scrollIntoView({ behavior: "smooth", block: "start" }),
  )
}

/**
 * Right-hand column next to the map: an accordion of the six latest topics
 * (click = select it, expand its first key points — or, for a deep note, its
 * short version — and scroll to the detail box), the collapsed archive,
 * then "reading now" (learning). Tickers live in the topic text, not here.
 */
export function LatestTopics() {
  const { data, note, select } = useKnowledge()
  const selectedTitle = note?.title ?? null
  const [archiveOpen, setArchiveOpen] = useState(false)
  const showNew = showNewMarkers(data)

  return (
    <div className="space-y-5">
      <div>
        <div className="label mb-1.5">latest topics</div>
        <ul className="divide-y divide-border border-t border-border">
          {data.latest.map((l) => {
            const open = l.title === selectedTitle
            return (
              <li key={l.title}>
                <button
                  type="button"
                  onClick={() => {
                    select(l)
                    scrollToTopicDetail()
                  }}
                  aria-expanded={open}
                  className="flex w-full items-center gap-1.5 py-2 text-left text-sm font-medium text-text hover:text-accent"
                >
                  {open ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-label" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-label" />
                  )}
                  {l.kind === "hypothesis" && l.id && <span className="text-warning">{l.id}</span>}
                  <span className="min-w-0 flex-1 truncate">{l.title}</span>
                  {showNew && l.new && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-info" title="new since last update" />}
                </button>
                {open && l.format === "deep" && (
                  <div className="space-y-1.5 pb-2.5 pl-6 text-sm leading-snug text-text-secondary">
                    {l.summary && (
                      <p>
                        <InlineMd text={l.summary} />
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        select(l)
                        scrollToTopicDetail()
                      }}
                      className="font-mono text-[11px] text-accent hover:underline"
                    >
                      read full page ↓
                    </button>
                  </div>
                )}
                {open && l.format !== "deep" && l.key_points.length > 0 && (
                  <ul className="space-y-1 pb-2.5 pl-6 text-sm text-text-secondary">
                    {l.key_points.map((k, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="select-none text-text-label">•</span>
                        <span>
                          <InlineMd text={k} />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
        {data.archive.length > 0 && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => setArchiveOpen((o) => !o)}
              aria-expanded={archiveOpen}
              className="flex items-center gap-1.5 text-xs text-text-label hover:text-text-secondary"
            >
              {archiveOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              archive · {data.archive.length}
            </button>
            {archiveOpen && (
              <ul className="mt-1 space-y-1 pl-4 text-sm">
                {data.archive.map((a) => (
                  <li key={a.title}>
                    <button
                      type="button"
                      onClick={() => select(a)}
                      className={cn("text-left text-text-secondary hover:text-accent", a.title === selectedTitle && "font-medium text-text")}
                    >
                      {a.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {data.reading_now && <ReadingNow />}
    </div>
  )
}

function ReadingNow() {
  const { data } = useKnowledge()
  const items = data.reading_now ?? []
  return (
    <div>
      <div className="label mb-1.5">reading now</div>
      {items.length === 0 ? (
        <p className="text-sm text-text-label">nothing in "Reading now"</p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {items.map((r) => (
            <li key={r.title}>
              <span className="font-semibold text-text">{r.title}</span>
              {r.author && <span className="text-text-label"> · {r.author}</span>}
              {r.topics.map((t) => (
                <span key={t}>
                  <span className="text-text-label"> · </span>
                  <TopicLink refTo={{ title: t, project_id: data.project_id }} className="no-underline hover:underline" />
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
