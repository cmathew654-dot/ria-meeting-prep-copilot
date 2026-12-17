# AdvisorPrep — Meeting-Prep Prototype (JavaScript, Simulated MCP)

**[Explore the synthetic demo](https://cmathew654-dot.github.io/ria-meeting-prep-copilot/)**

A browser-local JavaScript prototype built around RIA pre-meeting workflows using synthetic household data and simulated MCP tool traces:

- **Simulated MCP Pipeline (Browser-Local):** Deterministic client-side simulation of read-only tool steps across sample Wealthbox CRM notes, Schwab/Fidelity custodial lots, portfolio analytics, and review guardrails. No live LLM inference, no live Wealthbox API calls, and no external custodian connections run in this demo.
- **Portfolio X-Ray & Look-Through Overlap Engine:** Target allocation drift (`$`), look-through single-stock concentration across ETFs/mutual funds/direct equities, legacy mutual fund fee-drag comparisons, and ticker-level 30-day wash-sale flags.
- **Client Money Map & Raise-Cash Waterfall:** Taxable / Tax-Deferred / Tax-Free asset location, RMD tracking, interactive cash-raise simulator that enforces 30-day wash-sale locks (with explicit override warning when disabled) and caps draws at available unspent lot cash so shortfalls stay blocked cleanly.
- **Manual Review Queue:** Drafted CRM follow-ups, client/CPA notes, and trade-prep tickets remain pending until checked and approved by the reviewer. Blocked tickets with proceeds shortfalls cannot be approved or exported; confirmed actions export as a downloadable review log JSON.
- **Browser-Local Custodian CSV Parser:** Import a synthetic CSV using the sample columns (including quoted holding names) or click *Load Sample Schwab/Fidelity Export* to inspect X-Ray and waterfall calculations without any server upload.

## Verification

Run deterministic unit tests locally:

```bash
node --test tests/reconcile.test.mjs
```

> **Disclaimer:** 100% synthetic household data. Runs locally in the browser with zero live CRM writes, zero live order routing, and simulated MCP traces.
