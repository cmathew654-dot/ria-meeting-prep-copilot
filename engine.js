import { FUND_LOOKTHROUGH, FEE_ALTERNATIVES } from "./data.js";

export function fmtUsd(n, showSign = false) {
  const abs = Math.abs(Math.round(n));
  const str = "$" + abs.toLocaleString("en-US");
  if (n < 0) return "-" + str;
  if (showSign && n > 0) return "+" + str;
  return str;
}

export function fmtPct(n, decimals = 1) {
  return `${n.toFixed(decimals)}%`;
}

export function fmtBps(n) {
  return `${Math.round(n)} bps`;
}

// Compute portfolio-wide X-Ray analytics
export function analyzePortfolio(household, targetModel) {
  const holdings = household.holdings;
  const totalAum = holdings.reduce((s, h) => s + h.marketValue, 0);
  const totalBasis = holdings.reduce((s, h) => s + h.costBasis, 0);
  const totalUnrealized = totalAum - totalBasis;

  // Weighted expense ratio (bps) & annual fee drag ($)
  const annualFundFees = holdings.reduce((s, h) => s + (h.marketValue * (h.expenseRatioBps || 0)) / 10000, 0);
  const weightedBps = totalAum > 0 ? (annualFundFees / totalAum) * 10000 : 0;

  // Asset class allocation & drift
  const classes = ["US Equity", "Intl Equity", "Fixed Income", "Cash & Sweep"];
  const classTotals = Object.fromEntries(classes.map(c => [c, 0]));
  for (const h of holdings) {
    const key = classes.includes(h.assetClass) ? h.assetClass : "US Equity";
    classTotals[key] += h.marketValue;
  }

  const driftRows = classes.map(cls => {
    const actualUsd = classTotals[cls];
    const actualPct = totalAum > 0 ? (actualUsd / totalAum) * 100 : 0;
    const targetPct = targetModel.targets[cls] ?? 0;
    const targetUsd = (totalAum * targetPct) / 100;
    const diffPct = actualPct - targetPct;
    const diffUsd = actualUsd - targetUsd;
    return { cls, actualUsd, actualPct, targetPct, targetUsd, diffPct, diffUsd };
  });

  // Tax buckets
  const buckets = { Taxable: 0, "Tax-Deferred": 0, "Tax-Free": 0 };
  for (const h of holdings) {
    if (buckets[h.bucket] !== undefined) buckets[h.bucket] += h.marketValue;
    else buckets.Taxable += h.marketValue;
  }

  // Look-through stock overlap engine (direct equities + weighted ETF/MF constituents)
  const stockMap = {};
  const addExposure = (sym, usd, sourceLabel) => {
    if (!stockMap[sym]) stockMap[sym] = { ticker: sym, totalUsd: 0, sources: [] };
    stockMap[sym].totalUsd += usd;
    stockMap[sym].sources.push({ source: sourceLabel, usd });
  };

  for (const h of holdings) {
    const lt = FUND_LOOKTHROUGH[h.ticker];
    if (lt) {
      for (const [sym, wt] of Object.entries(lt)) {
        addExposure(sym, (h.marketValue * wt) / 100, `${h.ticker} (${wt}%)`);
      }
    } else if (["AAPL", "MSFT", "NVDA", "AMZN", "META", "GOOGL"].includes(h.ticker)) {
      addExposure(h.ticker, h.marketValue, `${h.ticker} (Direct)`);
    }
  }

  const overlapRows = Object.values(stockMap)
    .map(item => ({
      ...item,
      pctOfAum: totalAum > 0 ? (item.totalUsd / totalAum) * 100 : 0
    }))
    .sort((a, b) => b.totalUsd - a.totalUsd)
    .slice(0, 6);

  // Fee drag & swap audit (flags funds >= 45 bps with low-cost alternatives)
  const feeSwaps = [];
  for (const h of holdings) {
    const alt = FEE_ALTERNATIVES[h.ticker];
    if (alt && h.expenseRatioBps - alt.bps >= 25) {
      const annualSavings = (h.marketValue * (h.expenseRatioBps - alt.bps)) / 10000;
      const unrealized = h.marketValue - h.costBasis;
      const taxNote =
        h.bucket === "Tax-Deferred" || h.bucket === "Tax-Free"
          ? "Zero capital-gain tax impact (IRA/Roth)"
          : unrealized > 0
            ? `Caution: ${fmtUsd(unrealized)} taxable gain — stage across tax years`
            : `Loss lot (${fmtUsd(unrealized)}) — clean tax-loss swap`;
      feeSwaps.push({
        account: h.account,
        bucket: h.bucket,
        ticker: h.ticker,
        name: h.name,
        marketValue: h.marketValue,
        currentBps: h.expenseRatioBps,
        altTicker: alt.ticker,
        altName: alt.name,
        altBps: alt.bps,
        bpsSaved: h.expenseRatioBps - alt.bps,
        annualSavings,
        taxNote,
        isTaxFreeSwap: h.bucket !== "Taxable" || unrealized <= 0
      });
    }
  }
  const totalFeeSavings = feeSwaps.reduce((s, f) => s + f.annualSavings, 0);

  // 30-day wash-sale flags
  const washSaleLots = holdings.filter(h => h.bucket === "Taxable" && h.recentBuyDays <= 30);

  // RMD remaining
  const rmdRemaining = Math.max(0, (household.rmd?.requiredAnnual || 0) - (household.rmd?.takenYtd || 0));

  // Idle cash excess above target
  const cashRow = driftRows.find(r => r.cls === "Cash & Sweep");
  const excessCash = Math.max(0, cashRow ? cashRow.diffUsd : 0);

  // Compliance & planning alerts
  const alerts = [];
  if (rmdRemaining > 0) {
    alerts.push({
      severity: "high",
      code: "RMD-DUE",
      title: `Remaining 2026 RMD: ${fmtUsd(rmdRemaining)} due ${household.rmd.deadline}`,
      desc: `Primary age ${household.primaryAge}. Satisfy via IRA distribution or Qualified Charitable Distribution (QCD) to avoid 25% IRS shortfall penalty.`
    });
  }
  if (washSaleLots.length > 0) {
    const tickers = [...new Set(washSaleLots.map(l => l.ticker))].join(", ");
    alerts.push({
      severity: "high",
      code: "WASH-SALE-30D",
      title: `30-Day Wash-Sale Lock Active on ${tickers}`,
      desc: `Recent taxable purchases/DRIP within ${Math.min(...washSaleLots.map(l => l.recentBuyDays))} days. Automated raise-cash engine hard-blocks loss harvesting on substantially identical tickers.`
    });
  }
  if (household.estateCompliance?.beneficiariesVerified?.startsWith("FLAG")) {
    alerts.push({
      severity: "high",
      code: "BENE-MISMATCH",
      title: household.estateCompliance.beneficiariesVerified,
      desc: "Confirm updated trust beneficiary designation with custodian before closing annual review."
    });
  }
  if (household.estateCompliance?.advDelivered?.startsWith("FLAG")) {
    alerts.push({
      severity: "high",
      code: "ADV-PART2A",
      title: household.estateCompliance.advDelivered,
      desc: "Log Form ADV Part 2A annual delivery confirmation in Wealthbox compliance archive."
    });
  }
  if (overlapRows[0] && overlapRows[0].pctOfAum >= 6.5) {
    alerts.push({
      severity: "med",
      code: "OVERLAP-CONC",
      title: `Look-Through Concentration: ${overlapRows[0].ticker} at ${fmtPct(overlapRows[0].pctOfAum)} (${fmtUsd(overlapRows[0].totalUsd)})`,
      desc: `Combined across ${overlapRows[0].sources.map(s => s.source).join(" + ")}. Review concentration cap with client.`
    });
  }
  if (totalFeeSavings >= 1500) {
    alerts.push({
      severity: "med",
      code: "FEE-DRAG",
      title: `${fmtUsd(totalFeeSavings)}/yr Legacy Fund Fee Savings Identified`,
      desc: `${feeSwaps.length} active mutual fund position(s) above 55 bps have direct low-cost ETF equivalents, including tax-free swaps inside IRA sleeves.`
    });
  }
  if (excessCash >= 150000) {
    alerts.push({
      severity: "low",
      code: "CASH-DRAG",
      title: `Excess Cash Above IPS Target: ${fmtUsd(excessCash)}`,
      desc: `Current cash sits at ${fmtPct(cashRow.actualPct)} vs. ${fmtPct(cashRow.targetPct)} target. Deploy remainder after funding upcoming cash need.`
    });
  }

  return {
    totalAum,
    totalBasis,
    totalUnrealized,
    annualFundFees,
    weightedBps,
    driftRows,
    buckets,
    overlapRows,
    feeSwaps,
    totalFeeSavings,
    washSaleLots,
    rmdRemaining,
    excessCash,
    alerts
  };
}

