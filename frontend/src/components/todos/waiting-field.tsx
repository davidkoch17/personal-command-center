import type { Todo } from "@/hooks/useTodos"
import { Input } from "@/components/ui/input"

/** Message shown while "Waiting on others" is ticked without text. */
export const WAITING_REQUIRED = "Add what you're waiting on"

/**
 * Prefill for the "Waiting on" field: the stored `waiting_on`, else (for
 * existing waiting tasks) the first line of the notes so it can be confirmed.
 */
export function initialWaitingOn(task: Pick<Todo, "waiting_on" | "notes" | "status"> | null): string {
  if (!task) return ""
  if (task.waiting_on?.trim()) return task.waiting_on.trim()
  if (task.status === "waiting") return (task.notes ?? "").split(/\r?\n/).find((l) => l.trim())?.trim() ?? ""
  return ""
}

/** "Waiting on others" checkbox; when ticked, the required "Waiting on" text field. */
export function WaitingField({
  checked,
  text,
  showError,
  onChecked,
  onText,
  onEnter,
}: {
  checked: boolean
  text: string
  showError: boolean
  onChecked: (v: boolean) => void
  onText: (v: string) => void
  onEnter?: () => void
}) {
  const missing = checked && !text.trim()
  return (
    <div className="space-y-1.5">
      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-text-secondary">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChecked(e.target.checked)}
          className="h-4 w-4 accent-[rgb(var(--color-accent))]"
        />
        Waiting on others
      </label>
      {checked && (
        <div>
          <span className="label">waiting on</span>
          <Input
            value={text}
            onChange={(e) => onText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && onEnter) {
                e.preventDefault()
                onEnter()
              }
            }}
            placeholder="e.g. TK cancellation confirmation, Dennis: what payroll needs"
            aria-label="waiting on"
            aria-invalid={showError && missing}
            className={showError && missing ? "border-danger focus-visible:border-danger" : undefined}
          />
          {showError && missing && <p className="mt-1 text-xs text-danger">{WAITING_REQUIRED}</p>}
        </div>
      )}
    </div>
  )
}
