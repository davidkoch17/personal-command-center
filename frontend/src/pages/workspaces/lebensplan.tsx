import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Toaster } from "@/components/ui/toaster"
import { toast } from "@/lib/toast-store"
import {
  computeV2,
  publishTargets,
  TARGETS_KEY,
  useDeleteScenario,
  useLifePlanBase,
  useLifePlanV2,
  usePromote,
  useSaveScenario,
  useSaveV2Inputs,
  useScenarios,
  type LifePlanInputs,
  type V2Inputs,
  type V2Result,
} from "@/hooks/useLifeplan"
import { PlanScreen, type CompareVersion } from "@/components/lifeplan/v3/plan-screen"
import { InputsScreen } from "@/components/lifeplan/v3/inputs-screen"
import { FreeAgeTrend } from "@/components/lifeplan/link/plan-link"
import "@/components/lifeplan/v3/lp3.css"

// v3 (09.12.2026): two tabs only. The old section components stay in
// components/lifeplan/v2 and are no longer listed here.
const BASE_ID = "__base__"
const TAB_KEY = "lebensplan.v3.tab"
const MAX_VERSIONS = 3
const SECTIONS: [string, string][] = [
  ["plan", "Plan"],
  ["inputs", "Inputs"],
]

function setIn<T>(obj: T, path: (string | number)[], value: unknown): T {
  const out = structuredClone(obj) as unknown as Record<string | number, unknown>
  let cur = out
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i]
    if (cur[key] == null || typeof cur[key] !== "object") cur[key] = typeof path[i + 1] === "number" ? [] : {}
    cur = cur[key] as Record<string | number, unknown>
  }
  cur[path[path.length - 1]] = value
  return out as unknown as T
}

function errText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  try {
    const parsed = JSON.parse(msg)
    return typeof parsed.detail === "string" ? parsed.detail : JSON.stringify(parsed.detail)
  } catch {
    return msg
  }
}

function dm(iso?: string | null): string {
  if (!iso) return ""
  const [, m, d] = iso.slice(0, 10).split("-")
  return `${d}.${m}.`
}