// Tax-smart Raise-Cash Waterfall capped strictly at remaining per-lot cash/positions
export function buildRaiseCashWaterfall(household, analysis, targetCash, opts = { blockWashSale: true, prioritizeRmd: true }) {
  const steps = [];
  let remaining = Math.max(0, Math.round(targetCash));
  let estimatedTaxDrag = 0;

  if (remaining === 0) {
    return {
      targetCash: 0,
      raisedTotal: 0,
      variance: 0,
      passed: true,
      washOverrideUsed: false,
      estimatedTaxDrag: 0,
      blockedLots: [],
      steps: []
    };
  }

  const lotRemaining = new Map(
    household.holdings.map(h => [h.id, Math.max(0, Number(h.marketValue) || 0)])
  );
  const washSaleTickers = new Set(
    household.holdings
      .filter(h => h.bucket === "Taxable" && h.recentBuyDays <= 30)
      .map(h => String(h.ticker || "").toUpperCase())
  );
  const takeFromLot = (lot, cap) => {
    const avail = lotRemaining.get(lot.id) ?? 0;
    const pull = Math.min(remaining, avail, Math.max(0, cap));
    if (pull > 0) {
      lotRemaining.set(lot.id, avail - pull);
      remaining -= pull;
    }
    return pull;
  };

  const blockedLots = [];
  let washOverrideUsed = false;

  // Step 1: Satisfy remaining RMD first if enabled (mandatory IRS draw anyway)
  if (opts.prioritizeRmd && analysis.rmdRemaining > 0 && remaining > 0) {
    const iraLots = household.holdings
      .filter(h => h.bucket === "Tax-Deferred")
      .sort((a, b) => b.expenseRatioBps - a.expenseRatioBps);
    let rmdLeft = Math.min(remaining, analysis.rmdRemaining);
    for (const lot of iraLots) {
      if (rmdLeft <= 0 || remaining <= 0) break;
      const pull = takeFromLot(lot, rmdLeft);
      if (pull <= 0) continue;
      steps.push({
        priority: "1 · Mandatory RMD First",
        account: lot.account,
        ticker: lot.ticker,
        bucket: lot.bucket,
        amount: pull,
        taxImpact: "Ordinary income (required regardless by Dec 31)",
        washStatus: "N/A (IRA)"
      });
      rmdLeft -= pull;
    }
  }

  // Step 2: Idle Taxable Cash & Money Market Sweep (keep $15K operating buffer)
  if (remaining > 0) {
    const cashLots = household.holdings.filter(h => h.bucket === "Taxable" && h.assetClass === "Cash & Sweep");
    for (const lot of cashLots) {
      if (remaining <= 0) break;
      const avail = lotRemaining.get(lot.id) ?? 0;
      const sweepable = Math.max(0, avail - 15000);
      if (sweepable <= 0) continue;
      const pull = takeFromLot(lot, sweepable);
      if (pull <= 0) continue;
      steps.push({
        priority: "2 · Idle Cash Sweep",
        account: lot.account,
        ticker: lot.ticker,
        bucket: lot.bucket,
        amount: pull,
        taxImpact: "$0 realized gain (keeps $15K cash buffer)",
        washStatus: "Clean"
      });
    }
  }

  // Step 3: Taxable Loss Lots (consistent ticker-level 30-day wash-sale scope)
  if (remaining > 0) {
    const lossLots = household.holdings
      .filter(h => h.bucket === "Taxable" && h.assetClass !== "Cash & Sweep" && h.marketValue < h.costBasis)
      .sort((a, b) => (a.marketValue - a.costBasis) - (b.marketValue - b.costBasis));

    for (const lot of lossLots) {
      if (remaining <= 0) break;
      const isWashRisk =
        lot.recentBuyDays <= 30 || washSaleTickers.has(String(lot.ticker || "").toUpperCase());
      if (opts.blockWashSale && isWashRisk) {
        blockedLots.push({
          ticker: lot.ticker,
          account: lot.account,
          reason:
            lot.recentBuyDays <= 30
              ? `Blocked: purchase/DRIP ${lot.recentBuyDays}d ago (< 30d wash-sale window)`
              : `Blocked: sibling taxable ${lot.ticker} buy within 30d wash-sale window`
        });
        continue;
      }
      const pull = takeFromLot(lot, lotRemaining.get(lot.id) ?? 0);
      if (pull <= 0) continue;
      const lossHarvested = lot.marketValue > 0 ? Math.round(((lot.marketValue - lot.costBasis) / lot.marketValue) * pull) : 0;
      if (isWashRisk) washOverrideUsed = true;
      steps.push({
        priority: "3 · Tax-Loss Harvest",
        account: lot.account,
        ticker: lot.ticker,
        bucket: lot.bucket,
        amount: pull,
        taxImpact: `Harvests ${fmtUsd(lossHarvested)} capital loss (tax offset)`,
        washStatus: isWashRisk ? "WARNING: Wash-sale guard OFF (override)" : "Wash-Sale Clean"
      });
    }
  }

  // Step 4: Long-Term Overweight Taxable Gains (lowest gain-to-value ratio first)
  if (remaining > 0) {
    const ltGainLots = household.holdings
      .filter(h => h.bucket === "Taxable" && h.assetClass !== "Cash & Sweep" && h.marketValue >= h.costBasis && h.holdingPeriod === "LT")
      .sort((a, b) => ((a.marketValue - a.costBasis) / a.marketValue) - ((b.marketValue - b.costBasis) / b.marketValue));

    for (const lot of ltGainLots) {
      if (remaining <= 0) break;
      const pull = takeFromLot(lot, Math.round(lot.marketValue * 0.5));
      if (pull <= 0) continue;
      const gainRatio = lot.marketValue > 0 ? (lot.marketValue - lot.costBasis) / lot.marketValue : 0;
      const realizedGain = Math.round(pull * gainRatio);
      const estTax = Math.round(realizedGain * 0.238);
      estimatedTaxDrag += estTax;
      steps.push({
        priority: "4 · LT Overweight Trim",
        account: lot.account,
        ticker: lot.ticker,
        bucket: lot.bucket,
        amount: pull,
        taxImpact: `Est. LT gain ${fmtUsd(realizedGain)} (~${fmtUsd(estTax)} fed LTCG)`,
        washStatus: lot.recentBuyDays <= 30 ? "Gain lot (no wash-sale disallowance)" : "Clean"
      });
    }
  }

  // Step 5: Remaining reserve cash buffer strictly capped at actual remaining lot cash
  if (remaining > 0) {
    const cashLots = household.holdings.filter(h => h.bucket === "Taxable" && h.assetClass === "Cash & Sweep");
    for (const lot of cashLots) {
      if (remaining <= 0) break;
      const pull = takeFromLot(lot, Math.min(15000, lotRemaining.get(lot.id) ?? 0));
      if (pull <= 0) continue;
      steps.push({
        priority: "5 · Cash Buffer Draw",
        account: lot.account,
        ticker: lot.ticker,
        bucket: lot.bucket,
        amount: pull,
        taxImpact: "$0 gain (draws remaining sweep reserve)",
        washStatus: "Clean"
      });
    }
  }

  const raisedTotal = steps.reduce((s, st) => s + st.amount, 0);
  const variance = Math.max(0, Math.round(targetCash) - raisedTotal);

  return {
    targetCash: Math.round(targetCash),
    raisedTotal,
    variance,
    passed: variance === 0,
    washOverrideUsed,
    estimatedTaxDrag,
    blockedLots,
    steps
  };
}

