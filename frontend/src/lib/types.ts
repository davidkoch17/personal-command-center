/**
 * API type definitions — hand-mirrored from `backend/models/schemas.py`.
 * Keep in sync with the Pydantic models. Endpoints that wrap pandas frames or
 * free-form vault structures return generic `Record<string, unknown>` shapes.
 */

// --- Tasks ------------------------------------------------------------------
export interface Task {
  text: string
  checked: boolean
  section: string // "This week" / "Next week" / "Bigger items" / etc.
  line_index: number
  is_task?: boolean // false for plain dated preview bullets (e.g. Next week)
}

// --- Hard dates -------------------------------------------------------------
export interface HardDate {
  date: string // ISO YYYY-MM-DD
  label: string
  raw: string
}

export interface TaskToggleRequest {
  section: string
  line_index: number
}

export interface TaskAddRequest {
  section: string
  text: string
}

// --- Projects ---------------------------------------------------------------
export type ProjectStatus =
  | "on_track"
  | "needs_attention"
  | "at_risk"
  | "done"
  | "unknown"

export interface ProjectCard {
  id: string // "01", "02", ...
  name: string
  status: ProjectStatus
  status_emoji: string // legacy from MD; UI may ignore
  status_text: string
  big_milestone?: string | null
  big_milestone_date?: string | null // ISO date
  next_step?: string | null
  folder: string
  flow?: string | null // "A" | "B"
  has_agents?: boolean
  // Projects pillar enrichment (Phase E)
  phase?: string | null
  open_task_count?: number
  top_task?: string | null
  last_activity?: string | null // ISO datetime
}

export interface BriefingCard {
  date?: string | null // ISO YYYY-MM-DD
  title: string
  path?: string
  excerpt?: string
  count?: number
}

export interface ProjectLogEntry {
  note: string
}

// --- Venture agents (config-driven manifests, Page 4 Layer B) ---------------
export interface VentureAgent {
  key: string
  label: string
  description: string
  cadence_days?: number | null
  health: "ok" | "due" | "failed" | "never"
  last_run_at?: string | null
  last_run_id?: string | null
  last_run_status?: string | null
}

export interface VentureAgents {
  venture: string | null
  has_manifest: boolean
  agents: VentureAgent[]
}

export interface VentureRun {
  run_id: string
  agent_key: string
  status?: string | null
  at?: string | null
  result?: string | null
  error?: string | null
}

export interface ProjectNextStepToggleRequest {
  line_index: number
}

export interface ProjectCreateRequest {
  name: string
  flow?: string
  seed?: string
}

/** Free-form deep-dive workspace payload (vault-structure dependent). */
export type ProjectWorkspace = Record<string, unknown>

// --- Ideas ------------------------------------------------------------------
export interface IdeaCard {
  name: string
  stages_complete: number
  progress: number // 0-12
  state: Record<string, unknown>
  next_stage?: string | null // first missing/stale stage key, null if complete
}

export interface KilledIdea {
  name: string
  reason: string
}

export interface IdeaCreateRequest {
  name: string
  brief_text: string
}

export interface StageRunRequest {
  stage_key: string
}

export type IdeaDecision = "Pursue" | "Park" | "Kill"

export interface IdeaDecisionRequest {
  decision: IdeaDecision
  reason?: string
}

export interface IdeaOverridesRequest {
  text: string
}

export type IdeaWorkspace = Record<string, unknown>

// --- Inbox ------------------------------------------------------------------
export interface InboxCaptureRequest {
  content: string
  source?: string
}

export type InboxAction = "archive" | "delete" | "move" | "convert_to_task"

export interface InboxActionRequest {
  action: InboxAction
  project_id?: string | null // for "move"
  section?: string | null // for "convert_to_task"
  title?: string | null // for "convert_to_task"
}

// --- Portfolio --------------------------------------------------------------
export interface Holding {
  ticker: string
  name: string
  type: string
  quantity?: number | null
  avg_cost?: number | null
  current_price?: number | null
  market_value?: number | null
  pnl_since_bought_pct?: number | null
  pnl_ytd_pct?: number | null
  pnl_last_week_pct?: number | null
  currency: string
}

