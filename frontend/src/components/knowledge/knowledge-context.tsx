import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react"
import { WikilinkRendererProvider } from "@/components/ui/inline-markdown"
import { findNote, useTopicSelection } from "@/hooks/useProjectKnowledge"
import type { KnowledgeNote, KnowledgeRef, ProjectKnowledge } from "@/lib/types"
import { cn } from "@/lib/utils"

interface KnowledgeCtx {
  data: ProjectKnowledge
  mode: "page" | "popout"
  /** The selected note (URL `?topic=`, else the default selection). */
  note: KnowledgeNote | null
  /** Select a note by reference (navigates across projects). */
  select: (ref: Pick<KnowledgeRef, "title" | "project_id">) => void
  /** Resolve a `[[Title]]` target to a reference (this project first, then any ref in the data). */
  resolve: (title: string) => KnowledgeRef | null
}

const Ctx = createContext<KnowledgeCtx | null>(null)

/** The knowledge context, or null outside `<KnowledgeProvider>` (e.g. the ideas hub). */
export function useOptionalKnowledge(): KnowledgeCtx | null {
  return useContext(Ctx)
}

export function useKnowledge(): KnowledgeCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error("useKnowledge outside <KnowledgeProvider>")
  return c
}

/** Every reference the payload carries, so cross-project [[links]] in text resolve too. */
function refIndex(data: ProjectKnowledge): Map<string, KnowledgeRef> {
  const m = new Map<string, KnowledgeRef>()
  const add = (r: KnowledgeRef | null | undefined) => {
    if (r && !m.has(r.title.toLowerCase())) m.set(r.title.toLowerCase(), r)
  }
  for (const t of data.topics) {
    add({ title: t.title, kind: "topic", project_id: t.project_id, id: null, archived: t.archived })
  }
  for (const h of data.hypotheses) {
    const r: KnowledgeRef = { title: h.title, kind: "hypothesis", project_id: h.project_id, id: h.id, archived: false }
    add(r)
    if (h.id && !m.has(h.id.toLowerCase())) m.set(h.id.toLowerCase(), r)
  }
  for (const t of data.topics) {
    add(t.parent_ref)
    t.related_refs.forEach(add)
  }
  for (const h of data.hypotheses) h.link_refs.forEach(add)
  for (const n of data.where_we_stand.next) add(n.topic_ref)
  return m
}

export function KnowledgeProvider({
  data,
  mode,
  children,
}: {
  data: ProjectKnowledge
  mode: "page" | "popout"
  children: ReactNode
}) {
  const { selected, select } = useTopicSelection(data.project_id, mode)
  const index = useMemo(() => refIndex(data), [data])
  const note = findNote(data, selected) ?? findNote(data, data.default_topic)
  const resolve = useCallback((title: string) => index.get(title.trim().toLowerCase()) ?? null, [index])

  const value = useMemo(() => ({ data, mode, note, select, resolve }), [data, mode, note, select, resolve])

  // [[Topic]] anywhere inside the knowledge section selects that topic.
  const render = useCallback(
    (target: string, label: string, key: number) => {
      const ref = resolve(target.split(/[#^|]/)[0])
      if (!ref) {
        return (
          <span key={key} className="text-text-secondary" title="not in the knowledge base">
            {label}
          </span>
        )
      }
      return <TopicLink key={key} refTo={ref} label={label} />
    },
    [resolve],
  )

  return (
    <Ctx.Provider value={value}>
      <WikilinkRendererProvider render={render}>{children}</WikilinkRendererProvider>
    </Ctx.Provider>
  )
}

/** Inline link that selects a topic (or navigates to the other project's page). */
export function TopicLink({
  refTo,
  label,
  className,
}: {
  refTo: Pick<KnowledgeRef, "title" | "project_id">
  label?: ReactNode
  className?: string
}) {
  const { select, data } = useKnowledge()
  const cross = refTo.project_id !== data.project_id
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        select(refTo)
      }}
      title={cross ? "opens in the other project" : undefined}
      className={cn(
        "inline text-left text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent",
        className,
      )}
    >
      {label ?? refTo.title}
      {cross && <span className="ml-1 text-[10px] text-text-label no-underline">↗</span>}
    </button>
  )
}