// Build Simulated MCP Tool-Call Execution Trace + Synthesized Brief
export function runMcpCopilot(household, analysis, waterfall, promptText) {
  const lower = (promptText || "").toLowerCase();
  const focus =
    lower.includes("full") || lower.includes("brief") || lower.includes("review")
      ? "full"
      : lower.includes("wash") || lower.includes("cash") || lower.includes("raise")
        ? "cash"
        : lower.includes("fee") || lower.includes("overlap") || lower.includes("drag")
          ? "xray"
          : lower.includes("crm") || lower.includes("task") || lower.includes("note")
            ? "crm"
            : "full";

  const trace = [
    {
      tool: "wealthbox.get_household_context",
      mode: "SIMULATED",
      simulated: true,
      status: "SIMULATED",
      summary: `Loaded ${household.crmNotes.length} sample CRM notes & CPA/attorney contacts (client-side fixture)`,
      payload: {
        mode: "SIMULATED_CLIENT_FIXTURE",
        connector: "wealthbox-crm (mock)",
        household_id: household.id,
        notes_returned: household.crmNotes.length,
        cpa: household.estateCompliance.cpaContact,
        attorney: household.estateCompliance.attorneyContact,
        write_permission: "LOCKED_HUMAN_GATE"
      }
    },
    {
      tool: "custodian.aggregate_holdings",
      mode: "SIMULATED",
      simulated: true,
      status: "SIMULATED",
      summary: `Aggregated ${household.holdings.length} synthetic tax lots across ${household.custodians.join(" + ")} (${fmtUsd(analysis.totalAum)})`,
      payload: {
        mode: "SIMULATED_CLIENT_FIXTURE",
        custodians: household.custodians,
        lots_count: household.holdings.length,
        total_aum_usd: analysis.totalAum,
        tax_buckets: analysis.buckets,
        weighted_er_bps: Number(analysis.weightedBps.toFixed(1))
      }
    },
    {
      tool: "analytics.run_portfolio_xray",
      mode: "SIMULATED",
      simulated: true,
      status: "OK",
      summary: `Computed look-through: ${analysis.overlapRows[0]?.ticker || "N/A"} (${fmtPct(analysis.overlapRows[0]?.pctOfAum || 0)}); ${fmtUsd(analysis.totalFeeSavings)}/yr fee savings`,
      payload: {
        mode: "CLIENT_SIDE_CALCULATION",
        top_lookthrough: analysis.overlapRows.slice(0, 3).map(r => ({
          ticker: r.ticker,
          usd: Math.round(r.totalUsd),
          pct: Number(r.pctOfAum.toFixed(2))
        })),
        fee_swap_candidates: analysis.feeSwaps.length,
        annual_fee_savings_usd: Math.round(analysis.totalFeeSavings)
      }
    },
    {
      tool: "compliance.check_guardrails",
      mode: "SIMULATED",
      simulated: true,
      status: !waterfall.passed || analysis.alerts.some(a => a.severity === "high") ? "FLAGGED" : "CLEAN",
      summary: `${analysis.alerts.length} guardrail alert(s) · Wash-sale lock: ${analysis.washSaleLots.length} lot(s) · Reconciliation: ${waterfall.passed ? "$0 variance" : `${fmtUsd(waterfall.variance)} shortfall`}`,
      payload: {
        mode: "CLIENT_SIDE_CALCULATION",
        rmd_remaining_usd: analysis.rmdRemaining,
        wash_sale_30d_lots: analysis.washSaleLots.map(l => ({ ticker: l.ticker, days_since_buy: l.recentBuyDays })),
        beneficiary_status: household.estateCompliance.beneficiariesVerified,
        form_adv_status: household.estateCompliance.advDelivered,
        proceeds_reconciliation_variance: waterfall.variance,
        reconciliation_passed: waterfall.passed
      }
    },
    {
      tool: "actions.stage_human_gated_queue",
      mode: "SIMULATED",
      simulated: true,
      status: "STAGED",
      summary: "Prepared sample CRM tasks, draft note & trade prep — locked pending reviewer confirmation",
      payload: {
        mode: "SIMULATED_LOCAL_QUEUE",
        auto_save: false,
        auto_send_email: false,
        auto_place_trade: false,
        queued_items: 3,
        compliance_mode: "MANUAL_REVIEW_REQUIRED"
      }
    }
  ];

  const talkingPoints = [];
  if (analysis.rmdRemaining > 0) {
    talkingPoints.push(`<strong>Close out ${fmtUsd(analysis.rmdRemaining)} remaining 2026 RMD before ${household.rmd.deadline}:</strong> Pull from high-ER IRA mutual funds first (or route via QCD if charitably inclined) to hit two goals in one ticket.`);
  }
  talkingPoints.push(
    waterfall.passed
      ? `<strong>Cash-raise plan (${fmtUsd(waterfall.targetCash)} · ${household.cashNeedReason}):</strong> Staged across ${waterfall.steps.length} source(s) with <strong>${fmtUsd(waterfall.variance)} reconciliation variance</strong>${waterfall.blockedLots.length ? ` — bypassed ${waterfall.blockedLots.length} 30-day wash-sale lot(s)` : ""}.`
      : `<strong>Cash-raise shortfall (${fmtUsd(waterfall.targetCash)} · ${household.cashNeedReason}):</strong> Only ${fmtUsd(waterfall.raisedTotal)} available from permitted lots (<strong>${fmtUsd(waterfall.variance)} shortfall</strong>; ticket blocked).`
  );
  if (analysis.totalFeeSavings >= 1000) {
    const iraSwaps = analysis.feeSwaps.filter(f => f.isTaxFreeSwap);
    talkingPoints.push(`<strong>Cut ${fmtUsd(analysis.totalFeeSavings)}/yr in legacy fund fees:</strong> ${iraSwaps.length} of ${analysis.feeSwaps.length} high-fee fund(s) sit in tax-advantaged IRA sleeves and can swap to low-cost ETFs with zero capital-gains hit.`);
  }
  if (analysis.overlapRows[0]) {
    talkingPoints.push(`<strong>Address hidden mega-cap overlap:</strong> Look-through exposure to <strong>${analysis.overlapRows[0].ticker}</strong> reaches <strong>${fmtPct(analysis.overlapRows[0].pctOfAum)} (${fmtUsd(analysis.overlapRows[0].totalUsd)})</strong> across ${analysis.overlapRows[0].sources.map(s => s.source).join(", ")}.`);
  }

  const focusLead = {
    full: `Pre-meeting brief compiled from synthetic fixtures for ${household.name} (${household.meetingTime}) across ${household.custodians.join(" + ")}. Zero external CRM writes.`,
    cash: waterfall.passed
      ? `Cash-raise check complete for ${fmtUsd(waterfall.targetCash)}. Proceeds math reconciles to ${fmtUsd(waterfall.variance)} variance with ${waterfall.blockedLots.length} wash-sale lot(s) protected.`
      : `Cash-raise check flagged a ${fmtUsd(waterfall.variance)} shortfall on the ${fmtUsd(waterfall.targetCash)} target. Ticket stays blocked until funded.`,
    xray: `Portfolio X-Ray complete: weighted ER is ${fmtBps(analysis.weightedBps)} (${fmtUsd(analysis.annualFundFees)}/yr) with ${fmtUsd(analysis.totalFeeSavings)}/yr in identified swap savings.`,
    crm: `Extracted ${household.crmNotes.length} sample CRM loops and staged draft follow-up tasks + CPA/attorney outreach in the review queue.`
  }[focus];

  return { trace, focusLead, talkingPoints };
}

