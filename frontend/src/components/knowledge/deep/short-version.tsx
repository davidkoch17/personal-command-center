import { KnowledgeMarkdown } from "./knowledge-markdown"

/** `## Short version`: always open, tinted accent box. */
export function ShortVersion({ id, md }: { id: string; md: string }) {
  return (
    <section
      id={id}
      data-deep-section={id}
      aria-label="short version"
      className="rounded-sm border-l-[3px] border-accent bg-accent-soft/60 px-4 py-3"
    >
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-accent">Short version</div>
      <KnowledgeMarkdown md={md} className="text-[15px] leading-[1.6]" />
    </section>
  )
}