export interface PortfolioSnapshot {
  total_value: number
  position_count: number
  last_snapshot_date?: string | null
  holdings: Record<string, unknown>[]
}

// --- Money ------------------------------------------------------------------
export interface MoneySnapshot {
  cash_balance?: number | null
  net_worth?: number | null
  net_worth_breakdown: Record<string, unknown>
  monthly_burn?: number | null
  runway_months?: number | null
}

export interface TaxScenarioRequest {
  scenario_description: string
  save_to_project?: string | null
}

// --- Watchlist --------------------------------------------------------------
export interface WatchlistAddRequest {
  ticker: string
  name?: string
  notes?: string
  /** Target section in Watchlist.md: "tier1"/"tier2", a Tier-3 letter "A".."N", or "adhoc". */
  section?: string
}

export interface WatchlistHypothesisRequest {
  hypothesis: string
}

// --- Brand ------------------------------------------------------------------
export interface BrandVideoCreateRequest {
  title: string
  platform: string
  concept?: string
}

export interface BrandSkillRequest {
  skill: string // e.g. "generate_hook_variants"
  question?: string | null // only for ask_claude_about_video
}

export interface BrandStageMoveRequest {
  stage?: string | null // omit to advance to the next stage
}

export interface BrandEditRequest {
  video_name?: string | null
  note?: string | null
}

// --- Career -----------------------------------------------------------------
export interface CareerSkillRequest {
  skill: string // quiz_technicals / mock_interview / deal_note / ...
  arg?: string | null
  context?: string | null // for career_letter_draft
}

export type CareerChecklist = "onboarding" | "technicals"

export interface CareerChecklistToggleRequest {
  checklist: CareerChecklist
  index: number
}

// --- Background runs --------------------------------------------------------
export interface RunStatus {
  run_id: string
  label?: string | null
  status: string
  started_at?: string | null
  completed_at?: string | null
  failed_at?: string | null
  log_file?: string | null
  result?: string | null
  error?: string | null
  detail?: string | null
}

export interface RunLaunchResponse {
  run_id: string
  pid?: number | null
  label: string
  log_file?: string | null
  status_file?: string | null
  launched_at?: string | null
}

// --- Skills -----------------------------------------------------------------
export interface SkillRunRequest {
  args?: Record<string, unknown>
  label?: string | null
}

// --- Search -----------------------------------------------------------------
export interface SearchResult {
  relative_path: string
  snippet: string
  match_count: number
  mtime?: string | null
}

export interface SearchResponse {
  query: string
  results: SearchResult[]
}

// --- Knowledge base (3 - Knowledge/, Datenvertrag D) --------------------------
/** A resolved [[link]] to a topic or hypothesis, possibly in another project. */
export interface KnowledgeRef {
  title: string
  kind: "topic" | "hypothesis"
  project_id: string
  id: string | null
  archived: boolean
}

/** A `sources` / `models` / `reading` entry: a vault file (`path`) or a web page (`url`). */
export interface KnowledgeSource {
  path: string | null // vault-relative
  url: string | null
  label: string
  name: string // file name, or the host for a url
  folder: string | null // parent folder of a vault file
  exists: boolean
  kind: string // file extension ("pdf", "xlsx", "md", …) or "web"
}

export interface KnowledgeReadingItem extends KnowledgeSource {
  minutes: number | null
  why: string | null
}

/** One `## ` section of a v2 deep note, in file order. */
export interface KnowledgeSection {
  title: string
  slug: string
  md: string
}

interface KnowledgeNoteBase {
  title: string
  file: string
  vault_path: string | null
  project_id: string
  area: string
  status: string | null
  updated: string | null
  tickers: string[]
  sources: KnowledgeSource[]
  intro: string | null
  my_view_md: string
  my_view_empty: boolean
  new: boolean
  /** "deep" = v2 note rendered from `sections`; "v1" = the original layout. */
  format: "deep" | "v1"
  sections: KnowledgeSection[]
  read_minutes: number | null
  models: KnowledgeSource[]
  reading: KnowledgeReadingItem[]
}