// Generate initial human-gated approval queue items for a household
export function buildInitialQueue(household, analysis, waterfall) {
  const items = [
    {
      id: `q-crm-${household.id}`,
      type: "Wealthbox CRM Task",
      target: "Wealthbox API · POST /v1/tasks (LOCKED)",
      title: `Post-Review Action Plan — ${household.name}`,
      body: [
        `1. Confirm client approval on ${fmtUsd(waterfall.targetCash)} liquidity plan (${household.cashNeedReason}).`,
        analysis.rmdRemaining > 0
          ? `2. Process remaining ${fmtUsd(analysis.rmdRemaining)} 2026 RMD prior to Dec 20 custodian cutoff.`
          : `2. Confirm IPS target drift adjustments and external CPA tax projection loop (${household.estateCompliance.cpaContact}).`,
        analysis.totalFeeSavings >= 1000
          ? `3. Review IRA legacy fund swap options (~${fmtUsd(analysis.totalFeeSavings)}/yr fee reduction, $0 tax impact in IRA).`
          : `3. Log annual Form ADV / beneficiary verification in Wealthbox compliance timeline.`
      ].join("\n"),
      status: "pending",
      guardrail: "Zero auto-write · Requires advisor approval"
    },
    {
      id: `q-email-${household.id}`,
      type: "Client / CPA Recap Draft",
      target: "Outlook Draft · Human Review Required",
      title: `Meeting Prep & Tax Coordination — ${household.name}`,
      body: `Hi ${household.name.split(" ")[0]} team & ${household.estateCompliance.cpaContact.split(",")[0]},\n\nAhead of ${household.meetingTime.replace("Today · ", "today's ").replace("Tomorrow · ", "tomorrow's ")} review, we reconciled holdings across ${household.custodians.join(" and ")} (${fmtUsd(analysis.totalAum)} total). We have a tax-aware plan ready to cover the ${fmtUsd(waterfall.targetCash)} cash need${analysis.rmdRemaining > 0 ? ` (including the remaining ${fmtUsd(analysis.rmdRemaining)} 2026 RMD)` : ""} without triggering 30-day wash-sale disallowances.\n\nWe will confirm all trade and beneficiary details with you live before submitting any instructions.\n\nBest,\n${household.advisor}`,
      status: "pending",
      guardrail: "Draft only · Never auto-sends"
    },
    {
      id: `q-trade-${household.id}`,
      type: "Reconciled Trade-Prep Sheet",
      target: "Custodian OMS Prep (Not Routed)",
      title: `Raise-Cash Ticket: ${fmtUsd(waterfall.targetCash)} (Variance ${fmtUsd(waterfall.variance)})`,
      body: waterfall.steps
        .map((s, idx) => `${idx + 1}. [${s.priority}] ${s.account} — Raise ${fmtUsd(s.amount)} from ${s.ticker} | ${s.taxImpact} | ${s.washStatus}`)
        .join("\n") + `\n\nRECONCILIATION CHECK: Target ${fmtUsd(waterfall.targetCash)} == Staged ${fmtUsd(waterfall.raisedTotal)} (Variance ${fmtUsd(waterfall.variance)} · ${waterfall.passed ? "PASS" : "BLOCKED"})`,
      status: "pending",
      blocked: !waterfall.passed,
      waterfallVariance: waterfall.variance,
      washOverrideUsed: Boolean(waterfall.washOverrideUsed),
      guardrail: waterfall.passed ? "Reconciled ($0.00 variance) · Manual OMS entry" : "BLOCKED: Proceeds mismatch"
    }
  ];
  return items;
}

