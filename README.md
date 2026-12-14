# AdvisorPrep — RIA AI Meeting-Prep & Compliance Copilot

A browser-local, synthetic-data demonstration of an advisor pre-meeting copilot built around real RIA review workflows:

- **MCP Tool-Call Pipeline (Read-Only + Human Gate):** Inspectable step-by-step tool calls across mock Wealthbox CRM notes, Schwab/Fidelity custodial tax lots, portfolio analytics, and RIA compliance guardrails.
- **Portfolio X-Ray & Look-Through Overlap Engine:** Target allocation drift (`$`), hidden single-stock overlap across ETFs/mutual funds/direct equities, legacy mutual fund fee-drag vs. capital-gains guardrails, and 30-day wash-sale flags.
- **Client Money Map & Tax-Smart Raise-Cash Waterfall:** Visual Taxable / Tax-Deferred / Tax-Free asset location, RMD countdown, interactive cash-raise simulator that hard-blocks 30-day wash-sale lots and checks proceeds reconciliation to `$0.00` variance, plus 1-page printable client brief export.
- **Human-Gated Approval Queue:** Every drafted Wealthbox CRM task, Outlook client/CPA email draft, and trade-prep sheet stays locked until explicitly reviewed, edited, and approved by the operator, with exportable FINRA/SEC-style audit JSON.
- **Browser-Local Custodian CSV Parser:** Drop any synthetic custodial CSV (or click *Load Sample Schwab/Fidelity Export*) to validate columns, flag ambiguous rows, and run live X-Ray analytics with zero server upload.

> **Disclaimer:** 100% synthetic household data. Runs completely client-side in your browser with zero external PII transmission, zero automatic CRM saves, and zero live order routing.