export interface KnowledgeTopic extends KnowledgeNoteBase {
  kind: "topic"
  parent: string | null
  parent_ref: KnowledgeRef | null
  role: "hub" | "sub"
  takeaway: string | null
  pinned: boolean
  archived: boolean
  related: string[]
  related_refs: KnowledgeRef[]
  children: KnowledgeRef[]
  hypothesis_refs: KnowledgeRef[]
  key_visual: string | null
  key_visual_exists: boolean
  key_points: string[]
  details_md: string
  open_questions: string[]
  open_questions_md: string
}

export interface KnowledgeHypothesis extends KnowledgeNoteBase {
  kind: "hypothesis"
  id: string
  status: "proposed" | "open" | "supported" | "weakened" | "rejected"
  origin: string | null
  proposed: boolean
  links: string[]
  link_refs: KnowledgeRef[]
  statement_md: string
  evidence_for: string[]
  evidence_against: string[]
  confirm_refute_md: string
  probability: string | null
  kill_criteria: string[]
}

export type KnowledgeNote = KnowledgeTopic | KnowledgeHypothesis

export interface KnowledgeNextStep {
  tag: string
  text: string
  topic: string | null
  topic_ref: KnowledgeRef | null
}

export type KnowledgeNodeKind = "root" | "topic" | "hypothesis" | "ticker" | "external"

export interface KnowledgeGraphNode {
  id: string
  kind: KnowledgeNodeKind
  label: string
  title?: string
  role?: "hub" | "sub" | "archived"
  area?: string
  new?: boolean
  pinned?: boolean
  deep?: boolean
  takeaway?: string | null
  hyp_id?: string | null
  status?: string
  proposed?: boolean
  ticker?: string
  on_watchlist?: boolean
  project_id?: string
  ref_kind?: "topic" | "hypothesis"
}

export type KnowledgeEdgeKind = "tree" | "related" | "cross" | "archive" | "hypothesis" | "ticker"

export interface KnowledgeGraphEdge {
  id: string
  source: string
  target: string
  kind: KnowledgeEdgeKind
}

export interface KnowledgeLatest extends KnowledgeRef {
  updated: string | null
  new: boolean
  key_points: string[]
  format: "deep" | "v1"
  /** Deep notes: first ~3 sentences of "Short version" (else the takeaway); v1: null. */
  summary: string | null
}

export interface KnowledgeWatchlistLink {
  ticker: string
  on_watchlist: boolean
  topics: string[]
  hypotheses: { id: string; title: string }[]
}

export interface KnowledgeReadingNow {
  title: string
  author: string | null
  topics: string[]
}

export interface ProjectKnowledge {
  exists: boolean
  project_id: string
  name: string
  area: string
  last_update: string | null
  changed_titles: string[]
  changelog: { date: string; text: string }[]
  where_we_stand: { updated: string | null; paragraphs_md: string[]; next: KnowledgeNextStep[] }
  topics: KnowledgeTopic[]
  hypotheses: KnowledgeHypothesis[]
  latest: KnowledgeLatest[]
  archive: KnowledgeRef[]
  default_topic: string | null
  graph: { nodes: KnowledgeGraphNode[]; edges: KnowledgeGraphEdge[] }
  watchlist_links?: KnowledgeWatchlistLink[]
  reading_now?: KnowledgeReadingNow[]
  warnings: string[]
}

/** `Data/<name>.chart.json` (Datenvertrag D v2). */
export interface KnowledgeChartSpec {
  title?: string
  subtitle?: string
  type?: "bar" | "line" | "stacked-bar" | "area"
  x: string[]
  series: { name: string; values: (number | null)[] }[]
  unit?: string
  highlight_x?: string[]
  y_min?: number
  source?: string
  note?: string
}

/** `Data/<name>.scenario.json` (Datenvertrag D v2). */
export interface KnowledgeScenarioSpec {
  title?: string
  model?: string
  run_date?: string
  default?: string
  scenarios: {
    id: string
    label: string
    assumptions?: [string, string][]
    chart?: string | null
    outputs?: [string, string][]
  }[]
  grid?: KnowledgeHeatGridSpec
}

export interface KnowledgeHeatGridSpec {
  title?: string
  row_label?: string
  rows: string[]
  col_label?: string
  cols: string[]
  values: (number | null)[][]
  unit?: string
  better?: "higher" | "lower"
  highlight?: [number, number]
}
