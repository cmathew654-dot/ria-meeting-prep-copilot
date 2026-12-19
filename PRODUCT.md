# AdvisorPrep — Product Contract

## What it is
A browser-local pre-meeting brief, tax-bucket cash-raise calculator, and human-gated review workbook for registered investment advisors (RIAs). Runs entirely on synthetic household fixtures or a user-supplied local CSV. Zero server calls, zero live CRM writes, zero custodian execution.

## Primary user & moment
An advisor sitting down 15 minutes before a client review (`2:00 PM PT` with the `Chen Family Trust`, for example) who needs to answer three practical questions fast:
1. What has to happen in this meeting (remaining RMD, fee drag, wash-sale locks, concentration)?
2. Where does the requested cash come from without tripping a 30-day wash sale or coming up short?
3. What follow-ups and draft tickets still need human sign-off before export?

## Non-negotiable product truths
- **Engine untouched:** `engine.js`, `data.js`, and `tests/reconcile.test.mjs` remain the single source of truth for portfolio math, ticker-level wash-sale locks, cash-raise capping, RFC-4180 CSV parsing, and simulated trace labeling.
- **Honest shortfall blocking:** If proceeds fall short of the target cash raise, reconciliation shifts visibly to oxblood shortfall state and blocks approval/export of the trade-prep ticket.
- **Simulated MCP labeled plainly:** The 5-step read-only fixture trace stays collapsed under technical details, clearly marked as browser-local simulation without fake millisecond claims.
- **Local privacy:** CSV parsing happens in browser memory via `FileReader`; zero uploads.

## Core flows preserved
1. Switch synthetic households or import a local CSV (`sample-schwab-holdings.csv` supported).
2. Adjust cash-raise target, wash-sale block, and RMD-first priority live; add the resulting ticket to the review queue.
3. Inspect tax buckets, annual inflows, RMD/titling guardrails, allocation drift against model presets (`IPS target`, `80/20`, `60/40`, `40/60`), look-through overlap, high-fee mutual fund swaps, and account-filtered tax lots.
4. Edit, approve, or skip review queue items; export approved JSON or copy CRM payload.
5. Print a clean, light-ground client review brief.