/** Standalone workspace (no AppShell): Lebensplan v3 (Plan + Inputs). */
export function Lebensplan() {
  const qc = useQueryClient()
  const baseQ = useLifePlanBase()
  const v2Q = useLifePlanV2()
  const scenQ = useScenarios()
  const saveScenario = useSaveScenario()
  const deleteScenario = useDeleteScenario()
  const promote = usePromote()
  const saveV2 = useSaveV2Inputs()
  const [tab, setTab] = useState<string>(() => {
    const stored = localStorage.getItem(TAB_KEY)
    return stored && SECTIONS.some(([k]) => k === stored) ? stored : "plan"
  })
  const [selected, setSelected] = useState<string>(BASE_ID)
  const [compareId, setCompareId] = useState<string>("")
  const [draft, setDraft] = useState<LifePlanInputs | null>(null)
  const [v2draft, setV2draft] = useState<V2Inputs | null>(null)
  const [v2result, setV2result] = useState<V2Result | null>(null)
  const [computing, setComputing] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    document.title = "Lebensplan"
  }, [])
  useEffect(() => {
    localStorage.setItem(TAB_KEY, tab)
  }, [tab])

  const scenarios = scenQ.data?.scenarios ?? []
  const selectedScenario = scenarios.find((s) => s.id === selected)
  const reference: LifePlanInputs | null =
    selected === BASE_ID ? (baseQ.data?.inputs ?? null) : (selectedScenario?.inputs ?? null)
  const v2reference: V2Inputs | null = v2Q.data
    ? selected === BASE_ID
      ? v2Q.data.v2
      : ((selectedScenario?.v2_inputs as V2Inputs | undefined) ?? v2Q.data.v2)
    : null

  // Initialise / switch the sandbox when the reference changes.
  const refKey = reference ? `${selected}:${JSON.stringify(reference)}` : ""
  const lastRef = useRef("")
  useEffect(() => {
    if (reference && refKey !== lastRef.current) {
      lastRef.current = refKey
      setDraft(structuredClone(reference))
    }
  }, [refKey, reference])
  const v2RefKey = v2reference ? `${selected}:${JSON.stringify(v2reference)}` : ""
  const lastV2Ref = useRef("")
  useEffect(() => {
    if (v2reference && v2RefKey !== lastV2Ref.current) {
      lastV2Ref.current = v2RefKey
      setV2draft(structuredClone(v2reference))
    }
  }, [v2RefKey, v2reference])

  // Debounced live recompute on every change.
  const seq = useRef(0)
  useEffect(() => {
    if (!draft || !v2draft) return
    const id = ++seq.current
    setComputing(true)
    const t = setTimeout(() => {
      computeV2(draft, v2draft)
        .then((r) => {
          if (id === seq.current) setV2result(r.v2)
        })
        .catch((e) => {
          if (id === seq.current) toast.error("Computation failed", errText(e))
        })
        .finally(() => {
          if (id === seq.current) setComputing(false)
        })
    }, 150)
    return () => clearTimeout(t)
  }, [draft, v2draft])

  const set = useCallback((path: (string | number)[], value: unknown) => {
    setDraft((d) => (d ? setIn(d, path, value) : d))
  }, [])
  const setV2 = useCallback((path: (string | number)[], value: unknown) => {
    setV2draft((d) => (d ? setIn(d, path, value) : d))
  }, [])

  const dirty = useMemo(
    () =>
      (!!draft && !!reference && JSON.stringify(draft) !== JSON.stringify(reference)) ||
      (!!v2draft && !!v2reference && JSON.stringify(v2draft) !== JSON.stringify(v2reference)),
    [draft, reference, v2draft, v2reference],
  )
  const excelDirty = !!draft && !!baseQ.data && JSON.stringify(draft) !== JSON.stringify(baseQ.data.inputs)

  // "Compare with…": the chosen version, computed without levers.
  const compareSc = scenarios.find((s) => s.id === compareId)
  const compareQ = useQuery({
    queryKey: ["lifeplan", "v3compare", compareId, compareSc?.updated ?? "", baseQ.dataUpdatedAt, v2Q.dataUpdatedAt],
    queryFn: () =>
      compareId === BASE_ID
        ? computeV2(baseQ.data!.inputs, v2Q.data!.v2, false)
        : computeV2(compareSc?.overrides ?? {}, (compareSc?.v2_inputs as V2Inputs | undefined) ?? v2Q.data!.v2, false),
    enabled: !!compareId && !!v2Q.data && !!baseQ.data && (compareId === BASE_ID || !!compareSc),
  })
  const compare: CompareVersion | null =
    compareId && compareQ.data
      ? { name: compareId === BASE_ID ? "Base" : (compareSc?.name ?? "version"), result: compareQ.data.v2 }
      : null

  // --- actions -------------------------------------------------------------
  const onSaveVersion = () => {
    if (!draft || !v2draft) return
    const name = window.prompt("Name this version", selectedScenario?.name ?? "")?.trim()
    if (!name) return
    const existing = scenarios.find((s) => s.name === name)
    if (!existing && scenarios.length >= MAX_VERSIONS) {
      toast.error("Max 3 versions", "Delete one first (pick it, then ×) or reuse a name to overwrite it.")
      return
    }
    saveScenario.mutate(
      { name, inputs: draft, id: existing?.id, v2_inputs: v2draft },
      {
        onSuccess: (s) => {
          toast.success(`Version "${s.name}" saved`)
          lastRef.current = `${s.id}:${JSON.stringify(s.inputs)}`
          if (s.v2_inputs) lastV2Ref.current = `${s.id}:${JSON.stringify(s.v2_inputs)}`
          setSelected(s.id)
        },
        onError: (e) => toast.error("Saving failed", errText(e)),
      },
    )
  }

  const onDeleteVersion = () => {
    if (!selectedScenario) return
    if (!window.confirm(`Delete version "${selectedScenario.name}"?`)) return
    deleteScenario.mutate(selectedScenario.id, {
      onSuccess: () => {
        toast.show("Version deleted")
        if (compareId === selectedScenario.id) setCompareId("")
        setSelected(BASE_ID)
      },
      onError: (e) => toast.error("Delete failed", errText(e)),
    })
  }

  const onSaveBase = async () => {
    if (!draft || !v2draft) return
    const msg = excelDirty
      ? "Save as base? lifeplan_v2.json is updated and the Excel inputs are written into the workbook (Excel must be closed). The targets for the other pages are published."
      : "Save as base? lifeplan_v2.json is updated (Excel unchanged) and the targets for the other pages are published."
    if (!window.confirm(msg)) return
    setSaving(true)
    try {
      await saveV2.mutateAsync(v2draft)
      if (excelDirty) await promote.mutateAsync(draft)
      const t = await publishTargets()
      qc.invalidateQueries({ queryKey: TARGETS_KEY })
      qc.invalidateQueries({ queryKey: ["lifeplan", "link"] })
      toast.success("Saved as the base", `Targets published${t?.published ? ` (${dm(t.published)})` : ""}`)
      setSelected(BASE_ID)
      scenQ.refetch()
    } catch (e) {
      toast.error("Saving the base failed", errText(e))
    } finally {
      setSaving(false)
    }
  }

  const onReset = () => {
    if (reference) setDraft(structuredClone(reference))
    if (v2reference) setV2draft(structuredClone(v2reference))
  }

  const openInputs = (card: string) => {
    setTab("inputs")
    setTimeout(() => document.getElementById(card)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60)
  }

  // --- render --------------------------------------------------------------
  if (baseQ.isError || v2Q.isError) {
    return (
      <Shell>
        <div className="lp3-card" style={{ color: "#B42318" }}>
          Could not load the life plan: {errText(baseQ.error ?? v2Q.error)}
        </div>
      </Shell>
    )
  }
  if (!draft || !baseQ.data || !v2draft || !v2result || !v2Q.data) {
    return (
      <Shell>
        <div className="lp3-card" style={{ color: "#5B6461" }}>
          Loading the plan…
        </div>
      </Shell>
    )
  }

  const baseLabel = `Base ${dm(v2Q.data.updated)}`.trim()
  return (
    <Shell>
      {/* header */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>Lebensplan</h1>
          <div className="lp3-tabs" role="tablist">
            {SECTIONS.map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={`lp3-tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </div>
          {computing && <span style={{ fontSize: 12, color: "#5B6461" }}>computing…</span>}
          {dirty && (
            <span style={{ fontSize: 12, background: "#FDF1E3", color: "#8A4B08", borderRadius: 999, padding: "3px 9px", fontWeight: 600 }}>
              unsaved changes
            </span>
          )}
        </div>
        {tab === "plan" ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}>
            <span style={{ color: "#5B6461" }}>Version</span>
            <select className="lp3-select" value={selected} onChange={(ev) => setSelected(ev.target.value)} aria-label="Version">
              <option value={BASE_ID}>{baseLabel}</option>
              {scenarios.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.name}
                </option>
              ))}
            </select>
            {selectedScenario && (
              <button type="button" className="lp3-btn" onClick={onDeleteVersion} aria-label="Delete version" title="Delete this version">
                ×
              </button>
            )}
            <select className="lp3-select" value={compareId} onChange={(ev) => setCompareId(ev.target.value)} aria-label="Compare with">
              <option value="">Compare with…</option>
              <option value={BASE_ID}>{baseLabel}</option>
              {scenarios.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.name}
                </option>
              ))}
            </select>
            <button type="button" className="lp3-btn" onClick={onSaveVersion} disabled={saveScenario.isPending}>
              Save version
            </button>
            <button type="button" className="lp3-btn-dark" onClick={onSaveBase} disabled={saving}>
              Save as base (publishes targets)
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8, fontSize: 13 }}>
            <button type="button" className="lp3-btn" onClick={onReset} disabled={!dirty}>
              Reset to base
            </button>
            <button type="button" className="lp3-btn-dark" onClick={onSaveBase} disabled={saving}>
              Save as base
            </button>
          </div>
        )}
      </div>

      {tab === "plan" ? (
        <PlanScreen
          result={v2result}
          v1={draft}
          v2={v2draft}
          setV1={set}
          setV2={setV2}
          actual={v2Q.data.actual ?? []}
          compare={compare}
          next3State={(v2Q.data.next3_state ?? {}) as Record<string, unknown>}
          onOpenInputs={openInputs}
          freeTrend={<FreeAgeTrend />}
        />
      ) : (
        <InputsScreen
          result={v2result}
          base={v2Q.data.result}
          v1={draft}
          v2={v2draft}
          setV1={set}
          setV2={setV2}
          pages={v2Q.data.pages}
          catalog={v2Q.data.catalog}
          onOpenPurchases={() => {
            setTab("plan")
            setTimeout(() => document.getElementById("purchases")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60)
          }}
        />
      )}
    </Shell>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="lp3" style={{ minHeight: "100vh" }}>
      <div className="lp3-wrap">{children}</div>
      <Toaster />
    </div>
  )
}
