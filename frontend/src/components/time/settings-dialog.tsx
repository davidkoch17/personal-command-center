import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Toggle } from "@/components/ui/toggle"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { projectName, usePatchTimeSettings, useTimeSettings, type ProjectMeta, type TimeMode } from "@/hooks/useTime"

/** Settings drawer: per project default mode, weekly target (h) and colour; the idle prompt. */
export function TimeSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useTimeSettings()
  const patch = usePatchTimeSettings()
  const [draft, setDraft] = useState<Record<string, ProjectMeta>>({})
  const [idle, setIdle] = useState(180)

  useEffect(() => {
    if (open && data) {
      setDraft(structuredClone(data.project_meta))
      setIdle(data.idle_prompt_minutes)
    }
  }, [open, data])

  function save() {
    if (!data) return
    const changes: Record<string, Partial<ProjectMeta>> = {}
    for (const [p, m] of Object.entries(draft)) {
      const o = data.project_meta[p]
      const c: Partial<ProjectMeta> = {}
      if (!o || m.default_mode !== o.default_mode) c.default_mode = m.default_mode
      if (!o || Number(m.weekly_target_h) !== Number(o.weekly_target_h)) c.weekly_target_h = Number(m.weekly_target_h)
      if (!o || m.color !== o.color) c.color = m.color
      if (Object.keys(c).length) changes[p] = c
    }
    patch.mutate(
      {
        ...(Object.keys(changes).length && { project_meta: changes }),
        ...(idle !== data.idle_prompt_minutes && { idle_prompt_minutes: idle }),
      },
      { onSuccess: onClose },
    )
  }

  const set = (p: string, k: keyof ProjectMeta, v: unknown) => setDraft((d) => ({ ...d, [p]: { ...d[p], [k]: v } }))

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>time settings</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] text-text-label">
                <th className="py-1 text-left font-medium">Project</th>
                <th className="py-1 text-left font-medium">Default mode</th>
                <th className="py-1 text-left font-medium">Weekly target (h)</th>
                <th className="py-1 text-left font-medium">Colour</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(draft).map(([p, m]) => (
                <tr key={p} className="border-t border-border">
                  <td className="py-1.5 pr-2 text-text">{projectName(p)}</td>
                  <td className="py-1.5 pr-2">
                    <Toggle<TimeMode>
                      value={m.default_mode}
                      onChange={(v) => set(p, "default_mode", v)}
                      options={[
                        { value: "forward", label: "Forward" },
                        { value: "admin", label: "Admin" },
                      ]}
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <Input
                      type="number"
                      min={0}
                      max={80}
                      step={0.5}
                      mono
                      className="h-8 w-20"
                      value={m.weekly_target_h}
                      onChange={(e) => set(p, "weekly_target_h", e.target.value)}
                      aria-label={`weekly target for ${projectName(p)}`}
                    />
                  </td>
                  <td className="py-1.5">
                    <input
                      type="color"
                      value={m.color}
                      onChange={(e) => set(p, "color", e.target.value)}
                      aria-label={`colour for ${projectName(p)}`}
                      className="h-8 w-12 cursor-pointer rounded border border-border bg-bg-panel"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <label className="flex items-center gap-2 text-sm text-text">
            Ask "still working?" after
            <Input type="number" min={5} max={1440} mono className="h-8 w-20" value={idle} onChange={(e) => setIdle(Number(e.target.value))} />
            minutes
          </label>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={patch.isPending}>
            Cancel
          </Button>
          <Button onClick={save} disabled={patch.isPending}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
