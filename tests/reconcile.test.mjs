import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzePortfolio,
  buildRaiseCashWaterfall,
  runMcpCopilot,
  parseCustodianCsv
} from "../engine.js";

test("caps cash buffer draw at actual lot balance ($1,000 cash against $10,000 target)", () => {
  const hh = {
    id: "small-cash",
    name: "Small Cash Fixture",
    rmd: { requiredAnnual: 0, takenYtd: 0, deadline: "N/A" },
    holdings: [
      {
        id: "cash-1",
        account: "Taxable",
        custodian: "Schwab",
        bucket: "Taxable",
        ticker: "SWVXX",
        name: "Schwab Cash Sweep",
        assetClass: "Cash & Sweep",
        marketValue: 1000,
        costBasis: 1000,
        expenseRatioBps: 0,
        holdingPeriod: "ST",
        recentBuyDays: 999
      }
    ]
  };
  const model = { targets: { "Cash & Sweep": 100 } };
  const analysis = analyzePortfolio(hh, model);
  const wf = buildRaiseCashWaterfall(hh, analysis, 10000, { blockWashSale: true, prioritizeRmd: true });

  assert.equal(wf.raisedTotal, 1000);
  assert.equal(wf.variance, 9000);
  assert.equal(wf.passed, false);
});

test("does not double-count cash lot already swept in Step 2", () => {
  const hh = {
    id: "double-tap",
    name: "Sweep Reuse Fixture",
    rmd: { requiredAnnual: 0, takenYtd: 0, deadline: "N/A" },
    holdings: [
      {
        id: "cash-20k",
        account: "Taxable",
        custodian: "Schwab",
        bucket: "Taxable",
        ticker: "SWVXX",
        name: "Schwab Cash Sweep",
        assetClass: "Cash & Sweep",
        marketValue: 20000,
        costBasis: 20000,
        expenseRatioBps: 0,
        holdingPeriod: "ST",
        recentBuyDays: 999
      }
    ]
  };
  const model = { targets: { "Cash & Sweep": 100 } };
  const analysis = analyzePortfolio(hh, model);
  const wf = buildRaiseCashWaterfall(hh, analysis, 30000, { blockWashSale: true, prioritizeRmd: true });

  assert.equal(wf.raisedTotal, 20000);
  assert.equal(wf.variance, 10000);
  assert.equal(wf.passed, false);
});

test("enforces consistent ticker-level 30-day wash-sale scope between alerts and cash-raise waterfall", () => {
  const hh = {
    id: "wash-consistency",
    name: "Wash Scope Fixture",
    rmd: { requiredAnnual: 0, takenYtd: 0, deadline: "N/A" },
    holdings: [
      {
        id: "lot-old-loss",
        account: "Taxable A",
        custodian: "Schwab",
        bucket: "Taxable",
        ticker: "TEST",
        name: "Test Equity",
        assetClass: "US Equity",
        marketValue: 500,
        costBasis: 900,
        expenseRatioBps: 5,
        holdingPeriod: "ST",
        recentBuyDays: 90
      },
      {
        id: "lot-recent-buy",
        account: "Taxable B",
        custodian: "Schwab",
        bucket: "Taxable",
        ticker: "TEST",
        name: "Test Equity",
        assetClass: "US Equity",
        marketValue: 1000,
        costBasis: 900,
        expenseRatioBps: 5,
        holdingPeriod: "ST",
        recentBuyDays: 7
      }
    ]
  };
  const analysis = analyzePortfolio(hh, { targets: { "US Equity": 100 } });
  assert.ok(analysis.alerts.some(a => a.code === "WASH-SALE-30D"));

  const blocked = buildRaiseCashWaterfall(hh, analysis, 500, { blockWashSale: true, prioritizeRmd: true });
  assert.equal(blocked.raisedTotal, 0);
  assert.equal(blocked.passed, false);
  assert.equal(blocked.blockedLots.length, 1);

  const override = buildRaiseCashWaterfall(hh, analysis, 500, { blockWashSale: false, prioritizeRmd: true });
  assert.equal(override.raisedTotal, 500);
  assert.equal(override.washOverrideUsed, true);
  assert.match(override.steps[0].washStatus, /override/i);
});

test("parses RFC-4180 quoted CSV fields containing commas", () => {
  const csv = [
    "account,custodian,bucket,ticker,name,assetClass,marketValue,costBasis,expenseRatioBps,holdingPeriod,recentBuyDays",
    'Joint Brokerage,Schwab,Taxable,ACME,"Acme, Inc.",US Equity,"$12,500","$10,000",5,LT,999'
  ].join("\n");
  const res = parseCustodianCsv(csv);
  assert.equal(res.ok, true);
  assert.equal(res.holdings.length, 1);
  assert.equal(res.holdings[0].name, "Acme, Inc.");
  assert.equal(res.holdings[0].marketValue, 12500);
  assert.equal(res.holdings[0].costBasis, 10000);
});

test("marks simulated MCP trace steps explicitly without hardcoded millisecond claims", () => {
  const hh = {
    id: "trace-check",
    name: "Trace Fixture",
    meetingTime: "Today",
    advisor: "Advisor",
    custodians: ["Schwab"],
    rmd: { requiredAnnual: 0, takenYtd: 0, deadline: "N/A" },
    cashNeedReason: "Buffer",
    estateCompliance: { cpaContact: "CPA", attorneyContact: "Law", beneficiariesVerified: "Yes", advDelivered: "Yes" },
    crmNotes: [{ date: "2026-12-01", author: "Advisor", title: "Note", body: "Sample" }],
    holdings: [
      { id: "c1", account: "Taxable", custodian: "Schwab", bucket: "Taxable", ticker: "SWVXX", name: "Cash", assetClass: "Cash & Sweep", marketValue: 25000, costBasis: 25000, expenseRatioBps: 0, holdingPeriod: "ST", recentBuyDays: 999 }
    ]
  };
  const analysis = analyzePortfolio(hh, { targets: { "Cash & Sweep": 100 } });
  const wf = buildRaiseCashWaterfall(hh, analysis, 5000, { blockWashSale: true, prioritizeRmd: true });
  const copilot = runMcpCopilot(hh, analysis, wf, "Full brief");
  assert.equal(copilot.trace.length, 5);
  assert.ok(copilot.trace.every(step => step.simulated === true && step.ms === undefined));
});
