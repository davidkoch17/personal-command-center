import { Fragment, useMemo, useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import type { BpSummary, Scenario } from "@/hooks/useProjectOverview"
import { cn } from "@/lib/utils"
import { BpBlock, SourceLink } from "./shared"
import { SCENARIOS, SCENARIO_LABEL, num } from "./format"

type Assumption = NonNullable<BpSummary["assumptions"]>[number]

function Rows({ rows, scenario, vaultDir }: { rows: Assumption[]; scenario: Scenario; vaultDir?: string | null }) {
  return (
    <>
      {rows.map((a) => (
        <tr key={a.key} className="border-t border-border align-top">
          <td className="py-1.5 pr-3 text-text">
            {a.label}
            {a.unit && <span className="ml-1 text-[11px] text-text-label">{a.unit}</span>}
          </td>
          {SCENARIOS.map((sc) => (
            <td
              key={sc}
              className={cn("px-2 py-1.5 text-right font-mono tabular-nums", sc === scenario ? "bg-bg-panel-hover font-semibold text-text" : "text-text-secondary")}
            >
              {num(a[sc] ?? null, 3)}
            </td>
          ))}
          <td className="min-w-[14rem] px-2 py-1.5 text-xs text-text-secondary">{a.comment}</td>
          <td className="py-1.5 pl-2 text-xs">
            <SourceLink src={a.source} vaultDir={vaultDir} />
          </td>
        </tr>
      ))}
    </>
  )
}

function Head({ scenario }: { scenario: Scenario }) {
  return (
    <thead>
      <tr className="text-[11px] text-text-label">
        <th className="py-1 pr-3 text-left font-medium">Assumption</th>
        {SCENARIOS.map((sc) => (
          <th key={sc} className={cn("px-2 py-1 text-right font-medium", sc === scenario && "text-text")}>
            {SCENARIO_LABEL[sc]}
          </th>
        ))}
        <th className="px-2 py-1 text-left font-medium">Comment</th>
        <th className="py-1 pl-2 text-left font-medium">Source</th>
      </tr>
    </thead>
  )
}

/**
 * Block 7 — key assumptions (the `key_drivers` first), with an expander for
 * all assumptions grouped by section. Sources: URLs open in the browser,
 * relative `.md` paths open in Obsidian (relative to the JSON folder).
 */
export function AssumptionsTable({ bp, scenario, vaultDir }: { bp: BpSummary; scenario: Scenario; vaultDir?: string | null }) {
  const [all, setAll] = useState(false)
  const list = bp.assumptions ?? []
  const byKey = useMemo(() => new Map(list.map((a) => [a.key, a])), [list])
  const key = (bp.key_drivers ?? []).map((k) => byKey.get(k)).filter((a): a is Assumption => !!a)
  const sections = useMemo(() => {
    const out: [string, Assumption[]][] = []
    for (const a of list) {
      const last = out.find(([s]) => s === a.section)
      if (last) last[1].push(a)
      else out.push([a.section, [a]])
    }
    return out
  }, [list])
  if (!list.length) return null

  return (
    <BpBlock title="key assumptions" meta={`${key.length} key drivers of ${list.length}`}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <Head scenario={scenario} />
          <tbody>
            <Rows rows={key.length ? key : list.slice(0, 10)} scenario={scenario} vaultDir={vaultDir} />
          </tbody>
        </table>
      </div>
      <button
        type="button"
        onClick={() => setAll((o) => !o)}
        aria-expanded={all}
        className="mt-3 inline-flex items-center gap-1 text-xs text-text-secondary hover:text-text"
      >
        {all ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        All {list.length} assumptions
      </button>
      {all && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <Head scenario={scenario} />
            <tbody>
              {sections.map(([section, rows]) => (
                <Fragment key={section}>
                  <tr>
                    <td colSpan={6} className="bg-bg-panel-hover px-2 py-1 text-xs font-semibold text-text">
                      {section}
                    </td>
                  </tr>
                  <Rows rows={rows} scenario={scenario} vaultDir={vaultDir} />
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </BpBlock>
  )
}
