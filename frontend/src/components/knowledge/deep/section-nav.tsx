import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"

export interface NavItem {
  id: string
  label: string
}

/** Nearest scrolling ancestor (the pop-out's panel), or null for the window. */
export function scrollParent(el: HTMLElement | null): HTMLElement | null {
  let p = el?.parentElement ?? null
  while (p && p !== document.body) {
    const oy = getComputedStyle(p).overflowY
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) return p
    p = p.parentElement
  }
  return null
}

/**
 * Sticky pill row with one pill per section. Click scrolls the panel (not the
 * page) to the section; the pill of the section in view is highlighted.
 */
export function SectionNav({ items, variant = "pills" }: { items: NavItem[]; variant?: "pills" | "tabs" }) {
  const ref = useRef<HTMLElement>(null)
  const [active, setActive] = useState<string | null>(items[0]?.id ?? null)

  // The active pill = the last section whose top has passed the bottom of the
  // sticky nav (deterministic, also right after a jump).
  useEffect(() => {
    const nav = ref.current
    if (!nav) return
    const root = scrollParent(nav)
    const target: HTMLElement | Window = root ?? window
    let frame = 0
    const update = () => {
      frame = 0
      const line = Math.max(nav.getBoundingClientRect().bottom, 0) + 24
      let current = items[0]?.id ?? null
      for (const it of items) {
        const el = document.getElementById(it.id)
        if (el && el.getBoundingClientRect().top <= line) current = it.id
      }
      // scrolled to the very end: the last section counts as read
      const atEnd = root
        ? root.scrollTop + root.clientHeight >= root.scrollHeight - 2
        : window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
      if (atEnd && items.length) current = items[items.length - 1].id
      setActive(current)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    target.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      target.removeEventListener("scroll", onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [items])

  function jump(id: string) {
    const el = document.getElementById(id)
    const nav = ref.current
    if (!el || !nav) return
    const root = scrollParent(nav)
    const offset = nav.offsetHeight + 8
    if (root) {
      const top = root.scrollTop + el.getBoundingClientRect().top - root.getBoundingClientRect().top - offset
      root.scrollTo({ top, behavior: "smooth" })
    } else {
      window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - offset, behavior: "smooth" })
    }
  }

  return (
    <nav
      ref={ref}
      aria-label="sections"
      className="sticky top-0 z-10 -mx-4 border-b border-border bg-bg-panel/95 px-4 py-2 backdrop-blur"
    >
      <ul className={variant === "tabs" ? "-mb-2 flex gap-5 overflow-x-auto whitespace-nowrap" : "flex flex-wrap gap-1.5"}>
        {items.map((it) => (
          <li key={it.id} className={variant === "tabs" ? "shrink-0" : undefined}>
            <button
              type="button"
              onClick={() => jump(it.id)}
              aria-current={active === it.id ? "true" : undefined}
              className={cn(
                variant === "tabs"
                  ? "border-b-2 pb-2 text-[12.5px] leading-none transition-colors duration-150"
                  : "rounded-full px-2.5 py-1 text-[12px] leading-none transition-colors",
                variant === "tabs"
                  ? active === it.id
                    ? "border-accent text-text"
                    : "border-transparent text-text-secondary hover:text-text"
                  : active === it.id
                    ? "bg-accent text-bg-panel"
                    : "bg-bg text-text-secondary hover:bg-bg-panel-hover hover:text-text",
              )}
            >
              {it.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
