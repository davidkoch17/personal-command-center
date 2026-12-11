import { useState, type ReactNode } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

const KEY = "knowledge-section-collapsed"

function readCollapsed(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>
  } catch {
    return {}
  }
}

function writeCollapsed(title: string, collapsed: boolean) {
  try {
    const all = readCollapsed()
    if (collapsed) all[title.toLowerCase()] = true
    else delete all[title.toLowerCase()]
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    /* storage unavailable: state just isn't remembered */
  }
}

/**
 * One section of a deep note: 16px heading, chevron to collapse (remembered
 * per section title in localStorage), anchored by `id` for the section nav.
 */
export function Section({
  id,
  title,
  children,
  collapsible = true,
  aside,
}: {
  id: string
  title: string
  children: ReactNode
  collapsible?: boolean
  /** Small text on the right of the heading (e.g. a date), before the collapse control. */
  aside?: ReactNode
}) {
  const [collapsed, setCollapsed] = useState(() => collapsible && !!readCollapsed()[title.toLowerCase()])
  const toggle = () => {
    setCollapsed((c) => {
      writeCollapsed(title, !c)
      return !c
    })
  }
  return (
    <section id={id} data-deep-section={id} className="border-t border-border pt-4" aria-label={title}>
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <h3 className="text-[16px] font-semibold normal-case text-text">
          {collapsible ? (
            <button type="button" onClick={toggle} className="text-left hover:text-accent" aria-expanded={!collapsed}>
              {title}
            </button>
          ) : (
            title
          )}
        </h3>
        {aside && <span className="ml-auto shrink-0 font-mono text-[12px] text-text-label">{aside}</span>}
        {collapsible && (
          <button
            type="button"
            onClick={toggle}
            className="inline-flex shrink-0 items-center gap-1 text-[11px] text-text-label hover:text-accent"
            aria-label={collapsed ? `expand ${title}` : `collapse ${title}`}
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", collapsed && "-rotate-90")} />
            {collapsed ? "expand" : "collapse"}
          </button>
        )}
      </div>
      {!collapsed && children}
    </section>
  )
}
