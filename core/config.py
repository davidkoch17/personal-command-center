"""Central configuration: paths, env loading."""
import logging
from pathlib import Path
from dotenv import load_dotenv
import os

load_dotenv()


def get_logger(name: str) -> logging.Logger:
    """Return a module logger (centralized so handlers can be tuned here later)."""
    return logging.getLogger(name)

VAULT_PATH = Path(r"C:\Users\david\OneDrive\1 - Home")
SYSTEM_PATH = VAULT_PATH / "99 - System"
PROJECTS_PATH = VAULT_PATH / "1 - Projects"
INBOX_PATH = VAULT_PATH / "0 - Inbox"
READING_LIST_PATH = VAULT_PATH / "1 - Projects" / "7 - Learning" / "1 - Reading" / "Reading_List.md"
TASKS_FILE = SYSTEM_PATH / "Task_Command_Center.md"
PROJECT_INDEX_FILE = SYSTEM_PATH / "Project_Index.md"

# --- Personal Admin to-dos (single source of truth, shared with chat-Claude) --
# Lives in OneDrive so the Personal Admin chat project can edit the same file via
# the OneDrive connector. Override with TODOS_FILE in .env.
TODOS_FILE = Path(
    os.getenv(
        "TODOS_FILE",
        str(PROJECTS_PATH / "5 - Personal Admin" / "5 - Routines" / "todos.json"),
    )
)
# --- Time tracking (focus timer, per project) ----------------------------------
# Next to todos.json; chat-Claude reads it for the weekly review. Override with
# TIME_LOG_FILE in .env (dev/test use a scratch copy).
TIME_LOG_FILE = Path(
    os.getenv(
        "TIME_LOG_FILE",
        str(PROJECTS_PATH / "5 - Personal Admin" / "5 - Routines" / "time_log.json"),
    )
)
# --- Lebensplan (life / wealth plan) ------------------------------------------
# David's Excel model lives outside the vault, next to the repo. The Excel holds
# the base assumptions; named scenarios live in a JSON beside it. Override any of
# the three in .env (like TODOS_FILE).
LIFEPLAN_DIR = Path(
    os.getenv("LIFEPLAN_DIR", r"C:\Users\david\Desktop\Claude Code\Lebensplan")
)
LIFEPLAN_XLSX = Path(os.getenv("LIFEPLAN_XLSX", str(LIFEPLAN_DIR / "Traumleben_Plan.xlsx")))
LIFEPLAN_SCENARIOS = Path(
    os.getenv("LIFEPLAN_SCENARIOS", str(LIFEPLAN_DIR / "scenarios.json"))
)
# v2: inputs without an Excel cell + decision points; the M0-M6 module pages
# (HTML specs, served by GET /api/lifeplan/v2/pages/{name}).
LIFEPLAN_V2_FILE = Path(os.getenv("LIFEPLAN_V2_FILE", str(LIFEPLAN_DIR / "lifeplan_v2.json")))
LIFEPLAN_PAGES_DIR = Path(os.getenv(
    "LIFEPLAN_PAGES_DIR",
    str(VAULT_PATH / "1 - Projects" / "4 - Career" / "1 - Career Plan" / "2 - Life Plan"),
))
# Focus header on /today (1-3 statements David picks, linked to life-plan pages).
FOCUS_FILE = Path(os.getenv("FOCUS_FILE", str(LIFEPLAN_PAGES_DIR / "focus.json")))

# Project groups on /projects (frontmatter `group` in each `_overview.md`), in
# display order. Projects without a (known) group are shown last under "Other".
PROJECT_GROUPS: tuple[str, ...] = ("Career", "Capital · Investments", "Capital · Business", "Life")
PROJECT_GROUP_OTHER = "Other"

# Ideas hub (/ideas): one folder per idea with a MASTER.md.
IDEAS_PATH = PROJECTS_PATH / "8 - Ideas"
# Group blocks on /ideas (MASTER.md frontmatter `group`), in display order.
IDEA_GROUPS: tuple[str, ...] = ("Content & Media", "Services", "Products & Brands", "Real Assets & Operations")
IDEA_GROUP_OTHER = "Other"

