import type { ReactNode } from "react"
import * as SelectPrimitive from "@radix-ui/react-select"
import { ChevronDown, CircleCheck, CircleDashed, CirclePause, CircleX, Clock } from "lucide-react"
import { Select, SelectContent, SelectItem } from "@/components/ui/select"
import { cn } from "@/lib/utils"

/**
 * Quiet status chip used across the dashboard (ideas, project cards, project
 * header): a 15 px icon + sentence-case label in secondary text, no border and
 * no fill. The picker variant gets a soft hover background and a chevron that
 * fades in; its menu shows the same icon + label.
 */
export interface StatusMeta {
  label: string
  icon: ReactNode
}

const ICON = "h-[15px] w-[15px] shrink-0"

/** Half-filled circle (in progress), pulsing gently. */
function HalfCircle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={cn(ICON, className)}>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 3.25a4.75 4.75 0 0 0 0 9.5z" fill="currentColor" />
    </svg>
  )
}

/** Filled circle (active). */
function FilledCircle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={cn(ICON, className)}>
      <circle cx="8" cy="8" r="5" fill="currentColor" />
    </svg>
  )
}

/** Idea statuses (Ideas hub). */
export const IDEA_STATUS_META: Record<"validating" | "inbox" | "paused" | "go" | "closed", StatusMeta> = {
  inbox: { label: "Inbox", icon: <CircleDashed aria-hidden className={cn(ICON, "text-text-label")} /> },
  validating: { label: "Validating", icon: <HalfCircle className="animate-pulse-dot text-info" /> },
  paused: { label: "Paused", icon: <CirclePause aria-hidden className={cn(ICON, "text-warning")} /> },
  go: { label: "Go", icon: <CircleCheck aria-hidden className={cn(ICON, "text-success")} /> },
  closed: { label: "Closed", icon: <CircleX aria-hidden className={cn(ICON, "text-text-disabled")} /> },
}

/** Project statuses (`_overview.md`). */
export const PROJECT_STATUS_META: Record<"active" | "waiting" | "paused" | "done", StatusMeta> = {
  active: { label: "Active", icon: <FilledCircle className="text-success" /> },
  waiting: { label: "Waiting", icon: <Clock aria-hidden className={cn(ICON, "text-warning")} /> },
  paused: { label: "Paused", icon: <CirclePause aria-hidden className={cn(ICON, "text-text-label")} /> },
  done: { label: "Done", icon: <CircleCheck aria-hidden className={cn(ICON, "text-text-disabled")} /> },
}

const NO_STATUS: StatusMeta = { label: "No status", icon: <CircleDashed aria-hidden className={cn(ICON, "text-text-disabled")} /> }

const CHIP = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-[12.5px] leading-5 text-text-secondary"

/** Read-only chip. */
export function StatusChip({ meta, className }: { meta: StatusMeta | undefined; className?: string }) {
  const m = meta ?? NO_STATUS
  return (
    <span className={cn(CHIP, className)}>
      {m.icon}
      {m.label}
    </span>
  )
}

/**
 * Chip that opens a status menu (Radix Select). Clicks and key presses are
 * stopped at the chip, so it can sit inside a clickable row or card (the
 * portalled menu bubbles through React too).
 */
export function StatusChipPicker<S extends string>({
  value,
  options,
  onChange,
  suffix,
  className,
}: {
  value: S | null
  options: Record<S, StatusMeta>
  onChange: (s: S) => void
  /** Optional text after a menu item's label (e.g. "…" when a reason follows). */
  suffix?: (s: S) => string
  className?: string
}) {
  const meta = value ? options[value] : undefined
  const m = meta ?? NO_STATUS
  return (
    <span
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== "Tab") e.stopPropagation()
      }}
      className="inline-flex"
    >
      <Select value={value ?? undefined} onValueChange={(v) => v !== value && onChange(v as S)}>
        <SelectPrimitive.Trigger
          aria-label={`status: ${m.label}, change`}
          className={cn(
            CHIP,
            "group/chip -mx-0.5 transition-colors duration-150 hover:bg-bg-panel-hover hover:text-text focus-visible:bg-bg-panel-hover data-[state=open]:bg-bg-panel-hover",
            className,
          )}
        >
          {m.icon}
          {m.label}
          <ChevronDown
            aria-hidden
            className="-ml-0.5 h-3 w-3 opacity-0 transition-opacity duration-150 group-hover/chip:opacity-60 group-focus-visible/chip:opacity-60 group-data-[state=open]/chip:opacity-60"
          />
        </SelectPrimitive.Trigger>
        <SelectContent>
          {(Object.keys(options) as S[]).map((s) => (
            <SelectItem key={s} value={s}>
              <span className="inline-flex items-center gap-2 text-[13px]">
                {options[s].icon}
                {options[s].label}
                {suffix?.(s) ?? ""}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  )
}
