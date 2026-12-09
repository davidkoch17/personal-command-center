import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueries } from "@tanstack/react-query";
import { FileSpreadsheet, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/toaster";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast-store";
import {
  computeV2,
  openExcel,
  useDeleteScenario,
  useLifePlanBase,
  useLifePlanV2,
  usePromote,
  useSaveScenario,
  useSaveV2Inputs,
  useScenarios,
  type LifePlanInputs,
  type LifePlanResult,
  type V2Inputs,
  type V2Result,
} from "@/hooks/useLifeplan";
import { DriversPanel } from "@/components/lifeplan/drivers-panel";
import {
  CareerChart,
  CompareChart,
  COMPARE_COLORS,
  FlowsChart,
  WealthChart,
} from "@/components/lifeplan/charts";
import {
  DreamCosts,
  MilestonesTable,
  TimelineTable,
} from "@/components/lifeplan/tables";
import { eur, eurM, eurShort } from "@/components/lifeplan/format";
import { TodaySection } from "@/components/lifeplan/v2/today-section";
import { NeartermSection } from "@/components/lifeplan/v2/nearterm-section";
import { DreamSection } from "@/components/lifeplan/v2/dream-section";
import { CareerSection } from "@/components/lifeplan/v2/career-section";
import { FounderSection } from "@/components/lifeplan/v2/founder-section";
import { TimelineSection } from "@/components/lifeplan/v2/timeline-section";
import { LeversSection } from "@/components/lifeplan/v2/levers-section";
import { DecisionsSection } from "@/components/lifeplan/v2/decisions-section";
import { OverviewSection } from "@/components/lifeplan/v2/overview-section";
import { DetailsLink, ageText } from "@/components/lifeplan/v2/common";

const BASE_ID = "__base__";
const CURRENT_ID = "__current__";
const TAB_KEY = "lebensplan.tab";
// one-time switch of the stored tab to the new Overview (09.12.2026)
const TAB_RESET_KEY = "lebensplan.tab.overview-reset";
const SECTIONS: [string, string][] = [
  ["overview", "Overview"],
  ["today", "Today"],
  ["next", "Next 3 years"],
  ["dream", "Dream life"],
  ["career", "Career"],
  ["company", "Own company"],
  ["timeline", "Timeline"],
  ["levers", "Levers"],
  ["decisions", "Decisions"],
  ["compare", "Compare scenarios"],
  ["excel", "Excel check (v1)"],
];

type CompareItem = {
  name: string;
  result: LifePlanResult;
  v2: V2Result | undefined;
};

function setIn<T>(obj: T, path: (string | number)[], value: unknown): T {
  const out = structuredClone(obj) as unknown as Record<
    string | number,
    unknown
  >;
  let cur = out;
  for (const key of path.slice(0, -1))
    cur = cur[key] as Record<string | number, unknown>;
  cur[path[path.length - 1]] = value;
  return out as unknown as T;
}

function errText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  try {
    const parsed = JSON.parse(msg);
    return typeof parsed.detail === "string"
      ? parsed.detail
      : JSON.stringify(parsed.detail);
  } catch {
    return msg;
  }
}