# Due-date push reminders via ntfy (modules/todos/reminders.py). The topic name
# is the only secret — anyone who knows it can read the pushes. Empty = off.
NTFY_TOPIC = os.getenv("NTFY_TOPIC", "").strip()
NTFY_SERVER = os.getenv("NTFY_SERVER", "https://ntfy.sh").strip()

# --- Finance source file (read-only; single source of truth) ----------------
# All personal-finance analysis reads from this one workbook. Legacy banking /
# investment Excel files are NOT used.
# Moved in the 2026-10-17 vault restructure (was 2_Personal/09_Finance Tracker/).
PORTFOLIO_PROJECT_PATH = PROJECTS_PATH / "1 - Portfolio Management"
FINANCE_TRACKER_FILE = (
    PORTFOLIO_PROJECT_PATH / "1 - Finance Tracker" / "1 - Tracker" / "Finance_Tracker.xlsx"
)

# Generated data that lives in the repo (NOT the vault).
REPO_ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = REPO_ROOT / "data"
WATCHLIST_FILE = DATA_DIR / "watchlist.json"

# --- Phase 15a finance foundation -------------------------------------------
# New sophisticated finance data layer (positions + transactions + price cache).
# All live in the repo's ``data/`` dir, NOT the vault, and are gitignored.
POSITIONS_FILE = DATA_DIR / "positions.json"
TRANSACTIONS_FILE = DATA_DIR / "transactions.jsonl"
PRICE_CACHE_DIR = DATA_DIR / "price_cache"

# Manual override for a month's TR contribution figure (modules/finance/
# tr_contributions.py), for months where the inferred estimate is flagged
# unreliable and David enters the real number by hand.
CONTRIBUTION_OVERRIDES_FILE = DATA_DIR / "contribution_overrides.json"

# --- Phase B: net worth + history -------------------------------------------
# Excel import drops live in the vault inbox; the parser maps them to the
# generated finance CSVs below. The CSVs (like positions.json/transactions.jsonl)
# live in the repo's ``data/`` dir, NOT the vault, written via Python file I/O.
FINANCE_IMPORTS_DIR = INBOX_PATH / "Finance_Imports"        # David drops Amex/bank .xlsx here
IMPORT_PROFILES_FILE = REPO_ROOT / "config" / "import_profiles.yaml"
EXPENSES_CSV = DATA_DIR / "expenses.csv"                    # date, amount_eur, category, source, raw_description, imported_from_file
INCOME_CSV = DATA_DIR / "income.csv"                        # date, amount_eur, source, raw_description
NETWORTH_DAILY_CSV = DATA_DIR / "networth_daily.csv"        # date, bank_total, portfolio_total_eur, crypto_total_eur, debts_total, net_worth_eur
POSITIONS_DAILY_CSV = DATA_DIR / "positions_daily.csv"      # date, ticker, qty, price_eur, value_eur, cost_basis_eur
# Chunk 9.7 — Net Worth pillar milestone target(s). David edits this yaml by
# hand to set/retire goals; see modules.finance.networth.compute_milestone_projection.
NETWORTH_TARGETS_FILE = REPO_ROOT / "config" / "networth_targets.yaml"
REALIZED_TRADES_CSV = DATA_DIR / "realized_trades.csv"      # ticker, date_bought, date_sold, qty, buy_price_eur, sell_price_eur, fees_eur, realized_gain_eur, holding_days

# --- Phase A: capture pipeline (iOS Shortcut -> OneDrive inbox -> SQLite) -----
# Two iOS shortcuts drop a media file + sidecar JSON into these vault inbox
# folders; the polling watcher ingests them into the captures DB.
NEWS_CAPTURES_PATH = INBOX_PATH / "News_Captures"   # images / screenshots
VOICE_NOTES_PATH = INBOX_PATH / "Voice_Notes"       # voice notes
# SQLite is the source of truth for captures (filtering, status mutation,
# capture->many-tickers relations). Lives in the repo's data/ dir (NOT OneDrive),
# gitignored as per-machine personal data. Always written via Python (sqlite3).
CAPTURES_DB = DATA_DIR / "captures.db"
CAPTURE_WATCHER_INTERVAL_SECONDS = 60

