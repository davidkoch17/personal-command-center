import { useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { InlineMd } from "@/components/ui/inline-markdown"
import { cn } from "@/lib/utils"
import { TopicLink, useKnowledge } from "./knowledge-context"

/**
 * Right-hand column next to the map: an accordion of the six latest topics
 * (click = expand the first key points and select it), the collapsed archive,
 * then "watchlist links" (equity research) or "reading now" (learning).
 */
export function LatestTopics() {
  const { data, note, select } = useKnowledge()
  const selectedTitle = note?.title ?? null
  const [archiveOpen, setArchiveOpen] = useState(false)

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
                  onClick={() => select(l)}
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
                  {l.new && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-info" title="new since last update" />}
                </button>
                {open && l.key_points.length > 0 && (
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

      {data.watchlist_links && <WatchlistLinks />}
      {data.reading_now && <ReadingNow />}
    </div>
  )
}

const WATCHLIST_PREVIEW = 8

function WatchlistLinks() {
  const { data } = useKnowledge()
  const [all, setAll] = useState(false)
  const links = data.watchlist_links ?? []
  if (!links.length) return null
  const shown = all ? links : links.slice(0, WATCHLIST_PREVIEW)
  return (
    <div>
      <div className="label mb-1.5">watchlist links</div>
      <ul className="space-y-1.5 text-sm">
        {shown.map((w) => (
          <li key={w.ticker} className={cn("leading-snug", !w.on_watchlist && "opacity-60")}>
            <button
              type="button"
              onClick={() => window.open(`/workspace/watchlist/${encodeURIComponent(w.ticker)}`, "_blank")}
              className={cn("mr-1.5 font-semibold hover:underline", w.on_watchlist ? "text-text" : "text-text-label")}
              title="open the watchlist page"
            >
              {w.ticker}
            </button>
            {w.topics.map((t) => (
              <span key={t} className="text-text-secondary">
                <span className="text-text-label"> · </span>
                <TopicLink refTo={{ title: t, project_id: data.project_id }} className="text-text-secondary no-underline hover:text-accent" />
              </span>
            ))}
            {w.hypotheses.map((h) => (
              <span key={h.id}>
                <span className="text-text-label"> · </span>
                <TopicLink
                  refTo={{ title: h.title, project_id: data.project_id }}
                  label={h.id}
                  className="text-warning no-underline hover:underline"
                />
              </span>
            ))}
            {!w.on_watchlist && <span className="ml-1.5 text-[11px] text-text-label">not on watchlist</span>}
          </li>
        ))}
      </ul>
      {links.length > WATCHLIST_PREVIEW && (
        <button type="button" onClick={() => setAll((a) => !a)} className="mt-1.5 text-xs text-text-label hover:text-accent">
          {all ? "show fewer" : `show all ${links.length} tickers`}
        </button>
      )}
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
