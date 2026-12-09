import { useState } from "react"
import { Pencil, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useFocus, useSaveFocus, type FocusItem } from "@/hooks/useFocus"
import { openInOs } from "@/lib/open-in-os"
import { cn } from "@/lib/utils"

const NO_LINK = "__none"

const GRID: Record<number, string> = {
  1: "sm:grid-cols-1",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
}

/**
 * Focus — the 1-3 statements David picked for himself, on top of /today.
 * Reads like a mission statement: label, statement, a quiet link to the
 * life-plan page. A pencil (on hover) edits the list inline.
 */
export function FocusHeader() {
  const { data } = useFocus()
  const [editing, setEditing] = useState(false)
  const items = data?.focus ?? []

  if (!data) return null
  if (editing) {
    return <FocusEditor initial={items} files={data.files} max={data.max_items} onDone={() => setEditing(false)} />
  }

  return (
    <section className="group relative border-b border-border pb-6" aria-label="focus">
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label="edit focus"
        title="edit focus"
        className="absolute right-0 top-0 rounded-sm p-1 text-text-label opacity-0 transition-opacity hover:text-text focus:opacity-100 group-hover:opacity-100"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
      {items.length === 0 ? (
        <button type="button" onClick={() => setEditing(true)} className="text-sm text-text-label hover:text-text">
          set your focus…
        </button>
      ) : (
        <div className={cn("grid gap-x-10 gap-y-6 pr-6", GRID[items.length] ?? "sm:grid-cols-3")}>
          {items.map((f, i) => (
            <div key={f.id ?? i} className="min-w-0">
              {f.title && <div className="text-[11px] font-medium uppercase tracking-widest text-text-label">{f.title}</div>}
              <p className="mt-1.5 text-lg leading-snug text-text sm:text-xl">{f.statement}</p>
              {f.link && f.open_path && (
                <button
                  type="button"
                  onClick={() => openInOs(f.open_path!)}
                  className="mt-2 text-xs text-text-secondary hover:text-accent"
                >
                  → {f.link_label || f.link}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function FocusEditor({
  initial,
  files,
  max,
  onDone,
}: {
  initial: FocusItem[]
  files: string[]
  max: number
  onDone: () => void
}) {
  const [items, setItems] = useState<FocusItem[]>(() =>
    initial.length ? initial.map((f) => ({ ...f })) : [{ title: "", statement: "", link_label: "", link: "" }],
  )
  const save = useSaveFocus()
  const set = (i: number, patch: Partial<FocusItem>) =>
    setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const kept = items.filter((x) => x.statement.trim() || x.title.trim())
  const missingStatement = kept.some((x) => !x.statement.trim())

  function submit() {
    if (missingStatement) return
    save.mutate(
      kept.map(({ id, title, statement, link_label, link }) => ({ id, title, statement, link_label, link })),
      { onSuccess: onDone },
    )
  }

  return (
    <section className="border-b border-border pb-6" aria-label="edit focus">
      <div className={cn("grid gap-x-8 gap-y-6", GRID[items.length] ?? "sm:grid-cols-3")}>
        {items.map((f, i) => (
          <div key={i} className="min-w-0 space-y-2">
            <div className="flex items-center gap-2">
              <Input
                value={f.title}
                onChange={(e) => set(i, { title: e.target.value })}
                placeholder="label, e.g. Career"
                className="h-8"
                aria-label="focus label"
              />
              <button
                type="button"
                onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}
                aria-label="remove focus item"
                title="remove"
                className="rounded-sm p-1 text-text-label hover:text-danger"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <Textarea
              value={f.statement}
              onChange={(e) => set(i, { statement: e.target.value })}
              placeholder="the statement"
              rows={3}
              aria-label="focus statement"
            />
            <Select
              value={f.link || NO_LINK}
              onValueChange={(v) => set(i, { link: v === NO_LINK ? "" : v })}
            >
              <SelectTrigger className="h-8" aria-label="linked life-plan page">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_LINK}>no link</SelectItem>
                {(f.link && !files.includes(f.link) ? [f.link, ...files] : files).map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {f.link && (
              <Input
                value={f.link_label}
                onChange={(e) => set(i, { link_label: e.target.value })}
                placeholder="link text, e.g. Career paths"
                className="h-8"
                aria-label="link text"
              />
            )}
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={submit} disabled={save.isPending || missingStatement}>
          save
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          cancel
        </Button>
        {items.length < max && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setItems((xs) => [...xs, { title: "", statement: "", link_label: "", link: "" }])}
          >
            add focus
          </Button>
        )}
        {missingStatement && <span className="text-xs text-warning">every focus needs a statement</span>}
      </div>
    </section>
  )
}
