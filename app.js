import { HOUSEHOLDS, MODEL_PRESETS, SAMPLE_CUSTODIAN_CSV } from "./data.js";
import {
  fmtUsd,
  fmtPct,
  fmtBps,
  analyzePortfolio,
  buildRaiseCashWaterfall,
  runMcpCopilot,
  buildInitialQueue,
  parseCustodianCsv
} from "./engine.js";

const state = {
  view: "overview", // "overview" | "household"
  activeTab: "cash", // "cash" | "xray" | "signoff"
  custodianFilter: "ALL", // "ALL" | "Schwab" | "Fidelity"
  households: structuredClone(HOUSEHOLDS),
  selectedId: HOUSEHOLDS[0].id,
  modelByHousehold: {},
  accountFilter: "ALL",
  overlapTickerFilter: null,
  cashFilter: null, // { type: "account"|"priority"|"ticker", value: string }
  selectedLotId: null,
  selectedSwapsByHousehold: {}, // { hhId: Set<string> }
  cashByHousehold: Object.fromEntries(HOUSEHOLDS.map(h => [h.id, h.defaultCashNeed])),
  blockWashSale: true,
  prioritizeRmd: true,
  queuesByHousehold: {},
  auditLog: [],
  cmdkIndex: 0,
  cmdkItems: []
};

const charts = {
  sankey: null,
  scatter: null,
  drift: null
};
let sealSeq = 0;

