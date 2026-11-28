import { useEffect, useState } from "react"
import { ChevronDown, ChevronRight, Plus } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ChatMarkdown } from "@/components/chat/chat-markdown"
import { ddmm, obsidianUrl, useProjectOverviews } from "@/hooks/useProjectOverview"
import { setSeenHandover, useAddHandover, useProjectHandover, type HandoverEntry } from "@/hooks/useHandover"

const SHOWN = 3

/**
 * The project's `_handover.md`: newest entries (expandable) plus "add note",
 * which inserts one entry on top of the file. Opening the page marks the
 * newest entry as seen (clears the "new handover" badge on /projects).
 */
export function HandoverSection({ id, name }: { id: string; name: string }) {
  const { data, isLoading } = useProjectHandover(id)
  const [showAll, setShowAll] = useState(false)
  const [adding, setAdding] = useState(false)
  const entries = data?.entries ?? []
  const newest = entries[0]?.key

  useEffect(() => {
    if (newest) setSeenHandover(id, newest)
  }, [id, newest])

  const visible = showAll ? entries : entries.slice(0, SHOWN)

  return (
    <Panel
      title="handover"
      statusDotColor={entries.length ? "accent" : "muted"}
      meta={
        data?.vault_path ? (
          <a href={obsidianUrl(data.vault_path)} className="hover:text-text">
            _handover.md
          </a>
        ) : undefined
      }
    >
      {isLoading ? (
        <Skeleton className="h-20" />
      ) : (
        <div className="space-y-3">
          {entries.length === 0 ? (
            <EmptyState message="no handover entries yet" />
          ) : (
            <ul className="divide-y divide-border">
              {visible.map((e, i) => (
                <EntryRow key={e.key + i} entry={e} defaultOpen={i === 0} />
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!adding && (
              <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
                <Plus className="h-3.5 w-3.5" /> add note
              </Button>
            )}
            {entries.length > SHOWN && (
              <Button variant="ghost" size="sm" onClick={() => setShowAll((s) => !s)}>
                {showAll ? "show newest only" : `show all ${entries.length}`}
              </Button>
            )}
          </div>
          {adding && <AddNote id={id} ownName={name} onDone={() => setAdding(false)} />}
        </div>
      )}
    </Panel>
  )
}

function EntryRow({ entry, defaultOpen }: { entry: HandoverEntry; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <li className="py-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-start gap-1.5 text-left"
      >
        {open ? (
          <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" />
        ) : (
          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2 text-sm text-text">
            <span className="font-mono text-xs text-text-label">{ddmm(entry.date)}</span>
            <span>
              {entry.from ?? "?"}
              {entry.to && <span className="text-text-secondary"> → {entry.to}</span>}
            </span>
            {entry.topic && <span className="text-text-secondary">· {entry.topic}</span>}
          </span>
        </span>
      </button>
      {open && entry.body && (
        <div className="ml-6 mt-1.5 text-sm text-text-secondary">
          <ChatMarkdown text={entry.body} />
        </div>
      )}
    </li>
  )
}

function AddNote({ id, ownName, onDone }: { id: string; ownName: string; onDone: () => void }) {
  const add = useAddHandover(id)
  const projects = useProjectOverviews()
  const names = [...new Set([ownName, ...(projects.data ?? []).map((c) => c.name)])]
  const [to, setTo] = useState(ownName)
  const [topic, setTopic] = useState("")
  const [text, setText] = useState("")

  function save() {
    add.mutate({ text, to, topic: topic.trim() || "note" }, { onSuccess: onDone })
  }

  return (
    <div className="space-y-2 rounded bg-bg p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <span className="label">to</span>
          <Select value={to} onValueChange={setTo}>
            <SelectTrigger className="h-8" aria-label="addressed to">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {names.map((n) => (
                <SelectItem key={n} value={n}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <span className="label">topic</span>
          <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="note" className="h-8" />
        </div>
      </div>
      <Textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="what was done, what is open, what the other side needs to do"
        aria-label="handover note"
      />
      <p className="text-xs text-text-label">
        Added on top of <code className="font-mono">_handover.md</code> as "David → {to}". No IBANs, ID or account numbers.
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onDone} disabled={add.isPending}>
          cancel
        </Button>
        <Button size="sm" onClick={save} disabled={!text.trim() || add.isPending}>
          add note
        </Button>
      </div>
    </div>
  )
}
