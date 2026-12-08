import { useEffect, useState } from "react"
import { Plus, Save, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { toast } from "@/lib/toast-store"
import { useSaveDecisions, type Decision } from "@/hooks/useLifeplan"
import { DetailsLink } from "./common"

const STATUS: [Decision["status"], string][] = [
  ["open", "Open"],
  ["yes", "Yes"],
  ["no", "No"],
  ["done", "Done"],
]
const STATUS_TONE: Record<Decision["status"], string> = {
  open: "text-text-secondary",
  yes: "text-success",
  no: "text-danger",
  done: "text-text-label",
}

/** Section 8: decision points (when / check / if yes / if no / status), saved to lifeplan_v2.json. */
export function DecisionsSection({ decisions, pages }: { decisions: Decision[]; pages: Record<string, string> }) {
  const [rows, setRows] = useState<Decision[]>(decisions)
  const save = useSaveDecisions()
  const stored = JSON.stringify(decisions)
  useEffect(() => setRows(JSON.parse(stored)), [stored])
  const dirty = JSON.stringify(rows) !== stored

  const edit = (i: number, k: keyof Decision, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const onSave = () =>
    save.mutate(rows, {
      onSuccess: () => toast.success("Decision points saved"),
      onError: (e) => toast.error("Saving failed", e instanceof Error ? e.message : String(e)),
    })

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-text-secondary">
          The checkpoints of the plan. Edit any cell, set the status, then save (stored in lifeplan_v2.json, not part of scenarios).
        </p>
        <div className="flex items-center gap-3">
          <DetailsLink pages={pages} page="M6" />
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setRows((rs) => [...rs, { id: `d-${Date.now().toString(36)}`, when: "", check: "", if_yes: "", if_no: "", status: "open" }])
            }
          >
            <Plus className="h-3.5 w-3.5" /> Add
          </Button>
          <Button size="sm" variant="secondary" disabled={!dirty || save.isPending} onClick={onSave}>
            <Save className="h-3.5 w-3.5" /> Save
          </Button>
        </div>
      </div>
      <div className="overflow-auto rounded border border-border">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-left text-text-label">
              <th className="w-[130px] px-2 py-1.5 font-medium">When</th>
              <th className="px-2 py-1.5 font-medium">Check</th>
              <th className="px-2 py-1.5 font-medium">If yes</th>
              <th className="px-2 py-1.5 font-medium">If no</th>
              <th className="w-[100px] px-2 py-1.5 font-medium">Status</th>
              <th className="w-[36px]" />
            </tr>
          </thead>
          <tbody>
            {rows.map((d, i) => (
              <tr key={d.id} className={cn("border-b border-border/50 align-top", d.status === "done" && "opacity-60")}>
                {(["when", "check", "if_yes", "if_no"] as const).map((k) => (
                  <td key={k} className="p-1">
                    <Textarea
                      value={d[k]}
                      onChange={(e) => edit(i, k, e.target.value)}
                      rows={k === "when" ? 1 : 2}
                      className="min-h-0 resize-y border-transparent bg-transparent px-1.5 py-1 text-xs hover:border-border focus:border-border-focus"
                    />
                  </td>
                ))}
                <td className="p-1">
                  <select
                    value={d.status}
                    onChange={(e) => edit(i, "status", e.target.value)}
                    className={cn("h-8 w-full rounded-sm border border-border bg-bg px-1.5 text-xs", STATUS_TONE[d.status])}
                    aria-label="Status"
                  >
                    {STATUS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-1">
                  <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
