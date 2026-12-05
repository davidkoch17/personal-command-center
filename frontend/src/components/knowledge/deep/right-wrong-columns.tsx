import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { KnowledgeMarkdown } from "./knowledge-markdown"

/** Width of an element, kept current with a ResizeObserver (panel width, not viewport). */
export function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, width }
}

/**
 * `## Why it could be right` + `## Why it could be wrong` side by side with
 * green / red headers; stacked when the panel is narrow.
 */
export function RightWrongColumns({ right, wrong }: { right: string; wrong: string }) {
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const side = width >= 620
  return (
    <div ref={ref} className={cn("grid gap-3", side && "grid-cols-2")}>
      <Column title="Could be right" md={right} tone="text-success" border="border-success/40" />
      <Column title="Could be wrong" md={wrong} tone="text-danger" border="border-danger/40" />
    </div>
  )
}

function Column({ title, md, tone, border }: { title: string; md: string; tone: string; border: string }) {
  return (
    <div className={cn("min-w-0 rounded-sm border border-t-2 bg-bg-panel px-3.5 py-3", border)}>
      <div className={cn("mb-1.5 text-[13px] font-semibold", tone)}>{title}</div>
      <KnowledgeMarkdown md={md} />
    </div>
  )
}
