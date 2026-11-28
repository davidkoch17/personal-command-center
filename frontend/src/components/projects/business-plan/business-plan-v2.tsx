import { useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { Panel } from "@/components/ui/panel"
import { Toggle } from "@/components/ui/toggle"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { BpSummary, Scenario } from "@/hooks/useProjectOverview"
import { SCENARIOS, SCENARIO_LABEL } from "./format"
import { VerdictBar } from "./verdict-bar"
import { SetupsCompared } from "./setups-compared"
import { KpiTiles } from "./kpi-tiles"
import { PeakFunding } from "./peak-funding"
import { CriteriaList } from "./criteria-list"
import { WhyItFails } from "./why-it-fails"
import { Takeaways } from "./takeaways"
import { MonthlyCash } from "./monthly-cash"
import { AssumptionsTable } from "./assumptions-table"
import { LeversChart } from "./levers-chart"
import { SensitivityHeatmap } from "./sensitivity-heatmap"
import { NeedsAndQuestions } from "./needs-and-questions"
import { UnitEconomicsTable } from "./unit-economics-table"
import { ModelFlow } from "./model-flow"
import { ModelTables } from "./model-tables"

const OPEN_KEY = "cc-bp-panel-open:"

function readOpen(projectId: string): boolean {
  try {
    return localStorage.getItem(OPEN_KEY + projectId) !== "0"
  } catch {
    return true
  }
}

/**
 * Business plan panel for `bp_summary.json` version 2 (data contract B v2) and
 * `bp_model_tables.json` (contract C). Read-only: every number comes from the
 * Excel model; this component only lays it out. Two selectors (scenario and
 * set-up) drive the set-up comparison, KPI tiles and criteria; the detailed
 * blocks are exported for one set-up (`setup.active_setup`) and say so when
 * another set-up is selected.
 */
export function BusinessPlanV2({
  projectId,
  bp,
  vaultDir,
  modelPath,
  modelExists,
  tablesAvailable,
}: {
  projectId: string
  bp: BpSummary
  vaultDir?: string | null
  modelPath?: string | null
  modelExists?: boolean
  tablesAvailable?: boolean
}) {
  const [open, setOpen] = useState(() => readOpen(projectId))
  const [scenario, setScenario] = useState<Scenario>("base")
  const [setupId, setSetupId] = useState<number | undefined>(bp.setup?.active_setup ?? bp.setups?.[0]?.id)
  const [peakOpen, setPeakOpen] = useState(false)
  const [tablesOpen, setTablesOpen] = useState(false)
  const [focus, setFocus] = useState<{ sheet: string; nonce: number } | null>(null)

  function toggleOpen() {
    setOpen((o) => {
      try {
        localStorage.setItem(OPEN_KEY + projectId, o ? "0" : "1")
      } catch {
        /* storage blocked: state just isn't remembered */
      }
      return !o
    })
  }

  function openSheet(sheet: string) {
    setTablesOpen(true)
    setFocus({ sheet, nonce: Date.now() })
  }

  function togglePeak() {
    setPeakOpen((o) => {
      if (!o) requestAnimationFrame(() => document.getElementById("bp-peak-funding")?.scrollIntoView({ block: "start" }))
      return !o
    })
  }

  const setups = bp.setups ?? []

  return (
    <Panel
      title="business plan"
      statusDotColor="accent"
      meta={
        <button type="button" onClick={toggleOpen} aria-expanded={open} className="inline-flex items-center gap-1 hover:text-text">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          {open ? "collapse" : "expand"}
        </button>
      }
    >
      {open && (
        <div className="space-y-5">
          {/* Selectors */}
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <div>
              <span className="label mb-1 block">scenario</span>
              <Toggle<Scenario>
                value={scenario}
                onChange={setScenario}
                options={SCENARIOS.map((s) => ({ value: s, label: SCENARIO_LABEL[s] }))}
              />
            </div>
            {setups.length > 0 && (
              <div className="min-w-[16rem] max-w-full">
                <span className="label mb-1 block">set-up</span>
                <Select value={setupId !== undefined ? String(setupId) : undefined} onValueChange={(v) => setSetupId(Number(v))}>
                  <SelectTrigger className="h-8" aria-label="operating set-up">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {setups.map((s) => (
                      <SelectItem key={s.id} value={String(s.id)}>
                        {s.id} · {s.label}
                        {s.id === bp.setup?.active_setup ? " (detailed)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <VerdictBar bp={bp} vaultDir={vaultDir} modelPath={modelPath} modelExists={modelExists} />
          <SetupsCompared bp={bp} scenario={scenario} setupId={setupId} onSelectSetup={setSetupId} />
          <section aria-label="key numbers" className="border-t border-border pt-5">
            <KpiTiles bp={bp} scenario={scenario} setupId={setupId} peakOpen={peakOpen} onTogglePeak={togglePeak} />
          </section>
          {peakOpen && <PeakFunding bp={bp} scenario={scenario} setupId={setupId} />}
          <CriteriaList bp={bp} scenario={scenario} setupId={setupId} />
          <WhyItFails bp={bp} scenario={scenario} setupId={setupId} />
          <Takeaways bp={bp} />
          <MonthlyCash bp={bp} scenario={scenario} setupId={setupId} />
          <AssumptionsTable bp={bp} scenario={scenario} vaultDir={vaultDir} />
          <LeversChart bp={bp} setupId={setupId} />
          <SensitivityHeatmap bp={bp} setupId={setupId} />
          <NeedsAndQuestions bp={bp} />
          <UnitEconomicsTable bp={bp} scenario={scenario} setupId={setupId} />
          <ModelFlow bp={bp} onOpenSheet={openSheet} />
          <ModelTables
            projectId={projectId}
            available={!!tablesAvailable}
            vaultDir={vaultDir}
            open={tablesOpen}
            onToggle={() => setTablesOpen((o) => !o)}
            focus={focus}
          />
        </div>
      )}
    </Panel>
  )
}
