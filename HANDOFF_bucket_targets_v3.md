# Handoff: bucket targets v3 (50 / 30 / 20, no crypto)

David decided a new target allocation on 2026-10-23 (source: vault `1_Projects/01_Portfolio_Management/investing_area/Investment_Philosophy.md` § 0, already updated).
Update the dashboard to match. Flag every deviation instead of resolving it silently.

## New targets

| Bucket key (unchanged) | New target | New display label |
|---|---|---|
| `etf_foundation` | 0.50 | ETF Foundation |
| `wild_cards` | 0.30 | Other-market ETFs |
| `single_stocks` | 0.20 | Single Stocks & Wild Cards |
| `crypto` | 0.00 | Crypto |

**Keep the bucket KEYS as they are**: data/positions.json, ticker_buckets.yaml and history all use them. Only targets and labels change. AIFS.DE / GRID.DE / G2X.DE stay mapped to `wild_cards`, which now means "Other-market ETFs".

## Changes

1. `core/config.py`: `BUCKET_TARGETS` → values above; `BUCKET_LABELS` → labels above; update the comment block (no more "LOCKED 49/21/24/6", no more "Crypto > 30% trim").
2. `modules/finance/decision_support.py`:
   - delete the local duplicate `BUCKET_TARGETS` (line ~67) and `BUCKET_LABELS` (line ~302); import both from `core.config` (one source of truth);
   - `BUCKET_DRIFT_TOLERANCE` 0.04 → 0.05 (±5 pp agreed on every bucket);
   - the "crypto > 30% → trim to 24%" special rule: target is now 0%, so replace it with "any crypto held → recommend selling it into ETF Foundation" (or remove it if the generic drift rule already does that; say which).
3. Frontend: find hardcoded bucket labels/targets in `charts/theme.ts`, `finance/bucket-cell.tsx`, `finance/decisions-panel.tsx`, `networth/networth-donut.tsx`, `portfolio/constraints-modal.tsx`, `portfolio/deployment-plan-modal.tsx`, `hooks/useNetworth.ts`, `hooks/usePortfolioHub.ts`. Use the new labels; read targets from the API where possible instead of hardcoding 49/21/24/6.
4. `config/ticker_buckets.yaml` header comment: update bucket descriptions and percentages.
5. Grep the whole repo (excluding node_modules) for other leftovers: `0.49`, `0.21`, `0.24`, `0.06`, `49%`, `24%`, "Wild Cards".
6. Tests: update expectations tied to the old targets (e.g. `tests/test_decision_support.py` ~L154 crypto trim, ~L216 `0.49 * 10000`). Run the full suite + `tsc`; report counts.

## Also commit (separate commit, already in the working tree)

The 2026-10-18 path fix after the vault restructure: `INVESTING_PATH` → `1_Projects/01_Portfolio_Management/investing_area`, `FINANCE_TRACKER_FILE` → `.../finance_tracker/Finance Tracker/Finance_Tracker.xlsx`, plus 7 modules that hardcoded `4_Areas/Investing`. Run tests on it first.

## Done when

- Bucket strip / donut / decisions show 50 / 30 / 20 / 0 with the new labels
- Decisions tab shows SOL as "sell" and AIFS/GRID/G2X sleeve as over target
- Tests + tsc green, two commits made, this file deleted
