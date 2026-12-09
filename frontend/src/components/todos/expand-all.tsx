import { createContext, useContext, useState, type ReactNode } from "react"
import { Toggle } from "@/components/ui/toggle"

/**
 * "expand all / collapse all" for to-do cards. A provider per page holds the
 * last choice (remembered in localStorage under its own key) plus a counter
 * that bumps on every click; each `TodoCard` starts from `expanded` and follows
 * every bump, but its own click still toggles it individually afterwards.
 */
interface ExpandState {
  expanded: boolean
  version: number
  set: (expanded: boolean) => void
}

const ExpandContext = createContext<ExpandState | null>(null)

function readStored(key: string): boolean {
  try {
    return localStorage.getItem(key) === "expanded"
  } catch {
    return false
  }
}

export function TodoExpandProvider({ storageKey, children }: { storageKey: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(() => readStored(storageKey))
  const [version, setVersion] = useState(0)
  const set = (value: boolean) => {
    setExpanded(value)
    setVersion((v) => v + 1)
    try {
      localStorage.setItem(storageKey, value ? "expanded" : "collapsed")
    } catch {
      /* private mode — the choice just isn't remembered */
    }
  }
  return <ExpandContext.Provider value={{ expanded, version, set }}>{children}</ExpandContext.Provider>
}

/** Current expand-all state, or null outside a provider (cards then start closed). */
export function useTodoExpand(): ExpandState | null {
  return useContext(ExpandContext)
}

/** The "expand all / collapse all" switch; renders nothing outside a provider. */
export function ExpandAllToggle() {
  const ctx = useTodoExpand()
  if (!ctx) return null
  return (
    <Toggle<"expanded" | "collapsed">
      value={ctx.expanded ? "expanded" : "collapsed"}
      onChange={(v) => ctx.set(v === "expanded")}
      options={[
        { value: "expanded", label: "expand all" },
        { value: "collapsed", label: "collapse all" },
      ]}
    />
  )
}
