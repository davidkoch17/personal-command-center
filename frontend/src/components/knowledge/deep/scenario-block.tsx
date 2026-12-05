import { useState } from "react"
import { ddmm } from "@/hooks/useProjectOverview"
import { useKnowledgeData } from "@/hooks/useProjectKnowledge"
import { openInOs } from "@/lib/open-in-os"
import type { KnowledgeScenarioSpec } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useKnowledge } from "../knowledge-context"
import { ChartBlock, errorText } from "./chart-block"
import { HeatGrid } from "./heat-grid"

/**
 * A ```scenario block (the what-if): one toggle button per scenario; the
 * assumptions, the scenario's chart and the outputs swap with it. The 2-D
 * grid sits underneath. All numbers come precomputed from the Excel model;
 * nothing is recalculated in the browser.
 */
export function ScenarioBlock({ path }: { path: string }) {
  const { data: k } = useKnowledge()
  const q = useKnowledgeData<KnowledgeScenarioSpec>(k.project_id, path)
  const [picked, setPicked] = useState<string | null>(null)
  if (q.isLoading) return <div className="h-48 animate-pulse rounded-sm bg-bg" aria-label="loading scenario" />
  const spec = q.data
  if (q.isError || !spec || !Array.isArray(spec.scenarios) || !spec.scenarios.length) {
    return (
      <p className="rounded-sm border border-dashed border-warning/50 px-3 py-2 text-xs text-warning">
        scenario <span className="font-code">{path}</span>: {q.isError ? errorText(q.error) : "no scenarios"}
      </p>
    )
  }
  const current =
    spec.scenarios.find((s) => s.id === picked) ??
    spec.scenarios.find((s) => s.id === spec.default) ??
    spec.scenarios[0]
  const modelName = spec.model?.split("/").pop()

  return (
    <div className="space-y-3 rounded-sm border border-border bg-bg/40 p-3">
      {spec.title && <div className="text-[13px] font-semibold text-text">{spec.title}</div>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="inline-flex flex-wrap rounded-sm border border-border bg-bg-panel p-0.5" role="group" aria-label="scenario">
          {spec.scenarios.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={s.id === current.id}
              onClick={() => setPicked(s.id)}
              className={cn(
                "rounded-sm px-2.5 py-1 text-[12px] transition-colors",
                s.id === current.id ? "bg-accent text-bg-panel" : "text-text-secondary hover:text-text",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        {(modelName || spec.run_date) && (
          <span className="text-[11px] uppercase tracking-wide text-text-label">
            {modelName && (
              <>
                model:{" "}
                <button
                  type="button"
                  onClick={() => spec.model && void openInOs(spec.model)}
                  className="uppercase text-accent hover:underline"
                  title="open the model in Excel"
                >
                  {modelName}
                </button>
              </>
            )}
            {modelName && spec.run_date && " · "}
            {spec.run_date && `run ${ddmm(spec.run_date)}`}
          </span>
        )}
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-3">
          <PairTable title="assumptions" rows={current.assumptions} />
          <PairTable title="outputs" rows={current.outputs} strong />
        </div>
        <div className="min-w-0">
          {current.chart ? (
            <ChartBlock key={current.chart} path={current.chart} compact />
          ) : (
            <p className="text-xs text-text-label">no chart for this scenario</p>
          )}
        </div>
      </div>

      {spec.grid && <HeatGrid grid={spec.grid} />}
    </div>
  )
}

function PairTable({ title, rows, strong }: { title: string; rows?: [string, string][]; strong?: boolean }) {
  if (!rows?.length) return null
  return (
    <div>
      <div className="label mb-1">{title}</div>
      <table className="w-full border-collapse text-[13px]">
        <tbody>
          {rows.map(([k, v], i) => (
            <tr key={i} className="border-b border-border/60 last:border-0">
              <td className="py-1 pr-3 text-text-secondary">{k}</td>
              <td className={cn("py-1 text-right font-mono tabular-nums text-text", strong && "font-semibold")}>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