function esc(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function plural(n, word) {
  return `${n} ${n === 1 ? word : `${word}s`}`;
}

function fmtCompactUsd(n) {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  if (abs >= 1_000) return `$${Math.round(n / 1_000)}K`;
  return fmtUsd(n);
}

function getHousehold(id = state.selectedId) {
  return state.households.find(h => h.id === id) || state.households[0];
}

function getModelKey(hhId = state.selectedId) {
  return state.modelByHousehold[hhId] || "household";
}

function getTargetModel(hh) {
  const key = getModelKey(hh.id);
  if (key === "household") return hh.ipsModel;
  return MODEL_PRESETS[key] || hh.ipsModel;
}

function getCashTarget(hh) {
  return state.cashByHousehold[hh.id] ?? hh.defaultCashNeed ?? 0;
}

function getSelectedSwaps(hh, analysis) {
  if (!state.selectedSwapsByHousehold[hh.id]) {
    const init = new Set();
    analysis.feeSwaps.forEach(f => {
      if (f.isTaxFreeSwap) init.add(`${f.account}::${f.ticker}`);
    });
    state.selectedSwapsByHousehold[hh.id] = init;
  }
  return state.selectedSwapsByHousehold[hh.id];
}

function ensureQueue(hh, analysis, waterfall) {
  if (!state.queuesByHousehold[hh.id]) {
    state.queuesByHousehold[hh.id] = buildInitialQueue(hh, analysis, waterfall);
  }
  return state.queuesByHousehold[hh.id];
}

function computeSnapshot(hh) {
  const model = getTargetModel(hh);
  const analysis = analyzePortfolio(hh, model);
  const waterfall = buildRaiseCashWaterfall(hh, analysis, getCashTarget(hh), {
    blockWashSale: state.blockWashSale,
    prioritizeRmd: state.prioritizeRmd
  });
  const queue = ensureQueue(hh, analysis, waterfall);
  return { hh, model, analysis, waterfall, queue };
}

function householdSeverity(analysis, waterfall) {
  const hasComp = analysis.alerts.some(a => a.code === "BENE-MISMATCH" || a.code === "ADV-PART2A");
  if (!waterfall.passed || hasComp) return "danger";
  if (analysis.rmdRemaining > 0 || analysis.washSaleLots.length > 0) return "warn";
  return "ok";
}

function logEvent(action, detail) {
  const ts = new Date().toLocaleTimeString("en-US", {
    hour12: true,
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit"
  });
  state.auditLog.unshift({ time: ts, household: getHousehold().name, action, detail });
  if (state.auditLog.length > 40) state.auditLog.pop();
}

function setSidebarOpen(open) {
  document.querySelector(".shell").classList.toggle("sidebar-open", open);
  document.getElementById("sidebarBackdrop").classList.toggle("hidden", !open);
}

function hideHoverCard() {
  document.getElementById("hoverCard").classList.add("hidden");
}

function showHoverCard(e, data) {
  const card = document.getElementById("hoverCard");
  const pillCls = data.tone === "danger" ? "is-danger" : data.tone === "warn" ? "is-warn" : data.tone === "ok" ? "is-ok" : "is-accent";
  card.innerHTML = `
    <div class="hc-top">
      <span class="hc-title">${esc(data.title)}</span>
      <span class="status-pill ${pillCls}">${esc(data.badge)}</span>
    </div>
    <div class="hc-sub">${esc(data.sub)}</div>
    <div class="hc-body">${esc(data.body)}</div>
    <div class="hc-foot">${esc(data.hint)}</div>
  `;
  card.classList.remove("hidden");

  const pad = 12;
  const cw = 268;
  const ch = card.offsetHeight || 132;
  const rect = e.currentTarget.getBoundingClientRect();
  let x = (e.clientX || rect.right) + 14;
  let y = (e.clientY || rect.top) + 14;
  if (x + cw + pad > window.innerWidth) x = Math.max(pad, window.innerWidth - cw - pad);
  if (y + ch + pad > window.innerHeight) y = Math.max(pad, (e.clientY || rect.top) - ch - 12);
  card.style.left = `${x}px`;
  card.style.top = `${y}px`;
}

function openOverview() {
  state.view = "overview";
  hideHoverCard();
  setSidebarOpen(false);
  renderAll();
}

function openHousehold(hhId, tab = "cash", opts = {}) {
  state.selectedId = hhId;
  state.view = "household";
  state.activeTab = tab;
  state.accountFilter = "ALL";
  state.overlapTickerFilter = opts.overlapTicker || null;
  state.cashFilter = opts.cashFilter || null;
  state.selectedLotId = opts.lotId || null;
  document.getElementById("stageFeedback").textContent = "";
  document.getElementById("reviewFeedback").textContent = "";
  document.getElementById("swapFeedback").textContent = "";
  hideHoverCard();
  setSidebarOpen(false);
  renderAll();
}

function switchTab(tab) {
  state.activeTab = tab;
  document.getElementById("stageFeedback").textContent = "";
  document.getElementById("swapFeedback").textContent = "";
  hideHoverCard();
  renderAll();
}

function disposeChart(key) {
  if (charts[key]) {
    charts[key].dispose();
    charts[key] = null;
  }
}

function ensureChart(key, elId) {
  const el = document.getElementById(elId);
  if (!el || typeof window.echarts === "undefined") {
    if (el) el.innerHTML = `<div class="chart-fallback">Interactive chart library unavailable offline — all calculations remain live in the tables below.</div>`;
    return null;
  }
  if (!charts[key] || charts[key].getDom() !== el) {
    disposeChart(key);
    charts[key] = window.echarts.init(el, null, { renderer: "canvas" });
  }
  return charts[key];
}

function renderAll() {
  const allSnapshots = state.households.map(computeSnapshot);
  const current = allSnapshots.find(s => s.hh.id === state.selectedId) || allSnapshots[0];

  renderSidebar(allSnapshots);
  renderTopbar(current);

  document.getElementById("viewOverview").classList.toggle("hidden", state.view !== "overview");
  document.getElementById("viewHousehold").classList.toggle("hidden", state.view !== "household");

  if (state.view === "overview") {
    renderOverview(allSnapshots);
  } else {
    renderHousehold(current);
  }

  renderPrintSheet(current);
}

function renderSidebar(snapshots) {
  document.getElementById("sidebarOverviewCount").textContent = String(snapshots.length);
  document.getElementById("navOverview").classList.toggle("active", state.view === "overview");

  const listEl = document.getElementById("sidebarHouseholds");
  listEl.innerHTML = snapshots
    .map(({ hh, analysis, waterfall }) => {
      const sev = householdSeverity(analysis, waterfall);
      const active = state.view === "household" && hh.id === state.selectedId;
      return `
        <button type="button" class="hh-nav-item ${active ? "active" : ""}" data-hh-id="${esc(hh.id)}">
          <div class="hh-nav-top">
            <span class="hh-nav-name-wrap">
              <span class="dot dot-${sev}" aria-hidden="true"></span>
              <span class="hh-nav-name">${esc(hh.name)}</span>
            </span>
            <span class="hh-nav-aum">${fmtCompactUsd(analysis.totalAum)}</span>
          </div>
          <div class="hh-nav-bottom">
            <span class="hh-nav-time">${esc(hh.meetingTime)}</span>
            <span class="hh-cash-pill">${fmtCompactUsd(waterfall.targetCash)}</span>
          </div>
        </button>
      `;
    })
    .join("");

  listEl.querySelectorAll(".hh-nav-item").forEach(btn => {
    const snap = snapshots.find(s => s.hh.id === btn.dataset.hhId);
    btn.addEventListener("click", () => openHousehold(btn.dataset.hhId, state.view === "household" ? state.activeTab : "cash"));
    btn.addEventListener("pointerenter", e => {
      if (!snap) return;
      const sev = householdSeverity(snap.analysis, snap.waterfall);
      showHoverCard(e, {
        title: snap.hh.name,
        badge: snap.waterfall.passed ? "$0.00 diff" : `Short ${fmtCompactUsd(snap.waterfall.variance)}`,
        tone: sev,
        sub: `${snap.hh.meetingTime} · ${snap.hh.custodians.join(" + ")}`,
        body: `AUM ${fmtUsd(snap.analysis.totalAum)} · Cash raise ${fmtUsd(snap.waterfall.targetCash)} · ${snap.analysis.rmdRemaining > 0 ? `RMD ${fmtUsd(snap.analysis.rmdRemaining)} due` : "No RMD due"} · ${fmtUsd(snap.analysis.totalFeeSavings)}/yr fee savings.`,
        hint: "Click to open household workspace"
      });
    });
    btn.addEventListener("pointerleave", hideHoverCard);
  });
}

function renderTopbar(current) {
  const crumb = document.getElementById("breadcrumb");
  if (state.view === "overview") {
    crumb.innerHTML = `<strong>Today's Reviews</strong>`;
  } else {
    crumb.innerHTML = `<button type="button" class="crumb-link" id="crumbOverview">Today's Reviews</button><span class="crumb-sep">/</span><strong>${esc(current.hh.name)}</strong>`;
    document.getElementById("crumbOverview").addEventListener("click", openOverview);
  }

  const approved = current.queue.filter(q => q.status === "approved" && !q.blocked).length;
  const total = current.queue.length;
  document.getElementById("topPacketText").textContent = `${approved}/${total} approved`;
  const dot = document.getElementById("topPacketDot");
  dot.className = `dot ${approved === total && total > 0 ? "dot-ok" : current.waterfall.passed ? "dot-warn" : "dot-danger"}`;
}

function renderOverview(allSnapshots) {
  const snapshots = state.custodianFilter === "ALL"
    ? allSnapshots
    : allSnapshots.filter(s => s.hh.custodians.includes(state.custodianFilter));

  document.querySelectorAll("#custodianFilters .seg-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.cust === state.custodianFilter);
  });

  const totalAum = snapshots.reduce((s, x) => s + x.analysis.totalAum, 0);
  const totalCash = snapshots.reduce((s, x) => s + x.waterfall.targetCash, 0);
  const reconciled = snapshots.filter(x => x.waterfall.passed).length;
  const totalFeeSavings = snapshots.reduce((s, x) => s + x.analysis.totalFeeSavings, 0);
  const blockers = snapshots.reduce(
    (s, x) => s + x.analysis.alerts.filter(a => a.severity === "high").length + (x.waterfall.passed ? 0 : 1),
    0
  );
  const pendingTotal = snapshots.reduce((s, x) => s + x.queue.filter(q => q.status === "pending").length, 0);

  document.getElementById("verdictAum").textContent = fmtCompactUsd(totalAum);
  document.getElementById("verdictHhCount").textContent = String(snapshots.length);
  document.getElementById("verdictCash").textContent = fmtCompactUsd(totalCash);
  document.getElementById("verdictStats").innerHTML = `
    <span class="status-pill ${reconciled === snapshots.length ? "is-ok" : "is-danger"}">${reconciled}/${snapshots.length} reconciled at $0.00 diff</span>
    <span class="status-pill ${blockers > 0 ? "is-warn" : "is-ok"}">${plural(blockers, "high-priority flag")}</span>
    <span class="status-pill is-accent">${fmtCompactUsd(totalFeeSavings)}/yr fee-swap savings</span>
    <span class="status-pill">${plural(pendingTotal, "item")} awaiting sign-off</span>
  `;

  // Build 4x6 Review-Readiness Matrix
  const headers = ["Household", "Cash Raise", "2026 RMD", "30d Wash Lock", "Fee Swaps", "Compliance / ADV", "Sign-Off"];
  const mx = document.getElementById("readinessMatrix");
  const cells = headers.map(h => `<div class="mx-head">${h}</div>`);
  const hoverMeta = [];

  for (const snap of snapshots) {
    const { hh, analysis, waterfall, queue } = snap;
    const sev = householdSeverity(analysis, waterfall);
    const approved = queue.filter(q => q.status === "approved" && !q.blocked).length;
    const beneFlag = analysis.alerts.some(a => a.code === "BENE-MISMATCH");
    const advFlag = analysis.alerts.some(a => a.code === "ADV-PART2A");
    const washCount = analysis.washSaleLots.length;
    const minWashDays = washCount ? Math.min(...analysis.washSaleLots.map(l => l.recentBuyDays)) : null;

    cells.push(`
      <button type="button" class="mx-row-label" data-jump-hh="${esc(hh.id)}" data-jump-tab="cash">
        <span class="mx-hh-name"><span class="dot dot-${sev}"></span>${esc(hh.name)}</span>
        <span class="mx-hh-meta">${esc(hh.meetingTime)} &middot; ${fmtCompactUsd(analysis.totalAum)} &middot; ${esc(hh.custodians.join("/"))}</span>
      </button>
    `);

    const rowCells = [
      {
        tab: "cash",
        tone: waterfall.passed ? "ok" : "danger",
        val: `${fmtCompactUsd(waterfall.targetCash)} · ${waterfall.passed ? "$0 diff" : `-${fmtCompactUsd(waterfall.variance)}`}`,
        sub: `${plural(waterfall.steps.length, "step")} · LTCG ${fmtCompactUsd(waterfall.estimatedTaxDrag)}`,
        title: `${hh.name} · Cash Raise`,
        badge: waterfall.passed ? "Reconciled" : "Shortfall",
        body: `Target ${fmtUsd(waterfall.targetCash)} · Staged ${fmtUsd(waterfall.raisedTotal)} · Variance ${fmtUsd(waterfall.variance)}. ${hh.cashNeedReason}.`,
        hint: "Click to open Cash & Tax Engine"
      },
      {
        tab: "cash",
        tone: analysis.rmdRemaining > 0 ? "warn" : "ok",
        val: analysis.rmdRemaining > 0 ? `${fmtCompactUsd(analysis.rmdRemaining)} due` : "None due",
        sub: analysis.rmdRemaining > 0 ? `Deadline ${hh.rmd.deadline}` : `Age ${hh.primaryAge}`,
        title: `${hh.name} · 2026 RMD`,
        badge: analysis.rmdRemaining > 0 ? "Action Due" : "Clear",
        body: analysis.rmdRemaining > 0
          ? `Required ${fmtUsd(hh.rmd.requiredAnnual)}, taken YTD ${fmtUsd(hh.rmd.takenYtd)}. ${fmtUsd(analysis.rmdRemaining)} left before ${hh.rmd.deadline}.`
          : `No remaining RMD obligation for 2026 (${hh.rmd.deadline}).`,
        hint: "Click to review RMD priority waterfall"
      },
      {
        tab: "cash",
        tone: washCount > 0 ? "warn" : "ok",
        val: washCount > 0 ? `${plural(washCount, "lot")} · ${minWashDays}d` : "Clear",
        sub: washCount > 0 ? [...new Set(analysis.washSaleLots.map(l => l.ticker))].join(", ") : "0 recent buys",
        title: `${hh.name} · 30-Day Wash Window`,
        badge: washCount > 0 ? "Locked" : "Clear",
        body: washCount > 0
          ? `Taxable buys/DRIPs within 30 days on ${[...new Set(analysis.washSaleLots.map(l => l.ticker))].join(", ")}. Waterfall blocks loss harvesting automatically when guard is ON.`
          : "No taxable purchases within 30 days. Tax-loss harvesting is unrestricted.",
        hint: "Click to inspect locked lots on scatter plot"
      },
      {
        tab: "xray",
        tone: analysis.totalFeeSavings >= 1500 ? "warn" : "neutral",
        val: analysis.totalFeeSavings > 0 ? `${fmtUsd(analysis.totalFeeSavings)}/yr` : "Optimal",
        sub: `${plural(analysis.feeSwaps.length, "fund")} · ${fmtBps(analysis.weightedBps)} ER`,
        title: `${hh.name} · Fee-Swap Savings`,
        badge: analysis.feeSwaps.length > 0 ? `${analysis.feeSwaps.length} swaps` : "Clean",
        body: analysis.feeSwaps.length > 0
          ? `${analysis.feeSwaps.filter(f => f.isTaxFreeSwap).length} tax-free IRA/Roth swaps identified. Weighted ER ${fmtBps(analysis.weightedBps)} (${fmtUsd(analysis.annualFundFees)}/yr total).`
          : "No high-fee legacy mutual funds above threshold.",
        hint: "Click to open Portfolio X-Ray & Fee-Swap Simulator"
      },
      {
        tab: "signoff",
        tone: beneFlag || advFlag ? "danger" : "ok",
        val: beneFlag ? "Bene Flag" : advFlag ? "ADV Flag" : "Current",
        sub: beneFlag ? "Outdated IRA bene" : advFlag ? "ADV 2A pending" : "ADV & bene verified",
        title: `${hh.name} · Compliance & Estate`,
        badge: beneFlag || advFlag ? "Blocker" : "Verified",
        body: `Beneficiaries: ${hh.estateCompliance.beneficiariesVerified}. Form ADV: ${hh.estateCompliance.advDelivered}. CPA: ${hh.estateCompliance.cpaContact}.`,
        hint: "Click to open Compliance & Guardrails"
      },
      {
        tab: "signoff",
        tone: approved === queue.length && queue.length > 0 ? "ok" : "neutral",
        val: `${approved}/${queue.length}`,
        sub: approved === queue.length ? "Packet ready" : `${queue.length - approved} pending`,
        title: `${hh.name} · Sign-Off Queue`,
        badge: approved === queue.length ? "Ready" : "Pending",
        body: `${approved} of ${queue.length} follow-up items approved with live SHA-256 packet seal ready for clipboard or print.`,
        hint: "Click to review & approve drafts"
      }
    ];

    rowCells.forEach(c => {
      const idx = hoverMeta.length;
      hoverMeta.push({ ...c, hhId: hh.id });
      cells.push(`
        <button type="button" class="mx-cell is-${c.tone}" data-mx-idx="${idx}">
          <span class="mx-val">${esc(c.val)}</span>
          <span class="mx-sub">${esc(c.sub)}</span>
        </button>
      `);
    });
  }

  mx.innerHTML = cells.join("");
  mx.querySelectorAll("[data-jump-hh]").forEach(el => {
    el.addEventListener("click", () => openHousehold(el.dataset.jumpHh, el.dataset.jumpTab));
  });
  mx.querySelectorAll("[data-mx-idx]").forEach(el => {
    const meta = hoverMeta[Number(el.dataset.mxIdx)];
    el.addEventListener("click", () => openHousehold(meta.hhId, meta.tab));
    el.addEventListener("pointerenter", e => showHoverCard(e, meta));
    el.addEventListener("pointerleave", hideHoverCard);
  });

  // Ranked Action Feed
  const feed = [];
  for (const { hh, analysis, waterfall } of snapshots) {
    if (!waterfall.passed) {
      feed.push({
        rank: 0,
        tone: "danger",
        hhId: hh.id,
        tab: "cash",
        title: `${hh.name} · Cash-raise shortfall of ${fmtUsd(waterfall.variance)}`,
        sub: `Target ${fmtUsd(waterfall.targetCash)} exceeds permitted lots — trade approval locked.`,
        badge: "Shortfall",
        cta: "Fix waterfall"
      });
    }
    for (const a of analysis.alerts) {
      const tab = a.code === "BENE-MISMATCH" || a.code === "ADV-PART2A"
        ? "signoff"
        : a.code === "FEE-DRAG" || a.code === "OVERLAP-CONC"
          ? "xray"
          : "cash";
      feed.push({
        rank: a.severity === "high" ? 1 : a.severity === "med" ? 2 : 3,
        tone: a.severity === "high" ? (a.code === "RMD-DUE" || a.code === "WASH-SALE-30D" ? "warn" : "danger") : a.severity === "med" ? "warn" : "accent",
        hhId: hh.id,
        tab,
        title: `${hh.name} · ${a.title.replace(/^FLAG:\s*/i, "")}`,
        sub: a.desc,
        badge: a.code,
        cta: tab === "cash" ? "Cash Engine" : tab === "xray" ? "X-Ray" : "Sign-Off"
      });
    }
  }
  feed.sort((a, b) => a.rank - b.rank);
  document.getElementById("actionFeedMeta").textContent = `${plural(feed.length, "active item")}`;
  const feedEl = document.getElementById("actionFeedList");
  feedEl.innerHTML = feed.slice(0, 12).map(item => `
    <button type="button" class="feed-item" data-hh="${esc(item.hhId)}" data-tab="${esc(item.tab)}">
      <span class="dot dot-${item.tone}"></span>
      <div>
        <div class="feed-title">${esc(item.title)}</div>
        <div class="feed-sub">${esc(item.sub)}</div>
      </div>
      <div class="feed-right">
        <span class="status-pill is-${item.tone === "accent" ? "accent" : item.tone}">${esc(item.badge)}</span>
        <span class="feed-jump">${esc(item.cta)} &rarr;</span>
      </div>
    </button>
  `).join("");
  feedEl.querySelectorAll(".feed-item").forEach(btn => {
    btn.addEventListener("click", () => openHousehold(btn.dataset.hh, btn.dataset.tab));
  });
}