# Tesseract OCR (deu+eng). The binary installs to Program Files; the German
# language pack lives in a user-writable tessdata dir (Program Files needs admin
# to write into). Both overridable via env for the second laptop / other setups.
TESSERACT_EXE = Path(
    os.getenv("TESSERACT_EXE", r"C:\Program Files\Tesseract-OCR\tesseract.exe")
)
TESSERACT_TESSDATA_DIR = Path(
    os.getenv("TESSERACT_TESSDATA_DIR", r"C:\Users\david\AppData\Local\Tesseract-OCR\tessdata")
)
TESSERACT_LANG = "deu+eng"

# Known projects Claude may tag a capture with (LOCKED in the v3 build spec § b).
CAPTURE_KNOWN_PROJECTS = ["K&E", "Ulli/Acebuche", "Immos", "Personal Brand"]

# Benchmark universe for performance/risk comparisons. Keys are stable handles;
# ``ticker`` is the yfinance symbol used to pull the benchmark return series.
BENCHMARKS: dict[str, dict[str, str]] = {
    "SPY": {"name": "S&P 500", "ticker": "^GSPC"},
    "MSCI_WORLD": {"name": "MSCI World", "ticker": "URTH"},
    "DAX": {"name": "DAX 40", "ticker": "^GDAXI"},
    "STOXX_600": {"name": "STOXX Europe 600", "ticker": "^STOXX"},
}
DEFAULT_BENCHMARK = "MSCI_WORLD"

# Single source of truth for the risk-free rate used by Sharpe/Sortino (risk.py),
# CAPM expected returns and max-Sharpe optimization (optimization.py), and the
# CML/distance-from-frontier callout (Chunk 3). Was a repeated ``0.04`` literal
# in five places before Chunk 3 — Chunk 8 is expected to expose this as UI
# config; until then every caller imports this one name rather than each
# carrying its own copy of the number.
DEFAULT_RISK_FREE_RATE = 0.04

# Four-bucket allocation framework — LOCKED in Investment_Philosophy.md § 0.
# Targets are fractions of total portfolio value. Drift thresholds + trigger
# alerts mirror the philosophy doc (Crypto > 30% trim, ETF < 45% rebalance).
BUCKET_TARGETS: dict[str, float] = {
    "etf_foundation": 0.49,
    "single_stocks": 0.21,
    "crypto": 0.24,
    "wild_cards": 0.06,
}
BUCKET_LABELS: dict[str, str] = {
    "etf_foundation": "ETF Foundation",
    "single_stocks": "Single Stocks",
    "crypto": "Crypto",
    "wild_cards": "Wild Cards",
}
# Chunk 2.5 — seed ticker->bucket map (modules.finance.buckets.infer_bucket).
# Manual per-position overrides live in data/positions.json instead (Position
# .bucket), never here — see buckets.py's resolve_bucket for the precedence.
TICKER_BUCKETS_FILE = REPO_ROOT / "config" / "ticker_buckets.yaml"

# Chunk 4 — Single Stock tab. Manual peer lists live in a small YAML the
# PATCH /peers/{ticker} endpoint writes (empty = every ticker auto-derives);
# yfinance ``.info`` snapshots are cached as parquet so fundamentals (which move
# slowly) don't hammer yfinance on every page load.
PEER_OVERRIDES_FILE = REPO_ROOT / "config" / "peer_overrides.yaml"
FUNDAMENTALS_CACHE_DIR = DATA_DIR / "fundamentals_cache"
FUNDAMENTALS_TTL_SECONDS = 24 * 3600
PEER_MARKET_CAP_BAND = 0.5   # peers must sit within ±50% of the subject's market cap
DEFAULT_PEER_COUNT = 4

# Chunk 6 — 50/30/20 lump-sum deployment plans (one JSON object per line).
DEPLOYMENT_PLANS_FILE = DATA_DIR / "deployment_plans.jsonl"