/** Standalone workspace (no AppShell): interactive life / wealth plan. */
export function Lebensplan() {
  const baseQ = useLifePlanBase();
  const v2Q = useLifePlanV2();
  const scenQ = useScenarios();
  const saveScenario = useSaveScenario();
  const deleteScenario = useDeleteScenario();
  const promote = usePromote();
  const saveV2 = useSaveV2Inputs();
  const [tab, setTab] = useState<string>(() => {
    if (!localStorage.getItem(TAB_RESET_KEY)) {
      localStorage.setItem(TAB_RESET_KEY, "1");
      return "overview";
    }
    const stored = localStorage.getItem(TAB_KEY);
    return stored && SECTIONS.some(([k]) => k === stored) ? stored : "overview";
  });
  const [v2draft, setV2draft] = useState<V2Inputs | null>(null);
  const [v2result, setV2result] = useState<V2Result | null>(null);

  const [selected, setSelected] = useState<string>(BASE_ID);
  const [draft, setDraft] = useState<LifePlanInputs | null>(null);
  const [result, setResult] = useState<LifePlanResult | null>(null);
  const [computing, setComputing] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [scenarioName, setScenarioName] = useState("");
  const [compareIds, setCompareIds] = useState<string[]>([CURRENT_ID, BASE_ID]);

  useEffect(() => {
    document.title = "Lebensplan";
  }, []);

  const scenarios = scenQ.data?.scenarios ?? [];
  const selectedScenario = scenarios.find((s) => s.id === selected);
  const reference: LifePlanInputs | null =
    selected === BASE_ID
      ? (baseQ.data?.inputs ?? null)
      : (selectedScenario?.inputs ?? null);
  const v2reference: V2Inputs | null = v2Q.data
    ? selected === BASE_ID
      ? v2Q.data.v2
      : ((selectedScenario?.v2_inputs as V2Inputs | undefined) ?? v2Q.data.v2)
    : null;

  useEffect(() => {
    localStorage.setItem(TAB_KEY, tab);
  }, [tab]);

  // Initialise / switch the playground when the reference changes.
  const refKey = reference ? `${selected}:${JSON.stringify(reference)}` : "";
  const lastRef = useRef("");
  useEffect(() => {
    if (reference && refKey !== lastRef.current) {
      lastRef.current = refKey;
      setDraft(structuredClone(reference));
    }
  }, [refKey, reference]);

  const v2RefKey = v2reference
    ? `${selected}:${JSON.stringify(v2reference)}`
    : "";
  const lastV2Ref = useRef("");
  useEffect(() => {
    if (v2reference && v2RefKey !== lastV2Ref.current) {
      lastV2Ref.current = v2RefKey;
      setV2draft(structuredClone(v2reference));
    }
  }, [v2RefKey, v2reference]);

  // Debounced recompute on every change.
  const seq = useRef(0);
  useEffect(() => {
    if (!draft || !v2draft) return;
    const id = ++seq.current;
    setComputing(true);
    const t = setTimeout(() => {
      computeV2(draft, v2draft)
        .then((r) => {
          if (id === seq.current) {
            setResult(r.result);
            setV2result(r.v2);
          }
        })
        .catch((e) => {
          if (id === seq.current) toast.error("Computation failed", errText(e));
        })
        .finally(() => {
          if (id === seq.current) setComputing(false);
        });
    }, 150);
    return () => clearTimeout(t);
  }, [draft, v2draft]);

  const set = useCallback((path: (string | number)[], value: unknown) => {
    setDraft((d) => (d ? setIn(d, path, value) : d));
  }, []);
  const setV2 = useCallback((path: (string | number)[], value: unknown) => {
    setV2draft((d) => (d ? setIn(d, path, value) : d));
  }, []);

  const v1Dirty = useMemo(
    () =>
      !!draft &&
      !!reference &&
      JSON.stringify(draft) !== JSON.stringify(reference),
    [draft, reference],
  );
  const v2Dirty = useMemo(
    () =>
      !!v2draft &&
      !!v2reference &&
      JSON.stringify(v2draft) !== JSON.stringify(v2reference),
    [v2draft, v2reference],
  );
  const dirty = v1Dirty || v2Dirty;
  // Excel needs a write only if the inputs differ from the Excel itself.
  const excelDirty =
    !!draft &&
    !!baseQ.data &&
    JSON.stringify(draft) !== JSON.stringify(baseQ.data.inputs);

  // --- comparison: compute saved scenarios on demand -------------------------
  const compareScenarioIds = compareIds.filter(
    (id) => id !== CURRENT_ID && id !== BASE_ID,
  );
  const compareQueries = useQueries({
    queries: compareScenarioIds.map((id) => {
      const sc = scenarios.find((s) => s.id === id);
      return {
        queryKey: [
          "lifeplan",
          "compare",
          id,
          sc?.updated ?? "",
          baseQ.dataUpdatedAt,
          v2Q.dataUpdatedAt,
        ],
        queryFn: () =>
          computeV2(
            sc?.overrides ?? {},
            (sc?.v2_inputs as V2Inputs | undefined) ?? v2Q.data?.v2 ?? {},
            false,
          ),
        enabled: !!sc && !!v2Q.data,
      };
    }),
  });
  const compareSeries = compareIds
    .map((id) => {
      if (id === CURRENT_ID)
        return result
          ? {
              name: dirty ? "Current view (unsaved)" : "Current view",
              result,
              v2: v2result ?? undefined,
            }
          : null;
      if (id === BASE_ID)
        return baseQ.data
          ? { name: "Base", result: baseQ.data.result, v2: v2Q.data?.result }
          : null;
      const idx = compareScenarioIds.indexOf(id);
      const d = compareQueries[idx]?.data;
      const sc = scenarios.find((s) => s.id === id);
      return d && sc
        ? { name: sc.name, result: d.result, v2: d.v2 as V2Result | undefined }
        : null;
    })
    .filter((x): x is CompareItem => x !== null);

  const toggleCompare = (id: string) =>
    setCompareIds((ids) =>
      ids.includes(id)
        ? ids.filter((x) => x !== id)
        : ids.length >= 3
          ? ids
          : [...ids, id],
    );

  // --- actions -------------------------------------------------------------
  const onSave = () => {
    if (!draft || !scenarioName.trim()) return;
    const existing = scenarios.find((s) => s.name === scenarioName.trim());
    saveScenario.mutate(
      {
        name: scenarioName.trim(),
        inputs: draft,
        id: existing?.id,
        v2_inputs: v2draft ?? undefined,
      },
      {
        onSuccess: (s) => {
          toast.success(`Scenario "${s.name}" saved`);
          setSaveOpen(false);
          lastRef.current = `${s.id}:${JSON.stringify(s.inputs)}`;
          if (s.v2_inputs)
            lastV2Ref.current = `${s.id}:${JSON.stringify(s.v2_inputs)}`;
          setSelected(s.id);
        },
        onError: (e) => toast.error("Saving failed", errText(e)),
      },
    );
  };

  const onDelete = () => {
    if (!selectedScenario) return;
    if (!window.confirm(`Delete scenario "${selectedScenario.name}"?`)) return;
    deleteScenario.mutate(selectedScenario.id, {
      onSuccess: () => {
        toast.show("Scenario deleted");
        setCompareIds((ids) => ids.filter((x) => x !== selectedScenario.id));
        setSelected(BASE_ID);
      },
      onError: (e) => toast.error("Delete failed", errText(e)),
    });
  };

  const onPromote = async () => {
    if (!draft || !v2draft) return;
    try {
      await saveV2.mutateAsync(v2draft);
      if (excelDirty) {
        const r = await promote.mutateAsync(draft);
        toast.success(
          "Saved as the base",
          `Excel: ${r.changed.length} cells · backup ${r.backup.split(/[\\/]/).pop()} · lifeplan_v2.json updated`,
        );
      } else {
        toast.success(
          "Saved as the base",
          "lifeplan_v2.json updated (Excel unchanged)",
        );
      }
      setPromoteOpen(false);
      setSelected(BASE_ID);
      scenQ.refetch();
    } catch (e) {
      toast.error("Saving the base failed", errText(e));
    }
  };

  const onOpenExcel = () =>
    openExcel()
      .then(() => toast.show("Opening Excel"))
      .catch((e) => toast.error("Could not open Excel", errText(e)));

  // --- render --------------------------------------------------------------
  if (baseQ.isError || v2Q.isError) {
    return (
      <Shell>
        <div className="panel text-sm text-danger">
          Could not load the life plan: {errText(baseQ.error ?? v2Q.error)}
        </div>
      </Shell>
    );
  }
  if (!draft || !result || !baseQ.data || !v2draft || !v2result || !v2Q.data) {
    return (
      <Shell>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-[480px] w-full" />
      </Shell>
    );
  }

  const s = result.summary;
  const v = v2result;
  const pages = v2Q.data.pages;
  const ms = Object.fromEntries(
    v.timeline.milestones.map((m) => [m.key, m.age]),
  );
  const sectionProps = { v2: v2draft, setV2, pages };
  return (
    <Shell>
      {/* 1. Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="page-title">Life plan</h1>
          <span className="text-xs text-text-label">
            All amounts in today's money
          </span>
          {pages.index && (
            <DetailsLink pages={pages} page="index" label="All module pages" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={selected} onValueChange={setSelected}>
            <SelectTrigger className="h-8 w-[220px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={BASE_ID}>Base (Excel + v2)</SelectItem>
              {scenarios.map((sc) => (
                <SelectItem key={sc.id} value={sc.id}>
                  {sc.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {dirty && (
            <span className="rounded-sm bg-warning/15 px-2 py-1 text-[11px] text-warning">
              Unsaved changes
            </span>
          )}
          {computing && (
            <span className="text-[11px] text-text-label">computing…</span>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={!dirty}
            onClick={() => {
              if (reference) setDraft(structuredClone(reference));
              if (v2reference) setV2draft(structuredClone(v2reference));
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setScenarioName(selectedScenario?.name ?? "");
              setSaveOpen(true);
            }}
          >
            <Save className="h-3.5 w-3.5" /> Save scenario
          </Button>
          {selectedScenario && (
            <Button
              size="sm"
              variant="ghost"
              onClick={onDelete}
              aria-label="Delete scenario"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setPromoteOpen(true)}
          >
            <Upload className="h-3.5 w-3.5" /> Als Basis übernehmen
          </Button>
          <Button size="sm" variant="ghost" onClick={onOpenExcel}>
            <FileSpreadsheet className="h-3.5 w-3.5" /> Open Excel
          </Button>
        </div>
      </div>

      {/* 2. KPI cards (v2 plan) */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Kpi
          label="Free at today's spending"
          value={ms.free_today == null ? "not by 75" : `age ${ms.free_today}`}
          tone={ms.free_today == null ? "danger" : "success"}
        />
        <Kpi
          label="EUR 1m"
          value={ms.m1 == null ? "not by 75" : `age ${ms.m1}`}
        />
        <Kpi
          label="Net worth at 40"
          value={eurM(v.timeline.net_worth_at["40"])}
          title={eur(v.timeline.net_worth_at["40"])}
        />
        <Kpi
          label="Net worth at 50"
          value={eurM(v.timeline.net_worth_at["50"])}
          title={eur(v.timeline.net_worth_at["50"])}
        />
        <Kpi label="Dream target" value={eurM(v.dream.result.target)} />
        <Kpi
          label="Dream reached"
          value={ms.dream == null ? "not by 75" : `age ${ms.dream}`}
          tone={ms.dream == null ? "danger" : "success"}
        />
        <Kpi
          label="Buffer full"
          value={v.nearterm.plan.buffer_full ?? "not reached"}
          tone={v.nearterm.plan.buffer_full ? undefined : "danger"}
        />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap [&>button]:normal-case">
          {SECTIONS.map(([k, l]) => (
            <TabsTrigger
              key={k}
              value={k}
              className={cn(
                k === "overview" &&
                  "mb-1 mr-2 rounded-md border-b-0 bg-accent px-4 text-[15px] font-bold text-white hover:bg-accent/90 hover:text-white data-[state=active]:text-white data-[state=active]:ring-2 data-[state=active]:ring-accent/40 data-[state=active]:ring-offset-2 data-[state=active]:ring-offset-bg",
                k === "excel" &&
                  "ml-auto text-text-label data-[state=active]:border-text-label data-[state=active]:text-text-secondary",
              )}
            >
              {l}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview">
          <OverviewSection
            result={v}
            decisions={v2Q.data.decisions}
            onOpenTab={(t) => {
              setTab(t);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </TabsContent>
        <TabsContent value="today">
          <TodaySection {...sectionProps} result={v} />
        </TabsContent>
        <TabsContent value="next">
          <NeartermSection
            {...sectionProps}
            result={v}
            catalog={v2Q.data.catalog}
          />
        </TabsContent>
        <TabsContent value="dream">
          <DreamSection
            {...sectionProps}
            result={v}
            catalog={v2Q.data.catalog}
            inputs={draft}
            set={set}
          />
        </TabsContent>
        <TabsContent value="career">
          <CareerSection {...sectionProps} result={v} />
        </TabsContent>
        <TabsContent value="company">
          <FounderSection {...sectionProps} result={v} />
        </TabsContent>
        <TabsContent value="timeline">
          <TimelineSection {...sectionProps} result={v} />
        </TabsContent>
        <TabsContent value="levers">
          <LeversSection {...sectionProps} result={v} />
        </TabsContent>
        <TabsContent value="decisions">
          <DecisionsSection decisions={v2Q.data.decisions} pages={pages} />
        </TabsContent>
        <TabsContent value="compare">
          <div className="panel">
            <div className="mb-3 flex flex-wrap gap-2">
              {[
                { id: CURRENT_ID, name: "Current view" },
                { id: BASE_ID, name: "Base" },
                ...scenarios,
              ].map((o) => {
                const on = compareIds.includes(o.id);
                const idx = compareIds.indexOf(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => toggleCompare(o.id)}
                    disabled={!on && compareIds.length >= 3}
                    className={cn(
                      "flex items-center gap-1.5 rounded-sm border px-2 py-1 text-xs transition-colors disabled:opacity-40",
                      on
                        ? "border-accent text-text"
                        : "border-border text-text-secondary hover:text-text",
                    )}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-[2px]"
                      style={{
                        background: on ? COMPARE_COLORS[idx] : "transparent",
                        border: on ? "none" : "1px solid currentColor",
                      }}
                    />
                    {o.name}
                  </button>
                );
              })}
              <span className="self-center text-[11px] text-text-label">
                max. 3
              </span>
            </div>
            {compareSeries.length > 0 ? (
              <>
                <CompareTable series={compareSeries} />
                <div className="mt-4 text-[11px] font-medium tracking-wider text-text-label">
                  Excel model (v1) net worth
                </div>
                <CompareChart series={compareSeries} />
              </>
            ) : (
              <p className="text-xs text-text-label">Pick scenarios.</p>
            )}
          </div>
        </TabsContent>
        <TabsContent value="excel">
          <p className="mb-3 rounded-sm border border-border bg-bg-panel px-3 py-2 text-xs text-text-label">
            Old Excel engine: spending is a share of the dream budget, so its
            numbers differ from v2.
          </p>
          <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            <Kpi
              label="Target wealth (Excel)"
              value={eurShort(s.target)}
              title={eur(s.target)}
            />
            <Kpi
              label="Target reached at"
              value={
                s.goal_age == null
                  ? "not by 75"
                  : `${s.goal_age} (${s.goal_year})`
              }
              tone={s.goal_age == null ? "danger" : "success"}
            />
            {[40, 45, 50].map((age) => (
              <Kpi
                key={age}
                label={`Net worth at ${age}`}
                value={eurShort(s.net_worth_at[String(age)])}
                title={eur(s.net_worth_at[String(age)])}
              />
            ))}
            <Kpi
              label="Lowest liquid"
              value={eurShort(s.min_liquid)}
              title={eur(s.min_liquid)}
              tone={s.min_liquid < 0 ? "danger" : undefined}
            />
            <Kpi
              label="Warning years"
              value={String(s.warnings)}
              tone={s.warnings > 0 ? "danger" : "success"}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
            <aside className="lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:pr-1">
              <DriversPanel
                inputs={draft}
                set={set}
                live={baseQ.data.live_wealth}
              />
            </aside>
            <div className="min-w-0 space-y-4">
              <div className="panel">
                <WealthChart result={result} />
              </div>
              <div className="panel">
                <Tabs defaultValue="timeline">
                  <TabsList className="[&>button]:normal-case">
                    <TabsTrigger value="timeline">Zeitachse</TabsTrigger>
                    <TabsTrigger value="flows">
                      Einkommen und Ausgaben
                    </TabsTrigger>
                    <TabsTrigger value="milestones">Meilensteine</TabsTrigger>
                    <TabsTrigger value="career">Karriere</TabsTrigger>
                    <TabsTrigger value="costs">Traumleben-Kosten</TabsTrigger>
                  </TabsList>
                  <TabsContent value="timeline">
                    <TimelineTable result={result} />
                  </TabsContent>
                  <TabsContent value="flows">
                    <FlowsChart result={result} />
                  </TabsContent>
                  <TabsContent value="milestones">
                    <MilestonesTable result={result} />
                  </TabsContent>
                  <TabsContent value="career">
                    <CareerChart result={result} />
                  </TabsContent>
                  <TabsContent value="costs">
                    <DreamCosts inputs={draft} result={result} set={set} />
                  </TabsContent>
                </Tabs>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save scenario</DialogTitle>
            <DialogDescription>
              Saves Excel inputs and v2 inputs together. The same name
              overwrites the existing scenario.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={scenarioName}
            onChange={(e) => setScenarioName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onSave()}
            placeholder="e.g. Zurich at 29 + creep 10"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSaveOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={onSave}
              disabled={!scenarioName.trim() || saveScenario.isPending}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={promoteOpen} onOpenChange={setPromoteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Make this the base?</DialogTitle>
            <DialogDescription>
              The v2 inputs are saved to lifeplan_v2.json (backup first).
              {excelDirty
                ? " The Excel inputs changed too: they are written into Traumleben_Plan.xlsx (formulas stay, backup in the backup folder). Excel must be closed."
                : " The Excel inputs are unchanged, so the Excel is not touched."}
            </DialogDescription>
          </DialogHeader>
          {excelDirty &&
            (draft.career.bonus_factor !== 1 ||
              draft.career.md_age != null ||
              draft.start.wealth_source === "dashboard") && (
              <p className="text-xs text-text-secondary">
                Bonus factor / MD slider are folded into the career table
                {draft.start.wealth_source === "dashboard" &&
                baseQ.data.live_wealth
                  ? `; start wealth = ${eur(baseQ.data.live_wealth.total)} (dashboard)`
                  : ""}
                .
              </p>
            )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPromoteOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={onPromote}
              disabled={promote.isPending || saveV2.isPending}
            >
              Save as base
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-bg p-4 text-text sm:p-6">
      <div className="mx-auto max-w-[1600px] space-y-4">{children}</div>
      <Toaster />
    </div>
  );
}

function Kpi({
  label,
  value,
  title,
  tone,
}: {
  label: string;
  value: string;
  title?: string;
  tone?: "danger" | "success";
}) {
  return (
    <div className="panel !p-3" title={title}>
      <div className="text-[11px] font-medium tracking-wider text-text-label mb-1">
        {label}
      </div>
      <div
        className={cn(
          "font-mono text-lg font-semibold tabular-nums",
          tone === "danger" && "text-danger",
          tone === "success" && "text-success",
        )}
      >
        {value}
      </div>
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function partnerText(pp: any): string {
  if (!pp?.on) return "off";
  const kids = (pp.kids ?? []).filter((k: number | null) => k != null);
  return `on · ${pp.together}/${pp.married} · ${eurShort(pp.gross)} · kids ${kids.length ? kids.join(", ") : "none"}`;
}

function CompareTable({ series }: { series: CompareItem[] }) {
  const age = (v: number | null | undefined) => ageText(v);
  const msAge = (r: CompareItem, key: string) =>
    r.v2?.timeline.milestones.find((m) => m.key === key)?.age;
  const rows: [string, (r: CompareItem) => string][] = [
    ["Partner income", (r) => partnerText(r.v2?.inputs.plan?.partner)],
    ["Free at today's spending", (r) => age(msAge(r, "free_today"))],
    [
      "Free while she keeps working",
      (r) =>
        r.v2?.inputs.plan?.partner?.on ? age(msAge(r, "free_partner")) : "–",
    ],
    ["EUR 1m", (r) => age(msAge(r, "m1"))],
    ["Grünwald house affordable", (r) => age(msAge(r, "house"))],
    ["Dream target", (r) => eurM(r.v2?.dream.result.target)],
    ["Dream reached", (r) => age(msAge(r, "dream"))],
    ...[30, 40, 50].map(
      (a) =>
        [
          `Net worth at ${a}`,
          (r: CompareItem) => eurM(r.v2?.timeline.net_worth_at[String(a)]),
        ] as [string, (r: CompareItem) => string],
    ),
    ["Buffer full", (r) => r.v2?.nearterm.plan.buffer_full ?? "–"],
    [
      "Excel model: target reached at",
      (r) =>
        r.result.summary.goal_age == null
          ? "not by 75"
          : String(r.result.summary.goal_age),
    ],
    [
      "Excel model: net worth at 50",
      (r) => eurShort(r.result.summary.net_worth_at["50"]),
    ],
    ["Excel model: warning years", (r) => String(r.result.summary.warnings)],
  ];
  return (
    <div className="mt-3 overflow-auto rounded border border-border">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border">
            <th className="px-2 py-1.5 text-left font-medium text-text-label">
              Metric
            </th>
            {series.map((s, j) => (
              <th
                key={j}
                className="px-2 py-1.5 text-right font-medium"
                style={{ color: COMPARE_COLORS[j] }}
              >
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, f]) => (
            <tr key={label} className="border-b border-border/50">
              <td className="px-2 py-1 text-text-secondary">{label}</td>
              {series.map((s, j) => (
                <td
                  key={j}
                  className="px-2 py-1 text-right font-mono tabular-nums"
                >
                  {f(s)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
