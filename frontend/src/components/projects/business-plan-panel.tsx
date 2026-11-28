import { useState } from "react"
import { CheckCircle2, XCircle } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { Tag } from "@/components/ui/tag"
import { Toggle } from "@/components/ui/toggle"
import { openInOs } from "@/lib/open-in-os"
import { ddmm, type BpSummary, type Scenario } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"

const NUM = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 })

function fmt(value: number | undefined, unit?: string, currency = "EUR"): string {
  if (value === undefined || value === null || Number.isNaN(value)) return "–"
  const n = NUM.format(value)
  switch (unit) {
    case "EUR":
      return `${n} ${currency === "EUR" ? "€" : currency}`
    case "%":
      return `${n} %`
    case "months":
      return `${n} mo`
    case "h":
      return `${n} h`
    default:
      return unit ? `${n} ${unit}` : n
  }
}

function passes(value: number | undefined, op: string, threshold: number): boolean | null {
  if (value === undefined || value === null) return null
  switch (op) {
    case ">=":
      return value >= threshold
    case ">":
      return value > threshold
    case "<=":
      return value <= threshold
    case "<":
      return value < threshold
    case "==":
      return value === threshold
    default:
      return null
  }
}

/**
 * Business plan summary from `08_Strategie_Konzept/bp_summary.json` (data
 * contract B): scenario switch, KPI tiles, go-criteria with pass/fail, status
 * badge and the source model file. Read-only; any project may have the file.
 */
export function BusinessPlanPanel({
  bp,
  modelPath,
  modelExists,
}: {
  bp: BpSummary
  modelPath?: string | null
  modelExists?: boolean
}) {
  const [scenario, setScenario] = useState<Scenario>("base")
  const kpiById = new Map(bp.kpis.map((k) => [k.id, k]))
  const reviewed = bp.status === "reviewed"
  const results = bp.criteria.map((c) => ({ c, ok: passes(kpiById.get(c.kpi)?.values[scenario], c.op, c.threshold) }))
  const passed = results.filter((r) => r.ok).length

  return (
    <Panel
      title="business plan"
      statusDotColor="accent"
      meta={
        <Tag variant={reviewed ? "success" : "warning"}>{bp.status ?? "draft"}</Tag>
      }
    >
      <div className="space-y-4">
        <Toggle<Scenario>
          value={scenario}
          onChange={setScenario}
          options={[
            { value: "worst", label: "worst" },
            { value: "base", label: "base" },
            { value: "best", label: "best" },
          ]}
        />

        {bp.kpis.length > 0 && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {bp.kpis.slice(0, 4).map((k) => (
              <div key={k.id} className="rounded-sm border border-border bg-bg px-3 py-2">
                <div className="label">{k.label}</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-text">
                  {fmt(k.values[scenario], k.unit, bp.currency)}
                </div>
              </div>
            ))}
          </div>
        )}

        {results.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="label">criteria</span>
              <span className="font-mono text-xs text-text-secondary">
                {passed}/{results.length} met · {scenario}
              </span>
            </div>
            <ul className="space-y-1">
              {results.map(({ c, ok }, i) => {
                const k = kpiById.get(c.kpi)
                return (
                  <li key={i} className="flex items-start gap-2 text-sm">
                    {ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-label="met" />
                    ) : (
                      <XCircle className={cn("mt-0.5 h-4 w-4 shrink-0", ok === null ? "text-text-label" : "text-danger")} aria-label={ok === null ? "no value" : "not met"} />
                    )}
                    <span className="min-w-0 flex-1 text-text">{c.label}</span>
                    <span className="shrink-0 font-mono text-xs tabular-nums text-text-secondary">
                      {fmt(k?.values[scenario], k?.unit, bp.currency)}
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <p className="text-xs text-text-label">
          source{" "}
          {bp.model_file ? (
            modelPath ? (
              <button
                type="button"
                onClick={() => openInOs(modelPath)}
                className="font-mono text-text-secondary underline-offset-2 hover:text-accent hover:underline"
                title={modelExists ? "open the model" : "file not found in the project folder"}
              >
                {bp.model_file}
              </button>
            ) : (
              <span className="font-mono">{bp.model_file}</span>
            )
          ) : (
            "bp_summary.json"
          )}
          {bp.updated && ` · updated ${ddmm(bp.updated)}`}
          {modelPath && modelExists === false && " · model file not found"}
        </p>
      </div>
    </Panel>
  )
}