# Chunk 9 — Anlage KAP / Verlustverrechnungstopf / Vorabpauschale (German tax extensions).
# Prior-year loss carryforwards per pot: manual (we don't have past years' realized
# history), so this is a small user-editable store, same pattern as
# CONTRIBUTION_OVERRIDES_FILE above. {"aktien": float, "sonstige": float, "spekulation_23": float}.
TAX_CARRYFORWARDS_FILE = DATA_DIR / "tax_carryforwards.json"
# Per-ETF Vorabpauschale metadata (thesaurierend/ausschüttend + Teilfreistellung) — yfinance
# doesn't reliably expose this for European ETFs, so David tags each one by hand.
ETF_METADATA_FILE = REPO_ROOT / "config" / "etf_metadata.yaml"
# Base rate (Basiszins) for the Vorabpauschale formula, set by the BMF each January.
# David updates this yaml as new rates are published; see config/basiszins.yaml.
BASISZINS_FILE = REPO_ROOT / "config" / "basiszins.yaml"

# Drift bands (absolute percentage-point deviation from target): within ``ok`` is
# green, within ``warn`` is amber, beyond is red.
BUCKET_DRIFT_OK = 0.02   # ±2 pp
BUCKET_DRIFT_WARN = 0.05  # 2–5 pp

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")

# --- Investing / vault research paths ---------------------------------------
# Moved in the 2026-10-17 vault restructure (was 4_Areas/Investing/).
INVESTING_PATH = PORTFOLIO_PROJECT_PATH / "2 - Investing"
HYPOTHESIS_TRACKER_FILE = INVESTING_PATH / "1 - Notes" / "Hypothesis_Tracker.md"
WATCHLIST_UNIVERSE_FILE = INVESTING_PATH / "1 - Notes" / "Watchlist.md"
INVESTMENT_PHILOSOPHY_FILE = INVESTING_PATH / "1 - Notes" / "Investment_Philosophy.md"
MARKET_BRIEFS_DIR = INVESTING_PATH / "2 - Market Briefs"
POSITION_NOTES_DIR = INVESTING_PATH / "Position Notes"
DECISION_LOG_FILE = SYSTEM_PATH / "Decision_Log.md"

# --- Phase C: research engine ------------------------------------------------
# Home for every research-skill report. Each run writes BOTH a polished .docx
# deep-dive AND a machine-readable .json sidecar (the dashboard reads the JSON,
# never parses Word) to:
#   Stock_Reports/<TARGET>/<YYYY-MM-DD>_<TARGET>.{docx,json}
# (stock-analysis uses the bare ticker basename per the v3 spec; other research
# skills suffix the skill key so same-day reports for one ticker never collide.)
STOCK_REPORTS_DIR = INVESTING_PATH / "3 - Stock Reports"
# Declarative catalogue of every skill + agent (repo config, NOT vault).
SKILLS_REGISTRY_FILE = REPO_ROOT / "config" / "skills_registry.yaml"

# Career / brand workspace anchors.
CAREER_PATH = PROJECTS_PATH / "4 - Career"
ONBOARDING_FILE = CAREER_PATH / "3 - Evercore" / "1 - Vertrag und Onboarding" / "Onboarding.md"
CAREER_STRATEGY_PATH = CAREER_PATH / "1 - Career Plan"
PERSONAL_MEMORY_FILE = SYSTEM_PATH / "Personal_Memory.md"
BRAND_PATH = CAREER_PATH / "4 - Personal Brand"
BRAND_VIDEOS_PATH = BRAND_PATH / "Video Ideas"

# Default save target for generic tax scenarios (real-estate ones go to Immos, etc.).
STEUERN_SCENARIOS_PATH = PROJECTS_PATH / "5 - Personal Admin" / "6 - Steuern" / "Scenarios"

# --- Surplus split (Mehrkontenmodell Phase 1/2) ------------------------------
# Moved here from frontend/src/components/portfolio/overview-tab.tsx, which
# still hardcodes its own copy — remove that copy once the surplus-split
# logic is wired up to read from this config instead.
NOTGROSCHEN_TARGET = 4000            # emergency-buffer (Tagesgeld) target, €
SPLIT_RATIO_TO_RESERVE = 0.70        # share of surplus routed to the reserve; remainder -> investments
INVESTABLE_INCOME_TYPES = ["salary", "freelance"]   # Income sheet Types that count as surplus
SAVINGS_RATE_MIN_INCOME = 200        # below this monthly investable income (€), savings rate is "n/a" not a misleading %