export function parseCsvLine(line) {
  const fields = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

// Browser-local CSV Parser with explicit quoted-field & ambiguous-row validation
export function parseCustodianCsv(rawText) {
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return { ok: false, error: "CSV must include a header row and at least one holding row." };
  }

  const headers = parseCsvLine(lines[0]).map(h => h.toLowerCase());
  const idx = name => headers.indexOf(name.toLowerCase());

  const req = ["ticker", "marketvalue"];
  for (const r of req) {
    if (idx(r) === -1) {
      return { ok: false, error: `Missing required column "${r}". Expected headers: account, custodian, bucket, ticker, name, assetClass, marketValue, costBasis, expenseRatioBps, holdingPeriod, recentBuyDays.` };
    }
  }

  const holdings = [];
  const warnings = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const ticker = (cols[idx("ticker")] || "").toUpperCase();
    const mv = parseFloat((cols[idx("marketvalue")] || "").replace(/[$,]/g, ""));
    if (!ticker || Number.isNaN(mv) || mv <= 0) {
      warnings.push(`Row ${i + 1}: skipped ambiguous ticker/marketValue ("${lines[i].slice(0, 48)}...")`);
      continue;
    }

    const rawBasis = idx("costbasis") !== -1 ? parseFloat((cols[idx("costbasis")] || "").replace(/[$,]/g, "")) : NaN;
    const costBasis = Number.isNaN(rawBasis) ? mv : rawBasis;
    if (Number.isNaN(rawBasis)) {
      warnings.push(`Row ${i + 1} (${ticker}): missing costBasis — defaulted to marketValue (${fmtUsd(mv)}) for review.`);
    }

    const rawBps = idx("expenseratiobps") !== -1 ? parseFloat(cols[idx("expenseratiobps")]) : 10;
    const rawDays = idx("recentbuydays") !== -1 ? parseInt(cols[idx("recentbuydays")], 10) : 999;

    holdings.push({
      id: `csv-${i}`,
      account: cols[idx("account")] || "Imported Custodian Account",
      custodian: cols[idx("custodian")] || "Schwab",
      bucket: cols[idx("bucket")] || "Taxable",
      ticker,
      name: cols[idx("name")] || `${ticker} Holding`,
      assetClass: cols[idx("assetclass")] || "US Equity",
      marketValue: mv,
      costBasis,
      expenseRatioBps: Number.isNaN(rawBps) ? 10 : rawBps,
      holdingPeriod: cols[idx("holdingperiod")] || "LT",
      recentBuyDays: Number.isNaN(rawDays) ? 999 : rawDays
    });
  }

  if (holdings.length === 0) {
    return { ok: false, error: "No valid holding rows parsed. Check column formatting." };
  }

  return { ok: true, holdings, warnings };
}
