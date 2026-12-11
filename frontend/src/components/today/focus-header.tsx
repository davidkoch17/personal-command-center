import { Fragment, useState } from "react"
import { Link } from "react-router-dom"
import { Pencil, Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  useFocus,
  useSaveFocus,
  type FocusItem,
  type FocusLink,
  type ResolvedFocusLink,
} from "@/hooks/useFocus"
import { openInOs } from "@/lib/open-in-os"
import { cn } from "@/lib/utils"

const NO_GROUP = "__none"
/** Routes offered as link targets in the editor (besides the life-plan files). */
const ROUTE_SUGGESTIONS = ["/today", "/todos", "/projects", "/ideas", "/portfolio", "/time", "/workspace/lebensplan"]

const GRID: Record<number, string> = {
  1: "sm:grid-cols-1",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
}

/** Links of an item as stored (legacy single `link` becomes the first row). */
function storedLinks(f: FocusItem): FocusLink[] {
  if (f.links) return f.links.map((l) => ({ label: l.label, to: l.to }))
  return f.link ? [{ label: f.link_label, to: f.link }] : []
}

/**
 * Focus — the 1-3 statements David picked for himself, on top of /today.
 * Reads like a mission statement: label, statement, then a quiet row of small
 * links (dashboard routes navigate in-app, life-plan files open in the OS;
 * `links_auto_group` adds the projects of that group). A pencil (on hover)
 * edits the list inline.
 */
export function FocusHeader() {
  const { data } = useFocus()
  const [editing, setEditing] = useState(false)
  const items = data?.focus ?? []

  if (!data) return null
  if (editing) {
    return (
      <FocusEditor
        initial={items}
        files={data.files}
        groups={data.groups ?? []}
        max={data.max_items}
        onDone={() => setEditing(false)}
      />
    )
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
              <FocusLinks links={f.resolved_links ?? []} />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/** Quiet row of small text links: `Portfolio · Equity Research · Ideas · …`. */
function FocusLinks({ links }: { links: ResolvedFocusLink[] }) {
  if (!links.length) return null
  const cls = "text-text-secondary transition-colors hover:text-accent"
  return (
    <div className="mt-2 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-xs leading-relaxed">
      {links.map((l, i) => (
        <Fragment key={`${l.to}-${i}`}>
          {i > 0 && <span className="text-text-label" aria-hidden>·</span>}
          {l.kind === "route" ? (
            <Link to={l.to} className={cls}>
              {l.label}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => l.open_path && void openInOs(l.open_path)}
              className={cls}
              title={`opens ${l.to}`}
            >
              {l.label}
            </button>
          )}
        </Fragment>
      ))}
    </div>
  )
}

type Draft = FocusItem & { links: FocusLink[] }

function FocusEditor({
  initial,
  files,
  groups,
  max,
  onDone,
}: {
  initial: FocusItem[]
  files: string[]
  groups: string[]
  max: number
  onDone: () => void
}) {
  const [items, setItems] = useState<Draft[]>(() =>
    initial.length
      ? initial.map((f) => ({ ...f, links: storedLinks(f) }))
      : [{ title: "", statement: "", link_label: "", link: "", links: [] }],
  )
  const save = useSaveFocus()
  const set = (i: number, patch: Partial<Draft>) =>
    setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const setLink = (i: number, k: number, patch: Partial<FocusLink>) =>
    set(i, { links: items[i].links.map((l, j) => (j === k ? { ...l, ...patch } : l)) })
  const kept = items.filter((x) => x.statement.trim() || x.title.trim())
  const missingStatement = kept.some((x) => !x.statement.trim())
  const badTarget = kept.some((x) =>
    x.links.some((l) => l.to.trim() && !l.to.trim().startsWith("/") && /[\\/]|\.\./.test(l.to.trim())),
  )

  function submit() {
    if (missingStatement || badTarget) return
    save.mutate(
      kept.map(({ id, title, statement, link_label, link, links, links_auto_group }) => ({
        id,
        title,
        statement,
        link_label,
        link,
        links: links.filter((l) => l.to.trim()).map((l) => ({ label: l.label.trim(), to: l.to.trim() })),
        links_auto_group: links_auto_group || "",
      })),
      { onSuccess: onDone },
    )
  }

  return (
    <section className="border-b border-border pb-6" aria-label="edit focus">
      <datalist id="focus-link-targets">
        {[...ROUTE_SUGGESTIONS, ...files].map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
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

            <div className="space-y-1.5">
              <div className="label">links</div>
              {f.links.map((l, k) => (
                <div key={k} className="flex items-center gap-1.5">
                  <Input
                    value={l.label}
                    onChange={(e) => setLink(i, k, { label: e.target.value })}
                    placeholder="label"
                    className="h-8 w-2/5"
                    aria-label="link label"
                  />
                  <Input
                    value={l.to}
                    onChange={(e) => setLink(i, k, { to: e.target.value })}
                    placeholder="/route or life-plan file"
                    list="focus-link-targets"
                    className="h-8 flex-1 font-mono text-xs"
                    aria-label="link target"
                  />
                  <button
                    type="button"
                    onClick={() => set(i, { links: f.links.filter((_, j) => j !== k) })}
                    aria-label="remove link"
                    title="remove link"
                    className="rounded-sm p-1 text-text-label hover:text-danger"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => set(i, { links: [...f.links, { label: "", to: "" }] })}
                className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-accent"
              >
                <Plus className="h-3 w-3" /> add link
              </button>
            </div>

            {groups.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="shrink-0 text-xs text-text-secondary">also link projects in</span>
                <Select
                  value={f.links_auto_group || NO_GROUP}
                  onValueChange={(v) => set(i, { links_auto_group: v === NO_GROUP ? "" : v })}
                >
                  <SelectTrigger className="h-8" aria-label="add the projects of a group as links">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_GROUP}>no group</SelectItem>
                    {(f.links_auto_group && !groups.includes(f.links_auto_group)
                      ? [f.links_auto_group, ...groups]
                      : groups
                    ).map((g) => (
                      <SelectItem key={g} value={g}>
                        {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={submit} disabled={save.isPending || missingStatement || badTarget}>
          save
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          cancel
        </Button>
        {items.length < max && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setItems((xs) => [...xs, { title: "", statement: "", link_label: "", link: "", links: [] }])
            }
          >
            add focus
          </Button>
        )}
        {missingStatement && <span className="text-xs text-warning">every focus needs a statement</span>}
        {badTarget && (
          <span className="text-xs text-warning">a link target is a /route or a file name in 2 - Life Plan</span>
        )}
      </div>
    </section>
  )
}