# Fixed vs. variable classification of Excel Transactions-sheet categories (see
# the Categories sheet). Fixed = committed monthly costs; variable = discretionary.
# Categories not listed here default to "variable".
EXPENSE_CATEGORY_TYPE: dict[str, str] = {
    "Rent": "fixed",
    "Insurance": "fixed",
    "Subscriptions": "fixed",
    "Utilities": "fixed",
    "Groceries": "variable",
    "Restaurants": "variable",
    "Dining": "variable",
    "Shopping": "variable",
    "Transport": "variable",
    "Travel": "variable",
    "Health": "variable",
    "Entertainment": "variable",
    "Taxes & Fees": "variable",
    "Other": "variable",
}

# --- Cash Flow pillar (modules/finance/cashflow.py) --------------------------
# Ledger-backed income/expense tracker, fed by David handing Claude raw bank/
# card statements, receipts, and screenshots directly (parsed + appended, not
# an in-app upload flow) — replaces manual Excel Transactions/Income entry as
# the source of truth for this pillar. Net worth / holdings stay Excel-sourced
# (modules.finance.money) and are untouched by this store.
CASHFLOW_TRANSACTIONS_FILE = DATA_DIR / "cashflow_transactions.jsonl"
# Manual monthly snapshot of the Notgroschen (Tagesgeld reserve) account
# balance — David reports the figure by hand (no automated bank feed yet),
# replacing the old Excel Bank sheet's "Reserve Balance (€)" column.
CASHFLOW_RESERVE_BALANCE_FILE = DATA_DIR / "cashflow_reserve_balance.json"
# Lebensplan v3: published targets of the saved base + dated history (one JSON per line)
LIFEPLAN_TARGETS_FILE = Path(os.getenv("LIFEPLAN_TARGETS_FILE", str(DATA_DIR / "lifeplan_targets.json")))
LIFEPLAN_TARGETS_HISTORY = Path(os.getenv("LIFEPLAN_TARGETS_HISTORY",
                                          str(DATA_DIR / "lifeplan_targets_history.jsonl")))
# Lebensplan v3 monthly check (1st of each month): free age, dream age, net worth vs plan.
LIFEPLAN_CHECK_HISTORY = Path(os.getenv("LIFEPLAN_CHECK_HISTORY", str(DATA_DIR / "lifeplan_check_history.jsonl")))
CASHFLOW_GOAL_FILE = DATA_DIR / "cashflow_goal.json"          # {"monthly_savings_goal": float}
CASHFLOW_BUDGET_FILE = DATA_DIR / "cashflow_budget.json"      # {category: target_amount}
# Persisted override for the Notgroschen reserve target (default NOTGROSCHEN_TARGET
# above), settable from the Cash Flow Overview tab's "Set target" editor.
CASHFLOW_RESERVE_TARGET_FILE = DATA_DIR / "cashflow_reserve_target.json"  # {"target": float}
# Hand-maintained snapshot of current cash-account balances (Overview accounts
# strip) — {"accounts": [{"name", "balance", "is_reserve"}]}. Separate from
# CASHFLOW_RESERVE_BALANCE_FILE above, which is a per-month history feeding the
# reserve/invest split; this is "where cash sits right now".
CASHFLOW_ACCOUNTS_FILE = DATA_DIR / "cashflow_accounts.json"
# Manual override for forward_forecast()'s recurring-income assumption — e.g.
# David's known upcoming salary before any "Salary" category rows exist in
# the ledger yet. {"monthly_amount": float}
CASHFLOW_EXPECTED_INCOME_FILE = DATA_DIR / "cashflow_expected_income.json"

# --- Cash Flow alerts engine (Phase 10) --------------------------------------
# A category counts as "spiking" once it exceeds this multiple of its trailing
# 3-month average (2x -> a 100 percentage-point delta).
CASHFLOW_ALERT_CATEGORY_SPIKE_MULTIPLIER = 2.0
# Runway alert fires once total-cash runway drops below this many months.
CASHFLOW_ALERT_RUNWAY_MONTHS = 2.0
# "reserve nearly full" fires once the remaining gap to target drops to/below
# this many euros — close enough to be worth flagging, not just noise.
CASHFLOW_ALERT_RESERVE_NEAR_FULL = 500