function renderHousehold(current) {
  const { hh, model, analysis, waterfall, queue } = current;
  const sev = householdSeverity(analysis, waterfall);
  const pendingCount = queue.filter(q => q.status === "pending").length;

  const pills = [
    waterfall.passed
      ? `<span class="status-pill is-ok">Balanced &middot; $0.00 diff</span>`
      : `<span class="status-pill is-danger">Shortfall ${fmtUsd(waterfall.variance)}</span>`
  ];
  if (analysis.rmdRemaining > 0) pills.push(`<span class="status-pill is-warn">RMD ${fmtCompactUsd(analysis.rmdRemaining)} due ${esc(hh.rmd.deadline)}</span>`);
  if (analysis.washSaleLots.length > 0) pills.push(`<span class="status-pill is-warn">${plural(analysis.washSaleLots.length, "wash lock")}</span>`);
  if (analysis.alerts.some(a => a.code === "BENE-MISMATCH")) pills.push(`<span class="status-pill is-danger">Bene flag</span>`);
  if (analysis.alerts.some(a => a.code === "ADV-PART2A")) pills.push(`<span class="status-pill is-danger">ADV pending</span>`);

  document.getElementById("householdHeader").innerHTML = `
    <div>
      <div class="hh-title-line">
        <span class="dot dot-${sev}"></span>
        <h1 class="page-title">${esc(hh.name)}</h1>
      </div>
      <div class="hh-meta-line">${esc(hh.advisor)} &middot; ${esc(hh.meetingTime)} &middot; ${fmtUsd(analysis.totalAum)} across ${esc(hh.custodians.join(" + "))} &middot; ${esc(hh.taxBracket)}</div>
    </div>
    <div class="hh-pills">${pills.join("")}</div>
  `;

  document.querySelectorAll(".wf-tab").forEach(btn => {
    const active = btn.dataset.tab === state.activeTab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  document.getElementById("tabPendingBadge").textContent = String(pendingCount);

  document.getElementById("panelCash").classList.toggle("hidden", state.activeTab !== "cash");
  document.getElementById("panelXray").classList.toggle("hidden", state.activeTab !== "xray");
  document.getElementById("panelSignoff").classList.toggle("hidden", state.activeTab !== "signoff");

  if (state.activeTab === "cash") renderCashTab(hh, analysis, waterfall);
  if (state.activeTab === "xray") renderXrayTab(hh, model, analysis);
  if (state.activeTab === "signoff") renderSignoffTab(hh, analysis, waterfall, queue);
}

function renderCashTab(hh, analysis, waterfall) {
  const target = getCashTarget(hh);
  const inp = document.getElementById("cashNeedInput");
  if (document.activeElement !== inp) inp.value = String(target);
  document.querySelectorAll(".chip-btn[data-cash]").forEach(btn => {
    btn.classList.toggle("active", Number(btn.dataset.cash) === target);
  });

  document.getElementById("chkBlockWashSale").checked = state.blockWashSale;
  document.getElementById("chkPrioritizeRmd").checked = state.prioritizeRmd;

  const recon = document.getElementById("cashReconPill");
  recon.className = `status-pill ${waterfall.passed ? "is-ok" : "is-danger"}`;
  recon.textContent = waterfall.passed
    ? "Balanced · $0.00 variance"
    : `Shortfall · ${fmtUsd(waterfall.variance)}`;

  const dragPill = document.getElementById("cashTaxDragPill");
  dragPill.textContent = `Est. LTCG drag: ${fmtUsd(waterfall.estimatedTaxDrag)}`;

  // Filter pill
  const fPill = document.getElementById("sankeyFilterPill");
  const clearBtn = document.getElementById("btnClearCashFilter");
  if (state.cashFilter) {
    fPill.innerHTML = `${esc(state.cashFilter.label)} <button type="button" id="xCashFilter">&times;</button>`;
    fPill.classList.remove("hidden");
    clearBtn.classList.remove("hidden");
    document.getElementById("xCashFilter").addEventListener("click", () => {
      state.cashFilter = null;
      renderAll();
    });
  } else {
    fPill.classList.add("hidden");
    clearBtn.classList.add("hidden");
  }

  // Warnings
  const warnings = [];
  if (!state.blockWashSale) {
    warnings.push(`<div class="inline-alert is-danger">30-day wash-sale block is OFF. Verify loss lots manually before entering orders.</div>`);
  }
  if (waterfall.blockedLots.length > 0) {
    warnings.push(`<div class="inline-alert">Skipped ${plural(waterfall.blockedLots.length, "lot")} under 30-day wash-sale rule: <strong>${waterfall.blockedLots.map(b => `${esc(b.ticker)} (${esc(b.account)})`).join(", ")}</strong></div>`);
  }
  if (!waterfall.passed && waterfall.targetCash > 0) {
    warnings.push(`<div class="inline-alert is-danger">Permitted lots fall <strong>${fmtUsd(waterfall.variance)} short</strong> of target. Approval of the trade-prep ticket stays locked until funded.</div>`);
  }
  document.getElementById("cashWarnings").innerHTML = warnings.join("");

  // Waterfall table
  document.getElementById("waterfallMeta").textContent =
    `Target ${fmtUsd(waterfall.targetCash)} · Staged ${fmtUsd(waterfall.raisedTotal)} · ${plural(waterfall.steps.length, "step")}`;

  document.getElementById("waterfallTableWrap").innerHTML = waterfall.steps.length === 0
    ? `<div style="padding:16px;font-size:12.5px;color:var(--ink-muted);">Enter a cash target above $0 to build the tax-ordered sell waterfall.</div>`
    : `<table class="data-table">
        <thead>
          <tr>
            <th>Priority</th>
            <th>Account</th>
            <th>Ticker</th>
            <th>Bucket</th>
            <th class="num">Amount</th>
            <th>Tax Impact</th>
            <th>Wash Check</th>
          </tr>
        </thead>
        <tbody>
          ${waterfall.steps.map(s => {
            const hl = state.cashFilter && (
              (state.cashFilter.type === "account" && s.account === state.cashFilter.value) ||
              (state.cashFilter.type === "priority" && s.priority === state.cashFilter.value) ||
              (state.cashFilter.type === "ticker" && s.ticker === state.cashFilter.value)
            );
            return `
              <tr class="${hl ? "is-highlighted" : ""}">
                <td>${esc(s.priority)}</td>
                <td>${esc(s.account)}</td>
                <td><button type="button" class="ticker-btn" data-lot-ticker="${esc(s.ticker)}" data-lot-acct="${esc(s.account)}">${esc(s.ticker)}</button></td>
                <td class="txt-muted">${esc(s.bucket)}</td>
                <td class="num cell-primary">${fmtUsd(s.amount)}</td>
                <td class="txt-muted">${esc(s.taxImpact)}</td>
                <td class="${s.washStatus.startsWith("WARNING") ? "txt-danger" : "txt-ok"}">${esc(s.washStatus)}</td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>`;

  document.querySelectorAll("#waterfallTableWrap .ticker-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const lot = hh.holdings.find(h => h.ticker === btn.dataset.lotTicker && h.account === btn.dataset.lotAcct)
        || hh.holdings.find(h => h.ticker === btn.dataset.lotTicker);
      if (lot) {
        state.selectedLotId = lot.id;
        state.cashFilter = { type: "ticker", value: lot.ticker, label: `Lot: ${lot.ticker}` };
        renderAll();
      }
    });
  });

  renderLotInspector(hh, analysis, waterfall);

  // Tax buckets
  document.getElementById("bucketTotalMeta").textContent = fmtUsd(analysis.totalAum);
  const bDefs = [
    { key: "Taxable", cls: "" },
    { key: "Tax-Deferred", cls: "is-warn" },
    { key: "Tax-Free", cls: "is-ok" }
  ];
  document.getElementById("bucketGrid").innerHTML = bDefs.map(b => {
    const val = analysis.buckets[b.key] || 0;
    const pct = analysis.totalAum > 0 ? (val / analysis.totalAum) * 100 : 0;
    return `
      <div class="bucket-card">
        <div class="bucket-head"><span class="bucket-name">${b.key}</span><span class="bucket-pct">${fmtPct(pct)}</span></div>
        <div class="bucket-amt">${fmtCompactUsd(val)}</div>
        <div class="bucket-bar ${b.cls}"><span style="width:${Math.min(100, pct)}%"></span></div>
      </div>
    `;
  }).join("");

  // CRM notes compact strip
  document.getElementById("cashNotesMeta").textContent = plural(hh.crmNotes.length, "note");
  document.getElementById("cashNotesStrip").innerHTML = hh.crmNotes.slice(0, 2).map(n => `
    <div class="note-card">
      <div class="note-meta"><span>${esc(n.author)}</span><span>${esc(n.date)}</span></div>
      <div class="note-title">${esc(n.title)}</div>
      <div class="note-body">${esc(n.body)}</div>
    </div>
  `).join("");

  // Initialize / update ECharts AFTER DOM is visible
  requestAnimationFrame(() => {
    renderSankeyChart(waterfall);
    renderScatterChart(hh, analysis, waterfall);
  });
}

function renderLotInspector(hh, analysis, waterfall) {
  const el = document.getElementById("lotInspector");
  const lot = hh.holdings.find(h => h.id === state.selectedLotId);
  if (!lot) {
    el.classList.add("hidden");
    return;
  }
  const gl = lot.marketValue - lot.costBasis;
  const glPct = lot.costBasis > 0 ? (gl / lot.costBasis) * 100 : 0;
  const washRisk = lot.bucket === "Taxable" && lot.recentBuyDays <= 30;
  const sellAmt = waterfall.steps
    .filter(s => s.account === lot.account && s.ticker === lot.ticker)
    .reduce((sum, s) => sum + s.amount, 0);
  const swap = analysis.feeSwaps.find(f => f.account === lot.account && f.ticker === lot.ticker);

  let recBadge = `<span class="status-pill is-accent">Hold / Keep</span>`;
  if (washRisk) recBadge = `<span class="status-pill is-danger">Wash Lock (${lot.recentBuyDays}d ago)</span>`;
  else if (sellAmt > 0) recBadge = `<span class="status-pill is-ok">Selling ${fmtUsd(sellAmt)}</span>`;
  else if (swap) recBadge = `<span class="status-pill is-warn">Swap &rarr; ${esc(swap.altTicker)} (save ${fmtUsd(swap.annualSavings)}/yr)</span>`;

  el.classList.remove("hidden");
  el.innerHTML = `
    <div class="inspector-left">
      <span class="inspector-ticker">${esc(lot.ticker)}</span>
      ${recBadge}
      <span class="inspector-meta">${esc(lot.name)} &middot; ${esc(lot.account)} (${esc(lot.bucket)})</span>
    </div>
    <div class="inspector-right">
      <span>MV <strong>${fmtUsd(lot.marketValue)}</strong></span>
      <span>Basis <strong>${fmtUsd(lot.costBasis)}</strong></span>
      <span class="${gl >= 0 ? "txt-ok" : "txt-danger"}">G/L <strong>${fmtUsd(gl, true)} (${glPct >= 0 ? "+" : ""}${glPct.toFixed(1)}%)</strong></span>
      <span>ER <strong>${fmtBps(lot.expenseRatioBps)}</strong></span>
      <button type="button" class="link-btn" id="btnDismissLot">Dismiss</button>
    </div>
  `;
  document.getElementById("btnDismissLot").addEventListener("click", () => {
    state.selectedLotId = null;
    if (state.cashFilter?.type === "ticker") state.cashFilter = null;
    renderAll();
  });
}

function renderSankeyChart(waterfall) {
  const ch = ensureChart("sankey", "chartSankey");
  if (!ch) return;

  if (waterfall.targetCash <= 0) {
    ch.clear();
    ch.setOption({
      graphic: {
        type: "text",
        left: "center",
        top: "middle",
        style: { text: "Enter a cash target above $0 to visualize liquidity flow", fill: "#7f8899", fontSize: 12.5, fontFamily: "Albert Sans, sans-serif" }
      }
    });
    return;
  }

  const nodeMap = new Map();
  const addNode = (id, label, color, meta) => {
    if (!nodeMap.has(id)) {
      nodeMap.set(id, { name: id, displayLabel: label, itemStyle: { color, borderColor: "#0a0c10", borderWidth: 1 }, meta });
    }
  };
  const linkMap = new Map();
  const addLink = (source, target, value) => {
    if (value <= 0 || source === target) return;
    const key = `${source}|||${target}`;
    linkMap.set(key, (linkMap.get(key) || 0) + value);
  };

  for (const s of waterfall.steps) {
    const acctId = `acct::${s.account}`;
    const prioId = `prio::${s.priority}`;
    const shortAcct = s.account.length > 30 ? `${s.account.slice(0, 28)}…` : s.account;
    addNode(acctId, shortAcct, "#78a2d4", { type: "account", value: s.amount, label: s.account });
    addNode(prioId, s.priority, s.priority.startsWith("1") ? "#e5a93b" : "#3fbf7f", { type: "priority", value: s.priority, label: s.priority });
    addNode("dest::proceeds", "Staged Proceeds", "#3fbf7f", { type: "dest", label: "Staged Proceeds" });
    addLink(acctId, prioId, s.amount);
    addLink(prioId, "dest::proceeds", s.amount);
  }

  if (!waterfall.passed && waterfall.variance > 0) {
    addNode("acct::short", "Uncovered Need", "#eb5746", { type: "short", label: "Uncovered Need" });
    addNode("prio::short", "Shortfall Gap", "#eb5746", { type: "short", label: "Shortfall Gap" });
    addNode("dest::short", "Shortfall (Blocked)", "#eb5746", { type: "short", label: "Shortfall (Blocked)" });
    addLink("acct::short", "prio::short", waterfall.variance);
    addLink("prio::short", "dest::short", waterfall.variance);
  }

  const nodes = [...nodeMap.values()];
  const links = [...linkMap.entries()].map(([k, val]) => {
    const [source, target] = k.split("|||");
    return { source, target, value: val };
  });

  ch.off("click");
  ch.setOption({
    animationDuration: 350,
    tooltip: {
      trigger: "item",
      backgroundColor: "#0e1117",
      borderColor: "rgba(255,255,255,0.18)",
      textStyle: { color: "#eef1f5", fontFamily: "Albert Sans, sans-serif", fontSize: 12 },
      formatter: p => {
        if (p.dataType === "edge") {
          const sName = nodeMap.get(p.data.source)?.displayLabel || p.data.source;
          const tName = nodeMap.get(p.data.target)?.displayLabel || p.data.target;
          return `<strong>${esc(sName)}</strong> &rarr; <strong>${esc(tName)}</strong><br/>${fmtUsd(p.data.value)}`;
        }
        return `<strong>${esc(p.data.displayLabel || p.name)}</strong><br/>${fmtUsd(p.value)}`;
      }
    },
    series: [{
      type: "sankey",
      left: 12,
      right: 114,
      top: 16,
      bottom: 16,
      nodeAlign: "justify",
      nodeWidth: 14,
      nodeGap: 14,
      draggable: false,
      emphasis: { focus: "adjacency" },
      lineStyle: { color: "gradient", opacity: 0.34, curveness: 0.5 },
      label: {
        color: "#eef1f5",
        fontFamily: "Albert Sans, sans-serif",
        fontSize: 11,
        formatter: p => p.data.displayLabel || p.name
      },
      data: nodes,
      links
    }]
  }, true);

  ch.on("click", p => {
    if (p.dataType !== "node") return;
    if (p.data.name.startsWith("acct::") && p.data.meta?.label) {
      state.cashFilter = { type: "account", value: p.data.meta.label, label: `Account: ${p.data.displayLabel}` };
      renderAll();
    } else if (p.data.name.startsWith("prio::") && p.data.meta?.label) {
      state.cashFilter = { type: "priority", value: p.data.meta.label, label: `Tier: ${p.data.displayLabel}` };
      renderAll();
    }
  });
  ch.resize();
}

function renderScatterChart(hh, analysis, waterfall) {
  const ch = ensureChart("scatter", "chartScatter");
  if (!ch) return;

  const sellKeys = new Set(waterfall.steps.map(s => `${s.account}::${s.ticker}`));
  const washTickers = new Set(
    hh.holdings.filter(h => h.bucket === "Taxable" && h.recentBuyDays <= 30).map(h => h.ticker)
  );
  const swapKeys = new Set(analysis.feeSwaps.map(f => `${f.account}::${f.ticker}`));
  const maxMv = Math.max(...hh.holdings.map(h => h.marketValue), 1);

  const pts = hh.holdings.map(h => {
    const glPct = h.costBasis > 0 ? ((h.marketValue - h.costBasis) / h.costBasis) * 100 : 0;
    const isSell = sellKeys.has(`${h.account}::${h.ticker}`);
    const isWash = h.bucket === "Taxable" && (h.recentBuyDays <= 30 || washTickers.has(h.ticker));
    const isHighEr = swapKeys.has(`${h.account}::${h.ticker}`) || h.expenseRatioBps >= 45;
    let decision = "Hold / Tax-Sheltered";
    let color = "#78a2d4";
    if (isWash && h.recentBuyDays <= 30) { decision = "Wash-Sale Locked (<30d)"; color = "#eb5746"; }
    else if (isSell) { decision = "Active Sell Lot"; color = "#3fbf7f"; }
    else if (isHighEr) { decision = "High-Fee Swap Candidate"; color = "#e5a93b"; }

    const selected = state.selectedLotId === h.id;
    return {
      value: [Number(glPct.toFixed(1)), h.expenseRatioBps, h.marketValue],
      name: h.ticker,
      lot: h,
      decision,
      symbolSize: Math.max(12, Math.min(34, Math.sqrt(h.marketValue / maxMv) * 32)),
      itemStyle: {
        color,
        opacity: selected ? 1 : 0.82,
        borderColor: selected ? "#eef1f5" : "#0a0c10",
        borderWidth: selected ? 2.5 : 1.2
      }
    };
  });

  const maxEr = Math.max(...hh.holdings.map(h => h.expenseRatioBps || 0), 40);
  const yMax = Math.ceil((maxEr + 14) / 10) * 10;

  ch.off("click");
  ch.setOption({
    animationDuration: 320,
    grid: { left: 54, right: 24, top: 38, bottom: 42 },
    tooltip: {
      trigger: "item",
      backgroundColor: "#0e1117",
      borderColor: "rgba(255,255,255,0.18)",
      textStyle: { color: "#eef1f5", fontFamily: "Albert Sans, sans-serif", fontSize: 12 },
      formatter: p => {
        const l = p.data.lot;
        const gl = l.marketValue - l.costBasis;
        return [
          `<strong>${esc(l.ticker)}</strong> · <span style="color:#9aa3b2">${esc(p.data.decision)}</span>`,
          `${esc(l.account)} (${esc(l.bucket)})`,
          `MV: <strong>${fmtUsd(l.marketValue)}</strong> · Basis: ${fmtUsd(l.costBasis)}`,
          `G/L: <strong>${fmtUsd(gl, true)} (${p.value[0]}%)</strong> · ER: <strong>${fmtBps(l.expenseRatioBps)}</strong>`,
          l.recentBuyDays <= 30 ? `<span style="color:#eb5746">Recent buy ${l.recentBuyDays}d ago</span>` : ""
        ].filter(Boolean).join("<br/>");
      }
    },
    xAxis: {
      type: "value",
      name: "Unrealized G/L %",
      nameLocation: "middle",
      nameGap: 25,
      nameTextStyle: { color: "#7f8899", fontSize: 11 },
      axisLabel: { color: "#7f8899", fontSize: 10.5, formatter: "{value}%" },
      splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)" } },
      axisLine: { lineStyle: { color: "rgba(255,255,255,0.12)" } }
    },
    yAxis: {
      type: "value",
      min: -4,
      max: yMax,
      name: "ER (bps)",
      nameGap: 14,
      nameTextStyle: { color: "#7f8899", fontSize: 11, align: "left", padding: [0, 0, 0, -24] },
      axisLabel: { color: "#7f8899", fontSize: 10.5, formatter: v => (v < 0 ? "" : `${v}`) },
      splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)" } }
    },
    series: [{
      type: "scatter",
      data: pts,
      labelLayout: { moveOverlap: "shiftY" },
      label: {
        show: true,
        position: "top",
        distance: 5,
        color: "#eef1f5",
        fontSize: 10,
        fontFamily: "Albert Sans, sans-serif",
        formatter: p => p.data.name
      },
      markLine: {
        silent: true,
        symbol: "none",
        lineStyle: { color: "rgba(255,255,255,0.22)", type: "dashed", width: 1 },
        label: { show: false },
        data: [{ xAxis: 0 }]
      }
    }]
  }, true);

  ch.on("click", p => {
    const lot = p.data?.lot;
    if (!lot) return;
    state.selectedLotId = lot.id;
    state.cashFilter = { type: "ticker", value: lot.ticker, label: `Lot: ${lot.ticker}` };
    renderAll();
  });
  ch.resize();
}

function renderXrayTab(hh, model, analysis) {
  const modelKey = getModelKey(hh.id);
  document.querySelectorAll("#modelPresets .seg-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.model === modelKey);
  });

  const selected = getSelectedSwaps(hh, analysis);
  const activeSwaps = analysis.feeSwaps.filter(f => selected.has(`${f.account}::${f.ticker}`));
  const stagedSavings = activeSwaps.reduce((s, f) => s + f.annualSavings, 0);
  const proFormaFees = Math.max(0, analysis.annualFundFees - stagedSavings);
  const proFormaBps = analysis.totalAum > 0 ? (proFormaFees / analysis.totalAum) * 10000 : 0;
  const maxDrift = Math.max(...analysis.driftRows.map(d => Math.abs(d.diffPct)));

  document.getElementById("xraySummaryStrip").innerHTML = `
    <span class="sum-chip">AUM <strong>${fmtUsd(analysis.totalAum)}</strong></span>
    <span class="sum-chip">Unrealized G/L <strong class="${analysis.totalUnrealized >= 0 ? "txt-ok" : "txt-danger"}">${fmtUsd(analysis.totalUnrealized, true)}</strong></span>
    <span class="sum-chip">ER <strong>${fmtBps(analysis.weightedBps)}</strong> &rarr; <strong class="txt-ok">${fmtBps(proFormaBps)}</strong></span>
    <span class="sum-chip">Max Drift <strong>${fmtPct(maxDrift)}</strong></span>
  `;

  document.getElementById("driftModelSub").textContent = `Benchmark: ${model.label}`;

  // Look-through overlap list (clickable to filter tax lots!)
  const top = analysis.overlapRows[0];
  const topPill = document.getElementById("overlapTopPill");
  topPill.textContent = top ? `Top: ${top.ticker} (${fmtPct(top.pctOfAum)})` : "No overlap";
  topPill.className = `status-pill ${top && top.pctOfAum >= 6.5 ? "is-warn" : "is-accent"}`;

  const ovEl = document.getElementById("overlapList");
  ovEl.innerHTML = analysis.overlapRows.map(o => {
    const active = state.overlapTickerFilter === o.ticker;
    return `
      <button type="button" class="overlap-row ${active ? "active" : ""}" data-ov-ticker="${esc(o.ticker)}">
        <div class="overlap-top">
          <span><strong>${esc(o.ticker)}</strong> &middot; <span class="txt-muted">${fmtUsd(o.totalUsd)}</span></span>
          <span class="${o.pctOfAum >= 6.5 ? "txt-warn" : "txt-muted"}"><strong>${fmtPct(o.pctOfAum)}</strong></span>
        </div>
        <div class="overlap-bar ${o.pctOfAum >= 6.5 ? "is-warn" : ""}"><span style="width:${Math.min(100, o.pctOfAum * 6)}%"></span></div>
        <div class="overlap-src">${esc(o.sources.map(s => `${s.source} ${fmtCompactUsd(s.usd)}`).join(" · "))}</div>
      </button>
    `;
  }).join("");
  ovEl.querySelectorAll(".overlap-row").forEach(btn => {
    btn.addEventListener("click", () => {
      const tk = btn.dataset.ovTicker;
      state.overlapTickerFilter = state.overlapTickerFilter === tk ? null : tk;
      renderAll();
    });
  });

  // Fee-Swap Simulator
  document.getElementById("swapLiveStats").innerHTML =
    `Selected <strong>${activeSwaps.length}/${analysis.feeSwaps.length}</strong> &middot; Save <strong>${fmtUsd(stagedSavings)}/yr</strong> (${fmtBps(analysis.weightedBps)} &rarr; ${fmtBps(proFormaBps)})`;
  document.getElementById("btnStageSwaps").disabled = activeSwaps.length === 0;

  document.getElementById("feeAuditTableWrap").innerHTML = analysis.feeSwaps.length === 0
    ? `<div style="padding:14px;font-size:12.5px;color:var(--ink-muted);">No high-fee legacy mutual funds found for this household.</div>`
    : `<table class="data-table">
        <thead>
          <tr>
            <th style="width:36px;">Use</th>
            <th>Account</th>
            <th>Legacy Fund</th>
            <th class="num">Value</th>
            <th class="num">ER</th>
            <th>ETF Swap</th>
            <th class="num">Annual Savings</th>
            <th>Tax Impact</th>
          </tr>
        </thead>
        <tbody>
          ${analysis.feeSwaps.map(f => {
            const key = `${f.account}::${f.ticker}`;
            return `
              <tr>
                <td><input type="checkbox" class="swap-check" data-swap-key="${esc(key)}" ${selected.has(key) ? "checked" : ""} aria-label="Include swap for ${esc(f.ticker)}" /></td>
                <td>${esc(f.account)}</td>
                <td><span class="cell-primary">${esc(f.ticker)}</span><div class="cell-sub">${esc(f.name)}</div></td>
                <td class="num">${fmtUsd(f.marketValue)}</td>
                <td class="num">${fmtBps(f.currentBps)}</td>
                <td><span class="cell-primary">${esc(f.altTicker)}</span> <span class="txt-muted">(${fmtBps(f.altBps)})</span></td>
                <td class="num txt-ok">+${fmtUsd(f.annualSavings)}/yr</td>
                <td class="${f.isTaxFreeSwap ? "txt-ok" : "txt-muted"}">${esc(f.taxNote)}</td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>`;

  document.querySelectorAll(".swap-check").forEach(chk => {
    chk.addEventListener("change", () => {
      const set = getSelectedSwaps(hh, analysis);
      if (chk.checked) set.add(chk.dataset.swapKey);
      else set.delete(chk.dataset.swapKey);
      renderXrayTab(hh, model, analysis);
    });
  });

  // Tax Lots table (account + overlap filter)
  const ovPill = document.getElementById("lotsOverlapFilterPill");
  let contributingTickers = null;
  if (state.overlapTickerFilter) {
    const row = analysis.overlapRows.find(o => o.ticker === state.overlapTickerFilter);
    if (row) {
      contributingTickers = new Set(row.sources.map(s => s.source.split(" ")[0]));
      ovPill.innerHTML = `Filtering by ${esc(state.overlapTickerFilter)} sources <button type="button" id="xOvFilter">&times;</button>`;
      ovPill.classList.remove("hidden");
      document.getElementById("xOvFilter").addEventListener("click", () => {
        state.overlapTickerFilter = null;
        renderAll();
      });
    }
  } else {
    ovPill.classList.add("hidden");
  }

  const accounts = [...new Set(hh.holdings.map(h => h.account))];
  const accSel = document.getElementById("accountFilter");
  accSel.innerHTML = `<option value="ALL">All accounts (${hh.holdings.length})</option>` +
    accounts.map(a => `<option value="${esc(a)}" ${state.accountFilter === a ? "selected" : ""}>${esc(a)}</option>`).join("");

  let filtered = state.accountFilter === "ALL"
    ? hh.holdings
    : hh.holdings.filter(h => h.account === state.accountFilter);
  if (contributingTickers) {
    filtered = filtered.filter(h => contributingTickers.has(h.ticker));
  }

  document.getElementById("holdingsTableWrap").innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Account</th>
          <th>Bucket</th>
          <th>Ticker</th>
          <th>Class</th>
          <th class="num">Value</th>
          <th class="num">Basis</th>
          <th class="num">G/L</th>
          <th class="num">ER</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${filtered.map(h => {
          const gl = h.marketValue - h.costBasis;
          const glCls = gl > 0 ? "txt-ok" : gl < 0 ? "txt-danger" : "";
          const status = h.bucket === "Taxable" && h.recentBuyDays <= 30
            ? `<span class="status-pill is-warn">Wash lock (${h.recentBuyDays}d)</span>`
            : h.bucket !== "Taxable"
              ? `<span class="txt-muted">Tax-sheltered</span>`
              : gl < 0
                ? `<span class="txt-ok">Loss (${esc(h.holdingPeriod)})</span>`
                : `<span class="txt-muted">Clear (${esc(h.holdingPeriod)})</span>`;
          return `
            <tr class="${state.selectedLotId === h.id ? "is-highlighted" : ""}">
              <td>${esc(h.account)}</td>
              <td class="txt-muted">${esc(h.bucket)}</td>
              <td><button type="button" class="ticker-btn" data-jump-lot="${esc(h.id)}">${esc(h.ticker)}</button><div class="cell-sub">${esc(h.name)}</div></td>
              <td class="txt-muted">${esc(h.assetClass)}</td>
              <td class="num">${fmtUsd(h.marketValue)}</td>
              <td class="num txt-muted">${fmtUsd(h.costBasis)}</td>
              <td class="num ${glCls}">${fmtUsd(gl, true)}</td>
              <td class="num">${fmtBps(h.expenseRatioBps)}</td>
              <td>${status}</td>
            </tr>
          `;
        }).join("")}
      </tbody>
    </table>
  `;

  document.querySelectorAll("[data-jump-lot]").forEach(btn => {
    btn.addEventListener("click", () => {
      const lot = hh.holdings.find(h => h.id === btn.dataset.jumpLot);
      if (lot) openHousehold(hh.id, "cash", { lotId: lot.id, cashFilter: { type: "ticker", value: lot.ticker, label: `Lot: ${lot.ticker}` } });
    });
  });

  requestAnimationFrame(() => renderDriftChart(analysis));
}

function renderDriftChart(analysis) {
  const ch = ensureChart("drift", "chartDrift");
  if (!ch) return;

  const rows = [...analysis.driftRows].reverse();
  const minVal = Math.min(...rows.map(r => r.diffPct), -4);
  const maxVal = Math.max(...rows.map(r => r.diffPct), 4);
  const xMin = Math.floor((minVal * 1.55 - 4) / 10) * 10;
  const xMax = Math.ceil((maxVal * 1.45 + 4) / 10) * 10;

  ch.setOption({
    animationDuration: 320,
    grid: { left: 100, right: 26, top: 14, bottom: 28 },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      backgroundColor: "#0e1117",
      borderColor: "rgba(255,255,255,0.18)",
      textStyle: { color: "#eef1f5", fontFamily: "Albert Sans, sans-serif", fontSize: 12 },
      formatter: items => {
        const r = rows[items[0].dataIndex];
        return `<strong>${esc(r.cls)}</strong><br/>Actual ${fmtPct(r.actualPct)} vs Target ${fmtPct(r.targetPct)}<br/>Drift: <strong>${r.diffPct >= 0 ? "+" : ""}${r.diffPct.toFixed(1)}%</strong> (${r.diffUsd >= 0 ? `Trim ${fmtUsd(r.diffUsd)}` : `Add ${fmtUsd(Math.abs(r.diffUsd))}`})`;
      }
    },
    xAxis: {
      type: "value",
      min: xMin,
      max: xMax,
      interval: 10,
      axisLabel: { color: "#7f8899", fontSize: 10.5, formatter: v => `${v > 0 ? "+" : ""}${v}%` },
      splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)" } }
    },
    yAxis: {
      type: "category",
      data: rows.map(r => r.cls),
      axisLabel: { color: "#eef1f5", fontSize: 11.5 },
      axisLine: { lineStyle: { color: "rgba(255,255,255,0.12)" } },
      axisTick: { show: false }
    },
    series: [{
      type: "bar",
      barWidth: 18,
      data: rows.map(r => ({
        value: Number(r.diffPct.toFixed(1)),
        itemStyle: {
          color: r.diffPct >= 0 ? "#e5a93b" : "#78a2d4",
          borderRadius: r.diffPct >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4]
        },
        label: {
          show: true,
          position: r.diffPct >= 0 ? "right" : "left",
          color: "#9aa3b2",
          fontSize: 10.5,
          formatter: () => r.diffUsd >= 0 ? `Trim ${fmtCompactUsd(r.diffUsd)}` : `Add ${fmtCompactUsd(Math.abs(r.diffUsd))}`
        }
      }))
    }]
  }, true);
  ch.resize();
}

function renderSignoffTab(hh, analysis, waterfall, queue) {
  const approvedCount = queue.filter(q => q.status === "approved" && !q.blocked).length;
  const pill = document.getElementById("queueProgressPill");
  pill.textContent = `${approvedCount}/${queue.length} approved`;
  pill.className = `status-pill ${approvedCount === queue.length && queue.length > 0 ? "is-ok" : "is-warn"}`;

  const listEl = document.getElementById("approvalQueueList");
  listEl.innerHTML = queue.map(item => {
    const stateCls = item.blocked ? "is-danger" : item.status === "approved" ? "is-ok" : item.status === "rejected" ? "" : "is-warn";
    const stateLabel = item.blocked ? "Blocked · Shortfall" : item.status === "approved" ? "Approved" : item.status === "rejected" ? "Skipped" : "Pending review";
    const cardCls = item.blocked ? "is-blocked" : item.status === "approved" ? "is-approved" : "";
    return `
      <div class="review-card ${cardCls}" data-qid="${esc(item.id)}">
        <div class="review-head">
          <div>
            <div class="review-type">${esc(item.type)}</div>
            <div class="review-title">${esc(item.title)}</div>
          </div>
          <span class="status-pill ${stateCls}">${stateLabel}</span>
        </div>
        <textarea class="text-area" rows="5" data-edit-id="${esc(item.id)}">${esc(item.body)}</textarea>
        <div class="review-foot">
          <div class="review-btns">
            <button type="button" class="btn-primary btn-sm" data-action="approve" data-id="${esc(item.id)}" ${item.blocked ? "disabled title='Resolve proceeds shortfall first'" : ""}>Approve</button>
            <button type="button" class="btn-ghost btn-sm" data-action="reject" data-id="${esc(item.id)}">Skip</button>
          </div>
          <span class="review-guardrail ${item.blocked ? "is-blocked" : ""}">${esc(item.guardrail)}</span>
        </div>
      </div>
    `;
  }).join("");

  listEl.querySelectorAll(".text-area").forEach(ta => {
    ta.addEventListener("input", e => {
      const item = queue.find(q => q.id === e.target.dataset.editId);
      if (item) {
        item.body = e.target.value;
        if (item.status === "approved") item.status = "pending";
        updateLivePacket(hh, analysis, waterfall, queue);
      }
    });
  });

  listEl.querySelectorAll("button[data-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const item = queue.find(q => q.id === btn.dataset.id);
      if (!item) return;
      const fb = document.getElementById("reviewFeedback");
      if (btn.dataset.action === "approve" && item.blocked) {
        fb.className = "stage-feedback is-danger";
        fb.textContent = "Cannot approve while cash-raise proceeds are short.";
        logEvent("Approval blocked", `${item.type}: shortfall ${fmtUsd(item.waterfallVariance || 0)}`);
        return;
      }
      item.status = btn.dataset.action === "approve" ? "approved" : "rejected";
      fb.className = "stage-feedback is-ok";
      fb.textContent = item.status === "approved"
        ? `Approved: ${item.type} — sealed into Live Meeting Packet.`
        : `Skipped: ${item.type}.`;
      logEvent(item.status === "approved" ? "Approved" : "Skipped", `${item.type} · ${item.title}`);
      renderAll();
    });
  });

  // Guardrails
  const beneFlag = hh.estateCompliance.beneficiariesVerified.startsWith("FLAG");
  const advFlag = hh.estateCompliance.advDelivered.startsWith("FLAG");
  document.getElementById("guardrailsList").innerHTML = `
    <div class="fact-row">
      <div class="fact-line"><span class="fact-label">2026 RMD Status</span><span class="fact-val ${analysis.rmdRemaining > 0 ? "txt-warn" : "txt-ok"}">${analysis.rmdRemaining > 0 ? `${fmtUsd(analysis.rmdRemaining)} left` : "Not required"}</span></div>
      <div class="fact-note">Primary age ${esc(hh.primaryAge)} &middot; Deadline ${esc(hh.rmd.deadline)}</div>
    </div>
    <div class="fact-row">
      <div class="fact-line"><span class="fact-label">Beneficiaries &amp; Titling</span><span class="fact-val ${beneFlag ? "txt-danger" : "txt-ok"}">${esc(hh.estateCompliance.beneficiariesVerified)}</span></div>
      <div class="fact-note">${esc(hh.estateCompliance.attorneyContact)}</div>
    </div>
    <div class="fact-row">
      <div class="fact-line"><span class="fact-label">Form ADV Part 2A</span><span class="fact-val ${advFlag ? "txt-danger" : "txt-ok"}">${esc(hh.estateCompliance.advDelivered)}</span></div>
      <div class="fact-note">${esc(hh.estateCompliance.cpaContact)}</div>
    </div>
  `;

  document.getElementById("signoffContextBody").innerHTML = `
    <div class="fact-list">
      ${hh.income.map(inc => `<div class="fact-row"><div class="fact-line"><span class="fact-label">${esc(inc.label)}</span><span class="fact-val">${fmtUsd(inc.annual)}/yr</span></div></div>`).join("")}
    </div>
    ${hh.crmNotes.map(n => `
      <div class="note-card">
        <div class="note-meta"><span>${esc(n.author)}</span><span>${esc(n.date)}</span></div>
        <div class="note-title">${esc(n.title)}</div>
        <div class="note-body">${esc(n.body)}</div>
      </div>
    `).join("")}
  `;

  updateLivePacket(hh, analysis, waterfall, queue);
}

function buildCanonicalPacket(hh, waterfall, queue) {
  return {
    schema: "advisorprep.review.v2",
    household: hh.name,
    target_cash_usd: waterfall.targetCash,
    proceeds_reconciled_zero_variance: waterfall.passed && waterfall.variance === 0,
    waterfall_variance_usd: waterfall.variance,
    wash_sale_guard_enabled: state.blockWashSale,
    approved_actions: queue
      .filter(q => q.status === "approved" && !q.blocked)
      .map(a => ({ type: a.type, title: a.title, content: a.body }))
  };
}

async function computeSha256(text) {
  if (window.crypto?.subtle) {
    const buf = new TextEncoder().encode(text);
    const hash = await window.crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  return "unavailable-insecure-context";
}

function updateLivePacket(hh, analysis, waterfall, queue) {
  const approved = queue.filter(q => q.status === "approved" && !q.blocked);
  document.getElementById("packetTitle").textContent = hh.name;
  document.getElementById("packetSub").textContent = `${hh.meetingTime} · ${fmtUsd(analysis.totalAum)} AUM · ${hh.custodians.join(" + ")}`;
  document.getElementById("packetSealState").textContent = approved.length > 0 ? "Sealed" : "Draft";
  document.getElementById("packetSealState").className = `status-pill ${approved.length > 0 ? "is-ok" : "is-accent"}`;

  document.getElementById("packetStatusPills").innerHTML = `
    <span class="status-pill ${waterfall.passed ? "is-ok" : "is-danger"}">${waterfall.passed ? "$0.00 variance" : `Short ${fmtUsd(waterfall.variance)}`}</span>
    <span class="status-pill ${state.blockWashSale ? "is-ok" : "is-danger"}">Wash guard ${state.blockWashSale ? "ON" : "OFF"}</span>
    <span class="status-pill is-accent">${approved.length}/${queue.length} approved</span>
  `;

  document.getElementById("packetApprovedList").innerHTML = approved.length === 0
    ? `<div class="packet-empty">Approve items on the left to seal them into this meeting packet.</div>`
    : approved.map(a => `
        <div class="packet-item">
          <div class="packet-item-title">${esc(a.type)} · ${esc(a.title)}</div>
          <div class="packet-item-body">${esc(a.body)}</div>
        </div>
      `).join("");

  document.getElementById("packetActivityLog").innerHTML = state.auditLog.length === 0
    ? `<div class="activity-row"><span class="activity-time">Ready</span><span class="activity-text">No review events logged in this session yet.</span></div>`
    : state.auditLog.slice(0, 10).map(ev => `
        <div class="activity-row">
          <span class="activity-time">${esc(ev.time)}</span>
          <span class="activity-text"><strong>${esc(ev.action)}</strong> — ${esc(ev.detail)}</span>
        </div>
      `).join("");

  const canonical = JSON.stringify(buildCanonicalPacket(hh, waterfall, queue));
  const seq = ++sealSeq;
  computeSha256(canonical).then(hex => {
    if (seq !== sealSeq) return;
    const el = document.getElementById("packetSha256");
    if (el) el.textContent = hex;
  });
}

function renderPrintSheet(current) {
  const { hh, analysis, waterfall } = current;
  const copilot = runMcpCopilot(hh, analysis, waterfall, "Full meeting brief");
  document.getElementById("printBriefSheet").innerHTML = `
    <div class="print-head">
      <h1>${esc(hh.name)} · Pre-Meeting Review Brief</h1>
      <div class="print-meta">${esc(hh.meetingTime)} · ${esc(hh.advisor)} · AUM ${fmtUsd(analysis.totalAum)} · Weighted ER ${fmtBps(analysis.weightedBps)}</div>
    </div>
    <div class="print-sec">
      <h3>Meeting Agenda</h3>
      <ul style="padding-left:18px;">${copilot.talkingPoints.map(p => `<li style="margin-bottom:5px;">${p}</li>`).join("")}</ul>
    </div>
    <div class="print-sec">
      <h3>Cash-Raise Plan (${fmtUsd(waterfall.targetCash)} · Variance ${fmtUsd(waterfall.variance)})</h3>
      <table class="print-table">
        <thead><tr><th>Priority</th><th>Account</th><th>Ticker</th><th class="num">Amount</th><th>Tax Impact</th></tr></thead>
        <tbody>${waterfall.steps.map(s => `<tr><td>${esc(s.priority)}</td><td>${esc(s.account)}</td><td>${esc(s.ticker)}</td><td class="num">${fmtUsd(s.amount)}</td><td>${esc(s.taxImpact)}</td></tr>`).join("")}</tbody>
      </table>
    </div>
    <div class="print-foot">AdvisorPrep · Browser-local sample brief. Advisor review required before any CRM updates or custodian orders.</div>
  `;
}

// ---------- Command Palette (Ctrl/Cmd + K) ----------
function buildCmdkCatalog(query) {
  const q = query.trim().toLowerCase();
  const items = [
    { group: "Views", title: "Today's Reviews", sub: "Review-Readiness Matrix & action feed", run: () => openOverview() },
    { group: "Views", title: "1 · Cash & Tax Engine", sub: getHousehold().name, run: () => openHousehold(state.selectedId, "cash") },
    { group: "Views", title: "2 · Portfolio X-Ray & Fee Swaps", sub: getHousehold().name, run: () => openHousehold(state.selectedId, "xray") },
    { group: "Views", title: "3 · Sign-Off & Live Packet", sub: getHousehold().name, run: () => openHousehold(state.selectedId, "signoff") },
  ];

  for (const h of state.households) {
    items.push({
      group: "Households",
      title: h.name,
      sub: `${h.meetingTime} · ${h.custodians.join(" + ")}`,
      run: () => openHousehold(h.id, "cash")
    });
  }

  const seenTickers = new Set();
  for (const h of state.households) {
    for (const lot of h.holdings) {
      const k = `${h.id}::${lot.ticker}`;
      if (seenTickers.has(k)) continue;
      seenTickers.add(k);
      items.push({
        group: "Tickers",
        title: `${lot.ticker} — ${lot.name}`,
        sub: `${h.name} · ${fmtCompactUsd(lot.marketValue)}`,
        run: () => openHousehold(h.id, "cash", { lotId: lot.id, cashFilter: { type: "ticker", value: lot.ticker, label: `Lot: ${lot.ticker}` } })
      });
    }
  }

  items.push(
    { group: "Actions", title: "Import Custodian CSV", sub: "Load local holdings file in browser", run: () => openCsvModal() },
    { group: "Actions", title: "Print Client Brief", sub: "Executive print layout", run: () => window.print() }
  );

  if (!q) return items.slice(0, 14);
  return items.filter(it => `${it.title} ${it.sub} ${it.group}`.toLowerCase().includes(q)).slice(0, 16);
}

function renderCmdkList() {
  const q = document.getElementById("cmdkInput").value;
  state.cmdkItems = buildCmdkCatalog(q);
  if (state.cmdkIndex >= state.cmdkItems.length) state.cmdkIndex = 0;

  const list = document.getElementById("cmdkList");
  if (state.cmdkItems.length === 0) {
    list.innerHTML = `<div style="padding:16px;font-size:12.5px;color:var(--ink-dim);text-align:center;">No matching households, tickers, or views.</div>`;
    return;
  }

  let lastGroup = "";
  list.innerHTML = state.cmdkItems.map((it, idx) => {
    const g = it.group !== lastGroup ? `<div class="cmdk-group">${esc(it.group)}</div>` : "";
    lastGroup = it.group;
    return `${g}<button type="button" class="cmdk-item ${idx === state.cmdkIndex ? "active" : ""}" data-cmdk-idx="${idx}">
      <span class="cmdk-item-title">${esc(it.title)}</span>
      <span class="cmdk-item-sub">${esc(it.sub)}</span>
    </button>`;
  }).join("");

  list.querySelectorAll(".cmdk-item").forEach(btn => {
    btn.addEventListener("click", () => {
      const item = state.cmdkItems[Number(btn.dataset.cmdkIdx)];
      closeCmdk();
      if (item) item.run();
    });
  });
}

function openCmdk() {
  hideHoverCard();
  state.cmdkIndex = 0;
  document.getElementById("cmdkModal").classList.remove("hidden");
  const inp = document.getElementById("cmdkInput");
  inp.value = "";
  renderCmdkList();
  inp.focus();
}

function closeCmdk() {
  document.getElementById("cmdkModal").classList.add("hidden");
}

function openCsvModal() {
  hideHoverCard();
  const box = document.getElementById("csvValidationBox");
  box.classList.add("hidden");
  box.classList.remove("is-danger");
  document.getElementById("csvModal").classList.remove("hidden");
}

function closeCsvModal() {
  document.getElementById("csvModal").classList.add("hidden");
}

function bindEvents() {
  document.getElementById("btnBrandHome").addEventListener("click", openOverview);
  document.getElementById("navOverview").addEventListener("click", openOverview);
  document.getElementById("btnOpenSidebar").addEventListener("click", () => setSidebarOpen(true));
  document.getElementById("btnCloseSidebar").addEventListener("click", () => setSidebarOpen(false));
  document.getElementById("sidebarBackdrop").addEventListener("click", () => setSidebarOpen(false));
  document.getElementById("btnTopPacketStatus").addEventListener("click", () => openHousehold(state.selectedId, "signoff"));

  document.querySelectorAll("#custodianFilters .seg-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      state.custodianFilter = btn.dataset.cust;
      renderAll();
    });
  });

  document.querySelectorAll(".wf-tab").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Cash engine controls
  const updateCash = val => {
    state.cashByHousehold[state.selectedId] = Math.max(0, Math.round(Number(val) || 0));
    document.getElementById("stageFeedback").textContent = "";
    renderAll();
  };
  document.getElementById("cashNeedInput").addEventListener("input", e => updateCash(e.target.value));
  document.querySelectorAll(".chip-btn[data-cash]").forEach(btn => {
    btn.addEventListener("click", () => updateCash(btn.dataset.cash));
  });

  document.getElementById("chkBlockWashSale").addEventListener("change", e => {
    state.blockWashSale = e.target.checked;
    logEvent("Rule updated", `30-day wash-sale block: ${state.blockWashSale ? "ON" : "OFF"}`);
    renderAll();
  });

  document.getElementById("chkPrioritizeRmd").addEventListener("change", e => {
    state.prioritizeRmd = e.target.checked;
    logEvent("Rule updated", `Prioritize RMD first: ${state.prioritizeRmd ? "ON" : "OFF"}`);
    renderAll();
  });

  document.getElementById("btnClearCashFilter").addEventListener("click", () => {
    state.cashFilter = null;
    state.selectedLotId = null;
    renderAll();
  });

  document.getElementById("btnStageTradeTicket").addEventListener("click", () => {
    const { hh, waterfall, queue } = computeSnapshot(getHousehold());
    const item = queue.find(q => q.id === `q-trade-${hh.id}`);
    if (item) {
      item.title = `Raise-cash ticket: ${fmtUsd(waterfall.targetCash)} (${waterfall.passed ? "$0.00 diff" : `${fmtUsd(waterfall.variance)} short`})`;
      item.body = waterfall.steps
        .map((s, i) => `${i + 1}. ${s.account}: Raise ${fmtUsd(s.amount)} from ${s.ticker} (${s.taxImpact}; ${s.washStatus})`)
        .join("\n") + `\n\nCheck: Target ${fmtUsd(waterfall.targetCash)} vs. Staged ${fmtUsd(waterfall.raisedTotal)} (diff ${fmtUsd(waterfall.variance)})`;
      item.status = "pending";
      item.blocked = !waterfall.passed;
      item.waterfallVariance = waterfall.variance;
      item.guardrail = waterfall.passed ? "Balanced · manual OMS entry" : "Blocked: proceeds shortfall";
    }
    logEvent("Ticket staged", `${fmtUsd(waterfall.targetCash)} (${waterfall.passed ? "$0.00 diff" : `${fmtUsd(waterfall.variance)} short`})`);
    renderAll();
    const fb = document.getElementById("stageFeedback");
    fb.className = `stage-feedback ${waterfall.passed ? "is-ok" : "is-danger"}`;
    fb.innerHTML = waterfall.passed
      ? `Staged to Sign-Off ($0.00 diff) · <button type="button" class="link-btn" id="jumpSignoffBtn">Open Queue &rarr;</button>`
      : `Staged with ${fmtUsd(waterfall.variance)} shortfall (approval locked) · <button type="button" class="link-btn" id="jumpSignoffBtn">Open Queue &rarr;</button>`;
    document.getElementById("jumpSignoffBtn").addEventListener("click", () => switchTab("signoff"));
  });

  // X-Ray controls
  document.querySelectorAll("#modelPresets .seg-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      state.modelByHousehold[state.selectedId] = btn.dataset.model;
      logEvent("Model benchmark", btn.textContent.trim());
      renderAll();
    });
  });

  document.getElementById("accountFilter").addEventListener("change", e => {
    state.accountFilter = e.target.value;
    renderAll();
  });

  document.getElementById("btnStageSwaps").addEventListener("click", () => {
    const { hh, analysis, queue } = computeSnapshot(getHousehold());
    const set = getSelectedSwaps(hh, analysis);
    const chosen = analysis.feeSwaps.filter(f => set.has(`${f.account}::${f.ticker}`));
    if (chosen.length === 0) return;

    const savings = chosen.reduce((s, f) => s + f.annualSavings, 0);
    const id = `q-swaps-${hh.id}`;
    const existing = queue.find(q => q.id === id);
    const payload = {
      id,
      type: "Fee-Swap Execution Sheet",
      target: "Custodian OMS Prep (Not Routed)",
      title: `IRA/Taxable Fund Swaps (${fmtUsd(savings)}/yr savings)`,
      body: chosen.map((f, i) => `${i + 1}. ${f.account}: Swap ${fmtUsd(f.marketValue)} ${f.ticker} (${fmtBps(f.currentBps)}) -> ${f.altTicker} (${fmtBps(f.altBps)}) | Save ${fmtUsd(f.annualSavings)}/yr | ${f.taxNote}`).join("\n"),
      status: "pending",
      blocked: false,
      guardrail: "Advisor review required before manual order entry"
    };
    if (existing) Object.assign(existing, payload);
    else queue.push(payload);

    logEvent("Fee swaps staged", `${plural(chosen.length, "swap")} · ${fmtUsd(savings)}/yr`);
    renderAll();
    const fb = document.getElementById("swapFeedback");
    fb.className = "stage-feedback is-ok";
    fb.innerHTML = `Staged ${plural(chosen.length, "swap")} (+${fmtUsd(savings)}/yr) · <button type="button" class="link-btn" id="jumpSwapsSignoff">Open Sign-Off &rarr;</button>`;
    document.getElementById("jumpSwapsSignoff").addEventListener("click", () => switchTab("signoff"));
  });

  // Live packet actions
  document.getElementById("btnPrintBrief").addEventListener("click", () => {
    logEvent("Print brief", getHousehold().name);
    window.print();
  });
  document.getElementById("btnPacketPrint").addEventListener("click", () => {
    logEvent("Print brief", getHousehold().name);
    window.print();
  });

  document.getElementById("btnCopyPacket").addEventListener("click", async () => {
    const { hh, analysis, waterfall, queue } = computeSnapshot(getHousehold());
    const approved = queue.filter(q => q.status === "approved" && !q.blocked);
    const sha = await computeSha256(JSON.stringify(buildCanonicalPacket(hh, waterfall, queue)));
    const text = [
      `ADVISORPREP MEETING PACKET — ${hh.name}`,
      `${hh.meetingTime} | ${hh.advisor} | AUM ${fmtUsd(analysis.totalAum)}`,
      `Cash Raise: ${fmtUsd(waterfall.targetCash)} | Variance: ${fmtUsd(waterfall.variance)} (${waterfall.passed ? "Balanced" : "Shortfall"})`,
      `Wash-Sale Guard: ${state.blockWashSale ? "ON" : "OFF"} | SHA-256: ${sha}`,
      "",
      ...(approved.length === 0 ? ["No items approved yet."] : approved.flatMap((a, i) => [`${i + 1}. ${a.type} — ${a.title}`, a.body, ""]))
    ].join("\n");
    const fb = document.getElementById("packetFeedback");
    try {
      await navigator.clipboard.writeText(text);
      fb.className = "stage-feedback is-ok";
      fb.textContent = "Copied approved packet + SHA-256 seal.";
    } catch {
      fb.className = "stage-feedback is-danger";
      fb.textContent = "Clipboard unavailable in this browser context.";
    }
  });

  document.getElementById("btnExportJson").addEventListener("click", () => {
    const { hh, waterfall, queue } = computeSnapshot(getHousehold());
    const payload = buildCanonicalPacket(hh, waterfall, queue);
    const fb = document.getElementById("packetFeedback");
    if (payload.approved_actions.length === 0) {
      fb.className = "stage-feedback is-danger";
      fb.textContent = "Approve at least one item before exporting JSON.";
      return;
    }
    const blob = new Blob([JSON.stringify({ ...payload, exported_at: new Date().toISOString(), activity_log: state.auditLog }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `advisorprep-${hh.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    fb.className = "stage-feedback is-ok";
    fb.textContent = `Exported JSON (${plural(payload.approved_actions.length, "item")}).`;
    logEvent("JSON exported", plural(payload.approved_actions.length, "approved item"));
    renderAll();
  });

  // Command palette
  document.getElementById("btnSidebarSearch").addEventListener("click", openCmdk);
  document.getElementById("btnTopCmdk").addEventListener("click", openCmdk);
  document.getElementById("cmdkModal").addEventListener("click", e => {
    if (e.target.id === "cmdkModal") closeCmdk();
  });
  document.getElementById("cmdkInput").addEventListener("input", () => {
    state.cmdkIndex = 0;
    renderCmdkList();
  });
  document.getElementById("cmdkInput").addEventListener("keydown", e => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (state.cmdkItems.length) state.cmdkIndex = (state.cmdkIndex + 1) % state.cmdkItems.length;
      renderCmdkList();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (state.cmdkItems.length) state.cmdkIndex = (state.cmdkIndex - 1 + state.cmdkItems.length) % state.cmdkItems.length;
      renderCmdkList();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = state.cmdkItems[state.cmdkIndex];
      closeCmdk();
      if (item) item.run();
    }
  });

  // CSV Modal
  document.getElementById("btnOpenCsvModal").addEventListener("click", openCsvModal);
  document.getElementById("btnCloseCsvModal").addEventListener("click", closeCsvModal);
  document.getElementById("btnCancelCsv").addEventListener("click", closeCsvModal);
  document.getElementById("csvModal").addEventListener("click", e => {
    if (e.target.id === "csvModal") closeCsvModal();
  });
  document.getElementById("btnLoadSampleCsv").addEventListener("click", () => {
    document.getElementById("csvTextarea").value = SAMPLE_CUSTODIAN_CSV;
  });
  document.getElementById("csvFileInput").addEventListener("change", e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => { document.getElementById("csvTextarea").value = String(ev.target?.result || ""); };
    reader.readAsText(file);
  });
  document.getElementById("btnApplyCsv").addEventListener("click", () => {
    const raw = document.getElementById("csvTextarea").value.trim();
    const res = parseCustodianCsv(raw);
    const box = document.getElementById("csvValidationBox");
    if (!res.ok) {
      box.textContent = res.error;
      box.className = "inline-alert is-danger";
      return;
    }
    const customId = "imported-csv-household";
    const idx = state.households.findIndex(h => h.id === customId);
    const imported = {
      id: customId,
      name: "Imported CSV Household",
      meetingTime: "Local CSV import",
      advisor: "Advisor review",
      primaryAge: 68,
      taxBracket: "35% Fed / 9.3% CA",
      custodians: [...new Set(res.holdings.map(h => h.custodian))],
      ipsModel: MODEL_PRESETS.balanced,
      rmd: { requiredAnnual: 0, takenYtd: 0, deadline: "N/A" },
      defaultCashNeed: 150000,
      cashNeedReason: "Imported CSV liquidity check",
      income: [
        { label: "Estimated portfolio yield", annual: Math.round(res.holdings.reduce((s, h) => s + h.marketValue, 0) * 0.022) },
        { label: "Target annual distribution", annual: 180000 }
      ],
      estateCompliance: {
        advDelivered: "Verify on file",
        beneficiariesVerified: "Verify at custodian",
        cpaContact: "Client CPA",
        attorneyContact: "Estate counsel"
      },
      crmNotes: [{
        date: new Date().toISOString().slice(0, 10),
        author: "CSV Import",
        title: `Loaded ${plural(res.holdings.length, "lot")} locally`,
        body: res.warnings.length ? `Warnings: ${res.warnings.join(" | ")}` : "Columns validated cleanly with zero ambiguous rows."
      }],
      holdings: res.holdings
    };
    if (idx >= 0) state.households[idx] = imported;
    else state.households.push(imported);
    delete state.queuesByHousehold[customId];
    delete state.selectedSwapsByHousehold[customId];
    state.cashByHousehold[customId] = imported.defaultCashNeed;
    logEvent("CSV imported", `${plural(res.holdings.length, "lot")} loaded locally`);
    closeCsvModal();
    openHousehold(customId, "cash");
  });

  // Global keyboard shortcuts
  document.addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      const open = !document.getElementById("cmdkModal").classList.contains("hidden");
      if (open) closeCmdk();
      else openCmdk();
      return;
    }
    if (e.key === "Escape") {
      if (!document.getElementById("cmdkModal").classList.contains("hidden")) closeCmdk();
      if (!document.getElementById("csvModal").classList.contains("hidden")) closeCsvModal();
      hideHoverCard();
    }
  });

  window.addEventListener("resize", () => {
    if (charts.sankey) charts.sankey.resize();
    if (charts.scatter) charts.scatter.resize();
    if (charts.drift) charts.drift.resize();
  });
}

bindEvents();
renderAll();
