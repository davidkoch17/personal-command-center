import { Children, isValidElement, type ReactNode } from "react"
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { knowledgeVisualUrl } from "@/hooks/useProjectKnowledge"
import { cn } from "@/lib/utils"
import { TopicLink, useOptionalKnowledge } from "../knowledge-context"
import { ZoomImage } from "../zoom-image"
import { ChartBlock } from "./chart-block"
import { ScenarioBlock } from "./scenario-block"
import { useMdSource } from "./md-source"

/**
 * Markdown renderer for knowledge notes (v2 deep notes): GitHub-flavoured
 * markdown with tables (check pills, direction arrows, horizontal scroll),
 * ```chart / ```scenario blocks, images from `3 - Knowledge/`, web links (open
 * in a new browser tab) and `[[wikilinks]]` (select the topic). Separate from
 * ChatMarkdown on purpose: the chat keeps its own renderer.
 */
export function KnowledgeMarkdown({ md, className }: { md: string; className?: string }) {
  return (
    <div className={cn("knowledge-md space-y-3 text-[14px] leading-[1.55] text-text", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS} urlTransform={urlTransform}>
        {preprocessWikilinks(md)}
      </ReactMarkdown>
    </div>
  )
}

const WIKI_SCHEME = "wikilink:"

/** `[[Target|Label]]` / `[[Target#Heading]]` → `[Label](wikilink:Target)` (outside code). */
export function preprocessWikilinks(md: string): string {
  const parts = md.split(/(```[\s\S]*?```|`[^`\n]*`)/g)
  return parts
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(/\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_m, target: string, label?: string) => {
            const t = target.trim()
            const l = (label ?? t).trim().replace(/[[\]]/g, "")
            return `[${l}](${WIKI_SCHEME}${encodeURIComponent(t)})`
          }),
    )
    .join("")
}

function urlTransform(url: string): string {
  if (url.startsWith(WIKI_SCHEME)) return url
  return defaultUrlTransform(url)
}

/** Plain text of rendered children (for detecting pills, arrows, dates). */
export function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ""
}

/** Remove a leading marker (e.g. "✓ ") from the first text child, keeping the rest of the formatting. */
function stripLead(children: ReactNode, marker: RegExp): ReactNode {
  let done = false
  return Children.map(children, (c) => {
    if (done) return c
    if (typeof c === "string") {
      if (!c.trim()) return c
      done = true
      return c.replace(marker, "")
    }
    done = true
    return c
  })
}

const PILL: { re: RegExp; cls: string; empty: string }[] = [
  { re: /^\s*[✓✔]\s*/, cls: "bg-success/10 text-success", empty: "checked" },
  { re: /^\s*~\s+/, cls: "bg-warning/15 text-warning", empty: "partly" },
  { re: /^\s*[✗✘]\s*/, cls: "bg-danger/10 text-danger", empty: "not supported" },
]
const ARROW: { re: RegExp; cls: string }[] = [
  { re: /^\s*▲/, cls: "text-success" },
  { re: /^\s*▼/, cls: "text-danger" },
  { re: /^\s*●/, cls: "text-text-label" },
]

/** Table cell content: check pills (✓ / ~ / ✗) and direction arrows (▲ / ▼ / ●). */
function Cell({ children }: { children: ReactNode }) {
  const text = textOf(children)
  for (const p of PILL) {
    if (p.re.test(text)) {
      const rest = stripLead(children, p.re)
      return (
        <span className={cn("inline-block rounded-full px-2 py-0.5 text-[12px] leading-snug", p.cls)}>
          {textOf(rest).trim() ? rest : p.empty}
        </span>
      )
    }
  }
  for (const a of ARROW) {
    if (a.re.test(text)) return <span className={cn("font-medium", a.cls)}>{children}</span>
  }
  return <>{children}</>
}

function WikiLink({ target, children }: { target: string; children: ReactNode }) {
  const k = useOptionalKnowledge()
  const src = useMdSource()
  if (!k && src?.renderWikilink) return <>{src.renderWikilink(target, children)}</>
  const ref = k?.resolve(target) ?? null
  if (!ref) {
    return (
      <span className="text-text-secondary" title="not in the knowledge base">
        {children}
      </span>
    )
  }
  return <TopicLink refTo={ref} label={children} />
}

function KnowledgeImage({ src, alt }: { src?: string; alt?: string }) {
  const k = useOptionalKnowledge()
  const source = useMdSource()
  if (!src) return null
  const rel = src.replace(/^\.\//, "")
  const url = /^(https?:|data:)/i.test(src)
    ? src
    : source
      ? source.visualUrl(rel)
      : knowledgeVisualUrl(k?.data.project_id ?? "", rel)
  return (
    <span className="my-2 block">
      <ZoomImage src={url} alt={alt || src} />
    </span>
  )
}

const COMPONENTS: Components = {
  p: ({ children }) => <p>{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-text">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  ul: ({ children }) => <ul className="list-disc space-y-1.5 pl-5 marker:text-text-label">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal space-y-1.5 pl-5 marker:text-text-label">{children}</ol>,
  li: ({ children }) => <li className="pl-0.5">{children}</li>,
  h3: ({ children }) => <h4 className="pt-1 text-[14px] font-semibold text-text">{children}</h4>,
  h4: ({ children }) => <h5 className="text-[13px] font-semibold text-text-secondary">{children}</h5>,
  hr: () => <hr className="border-border" />,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-accent/40 pl-3 text-text-secondary">{children}</blockquote>
  ),
  a: ({ href, children }) => {
    if (href?.startsWith(WIKI_SCHEME)) {
      return <WikiLink target={decodeURIComponent(href.slice(WIKI_SCHEME.length))}>{children}</WikiLink>
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        className="text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent"
      >
        {children}
      </a>
    )
  },
  img: ({ src, alt }) => <KnowledgeImage src={src} alt={alt} />,
  table: ({ children }) => (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full border-collapse text-[13px] leading-snug">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-border">{children}</thead>,
  tr: ({ children }) => <tr className="border-b border-border/60 last:border-0">{children}</tr>,
  th: ({ children }) => (
    <th className="whitespace-nowrap px-2 py-1.5 text-left text-[12px] font-medium text-text-secondary">{children}</th>
  ),
  td: ({ children }) => (
    <td className="px-2 py-1.5 align-top text-text">
      <Cell>{children}</Cell>
    </td>
  ),
  pre: ({ node, children }) => {
    const code = node?.children?.[0]
    if (code && code.type === "element" && code.tagName === "code") {
      const cls = code.properties?.className
      const lang = (Array.isArray(cls) ? cls : [cls]).map(String).find((c) => c.startsWith("language-"))
      const body = code.children.map((c) => (c.type === "text" ? c.value : "")).join("")
      if (lang === "language-chart" || lang === "language-scenario") {
        const meta = (code.data as { meta?: string } | undefined)?.meta ?? ""
        const path = blockPath(meta.includes("path") ? meta : body)
        if (!path) return <p className="text-xs text-warning">{lang.slice(9)} block without a path</p>
        return lang === "language-chart" ? <ChartBlock path={path} /> : <ScenarioBlock path={path} />
      }
    }
    return (
      <pre className="overflow-x-auto rounded-sm border border-border bg-bg px-3 py-2 font-code text-[12px]">
        {children}
      </pre>
    )
  },
  code: ({ children, className }) => (
    <code className={cn(!className && "rounded bg-bg px-1 py-0.5 font-code text-[12px]", className)}>{children}</code>
  ),
}

/** Path inside a ```chart / ```scenario block: the first non-empty line, or `path="..."`. */
function blockPath(body: string): string | null {
  const attr = body.match(/path\s*=\s*"([^"]+)"/)
  if (attr) return attr[1].trim()
  const line = body.split(/\r?\n/).find((l) => l.trim())
  return line ? line.trim() : null
}