CASHFLOW_EXPENSE_CATEGORIES = [
    "Rent", "Groceries", "Dining", "Transport", "Travel", "Subscriptions",
    "Utilities", "Insurance", "Health", "Shopping", "Entertainment",
    "Taxes & Fees", "Other", "Work Meal (Reimbursed)", "Rent Pass-Through",
]
CASHFLOW_INCOME_CATEGORIES = [
    "Salary", "Bonus", "Freelance", "Reimbursement", "Gift", "Interest", "Other",
    "Rent Pass-Through", "Work Meal (Reimbursed)",
]
# Income categories that count as real earned surplus for the reserve/invest
# split — excludes reimbursements/gifts/interest, which are money moving or
# being made whole rather than new investable income.
CASHFLOW_INVESTABLE_INCOME_CATEGORIES = ["Salary", "Bonus", "Freelance"]
# Categories that are real money movement but not *personal* income/spend —
# the work pays back a meal, or a roommate pays back their share of rent David
# fronts in full — so they're excluded from the category breakdown / totals /
# spike alerts that are meant to answer "what did I actually spend/earn",
# while staying visible on the Transactions tab for auditability. Checked on
# both directions (monthly_expenses_by_category + monthly_income_by_category),
# since "Rent Pass-Through" appears on both sides of the ledger (David's
# expense when he fronts the rent, the roommate's income when they pay it
# back).
CASHFLOW_EXCLUDE_FROM_PERSONAL = ["Work Meal (Reimbursed)", "Rent Pass-Through"]

# --- System checkpoints (modules/system/checkpoints.py) -----------------------
# Durable "we are here" markers recorded when a period (e.g. a month) is
# reconciled and closed out — so a future session can answer "where did we
# leave off" without re-deriving it from the ledgers.
CHECKPOINTS_FILE = DATA_DIR / "checkpoints.jsonl"
CHECKPOINTS_NOTE = SYSTEM_PATH / "Command_Center_Checkpoints.md"


# --- Info-barrier mode (Evercore) -------------------------------------------
# Once David starts at Evercore, personal investing in advised names/sectors is
# restricted. The dashboard dims those features. Auto-engages on the start date;
# can be forced on/off via the INFO_BARRIER env var (set from the Settings page).
EVERCORE_START_DATE = "2026-07-01"


def info_barrier_active() -> bool:
    """True if today is on/after Evercore start, or forced on via ``INFO_BARRIER``.

    ``INFO_BARRIER`` env values: ``on`` (force), ``off`` (force), ``auto`` (date-based).
    """
    from datetime import date

    mode = os.getenv("INFO_BARRIER", "auto").strip().lower()
    if mode == "on":
        return True
    if mode == "off":
        return False
    return date.today().isoformat() >= EVERCORE_START_DATE


def restricted_tickers() -> set[str]:
    """Names/tickers under an active advisory restriction (env ``RESTRICTED_TICKERS``).

    Comma-separated, upper-cased. Empty by default.
    """
    raw = os.getenv("RESTRICTED_TICKERS", "")
    return {t.strip().upper() for t in raw.split(",") if t.strip()}


def is_restricted(name: str | None) -> bool:
    """Whether a holding/ticker is restricted for personal research right now.

    Returns False unless the info-barrier is active. When active with an explicit
    ``RESTRICTED_TICKERS`` list, only listed names match. When active with NO list,
    everything is treated as restricted (compliance-safe default until David
    whitelists specific names).
    """
    if not info_barrier_active():
        return False
    listed = restricted_tickers()
    if not listed:
        return True
    nu = (name or "").upper()
    return any(tok in nu or nu in tok for tok in listed if nu)


def set_env_var(key: str, value: str) -> None:
    """Persist ``KEY=value`` to the repo ``.env`` and apply to the live process.

    Used by the Settings page (e.g. the info-barrier toggle). Rewrites an existing
    line or appends a new one; other lines are preserved.
    """
    env_path = REPO_ROOT / ".env"
    lines = env_path.read_text(encoding="utf-8").splitlines() if env_path.exists() else []
    prefix = f"{key}="
    replaced = False
    for i, line in enumerate(lines):
        if line.strip().startswith(prefix):
            lines[i] = f"{key}={value}"
            replaced = True
            break
    if not replaced:
        lines.append(f"{key}={value}")
    env_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.environ[key] = value
