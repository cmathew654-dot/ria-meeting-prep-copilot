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
  households: structuredClone(HOUSEHOLDS),
  selectedId: HOUSEHOLDS[0].id,
  modelKey: "household",
  accountFilter: "ALL",
  cashNeed: HOUSEHOLDS[0].defaultCashNeed,
  blockWashSale: true,
  prioritizeRmd: true,
  queuesByHousehold: {},
  auditLog: []
};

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

function currentHousehold() {
  return state.households.find(h => h.id === state.selectedId) || state.households[0];
}

function currentTargetModel(hh) {
  if (state.modelKey === "household") return hh.ipsModel;
  return MODEL_PRESETS[state.modelKey] || hh.ipsModel;
}

function logEvent(action, detail) {
  const ts = new Date().toLocaleTimeString("en-US", {
    hour12: true,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  state.auditLog.unshift({ time: ts, household: currentHousehold().name, action, detail });
  if (state.auditLog.length > 40) state.auditLog.pop();
  renderAuditLog();
}

function ensureQueue(hh, analysis, waterfall) {
  if (!state.queuesByHousehold[hh.id]) {
    state.queuesByHousehold[hh.id] = buildInitialQueue(hh, analysis, waterfall);
  }
  return state.queuesByHousehold[hh.id];
}

function populateHouseholdSelect() {
  const sel = document.getElementById("householdSelect");
  sel.innerHTML = "";
  for (const h of state.households) {
    const aum = h.holdings.reduce((s, x) => s + x.marketValue, 0);
    const opt = document.createElement("option");
    opt.value = h.id;
    opt.textContent = `${h.name} · ${fmtUsd(aum)}`;
    if (h.id === state.selectedId) opt.selected = true;
    sel.appendChild(opt);
  }
}

function renderAll() {
  const hh = currentHousehold();
  const model = currentTargetModel(hh);
  const analysis = analyzePortfolio(hh, model);
  const waterfall = buildRaiseCashWaterfall(hh, analysis, state.cashNeed, {
    blockWashSale: state.blockWashSale,
    prioritizeRmd: state.prioritizeRmd
  });
  const copilot = runMcpCopilot(hh, analysis, waterfall, "Full meeting brief");
  const queue = ensureQueue(hh, analysis, waterfall);

  renderHero(hh, analysis, waterfall);
  renderBriefSection(hh, analysis, waterfall);
  renderCashSection(hh, analysis, waterfall);
  renderHoldingsSection(hh, model, analysis);
  renderReviewSection(queue);
  renderNotesSection(hh, copilot);
  renderPrintSheet(hh, analysis, waterfall, copilot);
  renderAuditLog();
}

function renderHero(hh, analysis, waterfall) {
  document.getElementById("heroLine1").textContent = hh.name;
  const line2 = waterfall.passed
    ? analysis.rmdRemaining > 0
      ? "needs one decision."
      : "is ready to review."
    : "cash raise is short.";
  document.getElementById("heroLine2").textContent = line2;

  const washCount = waterfall.blockedLots.length;
  const leadParts = [];
  if (analysis.rmdRemaining > 0) {
    leadParts.push(`Take the remaining ${fmtUsd(analysis.rmdRemaining)} RMD before ${hh.rmd.deadline}`);
    leadParts.push(`cover the rest of ${fmtUsd(waterfall.targetCash)} without triggering a wash sale`);
  } else {
    leadParts.push(`Stage ${fmtUsd(waterfall.targetCash)} across ${hh.custodians.join(" and ")}`);
    leadParts.push(
      washCount > 0
        ? `leaving ${plural(washCount, "wash-sale lot")} untouched`
        : "with clear tax-lot routing"
    );
  }
  document.getElementById("heroLead").textContent = `${leadParts.join(", ")}.`;
  document.getElementById("heroLotsLink").textContent = `See ${plural(hh.holdings.length, "tax lot")}`;
  document.getElementById("heroMeta").textContent =
    `${hh.advisor} · ${hh.meetingTime} · ${fmtUsd(analysis.totalAum)} across ${hh.custodians.join(" and ")} · Synthetic local demo`;

  const slab = document.getElementById("heroSlab");
  const rightPane = slab.closest(".hero-right");
  slab.classList.toggle("is-short", !waterfall.passed);
  rightPane.classList.toggle("status-is-short", !waterfall.passed);
  document.getElementById("heroSlabAmount").textContent = fmtUsd(waterfall.targetCash);
  document.getElementById("heroSlabStatus").textContent = waterfall.passed
    ? `Reconciled with $0.00 variance · ${plural(washCount, "wash-sale block")}`
    : `Short ${fmtUsd(waterfall.variance)} after available lots · blocked from sign-off`;

  const readout = document.getElementById("heroVarianceReadout");
  readout.textContent = waterfall.passed
    ? "Variance $0.00"
    : `Short ${fmtUsd(waterfall.variance)}`;
  readout.classList.toggle("is-short", !waterfall.passed);

  const inp = document.getElementById("cashNeedInput");
  const sld = document.getElementById("cashNeedSlider");
  const maxSlider = Math.max(500000, Math.round(analysis.totalAum * 0.25));
  if (document.activeElement !== inp) inp.value = state.cashNeed;
  sld.max = maxSlider;
  sld.value = Math.min(maxSlider, state.cashNeed);
  document.getElementById("chkBlockWashSale").checked = state.blockWashSale;
  document.getElementById("chkPrioritizeRmd").checked = state.prioritizeRmd;

  const stepRows = waterfall.steps.map(s => `
    <div class="live-step-row">
      <span>${esc(s.ticker)} · ${esc(s.account)}</span>
      <span>${fmtUsd(s.amount)}</span>
    </div>
  `);
  if (!waterfall.passed) {
    stepRows.push(`
      <div class="live-step-row is-short">
        <span>Shortfall after available lots</span>
        <span>${fmtUsd(waterfall.variance)} short</span>
      </div>
    `);
  }
  if (analysis.totalFeeSavings > 0) {
    stepRows.push(`
      <div class="live-step-row">
        <span>Avoidable IRA fund fees</span>
        <span>${fmtUsd(analysis.totalFeeSavings)}/yr</span>
      </div>
    `);
  }
  const topOverlap = analysis.overlapRows[0];
  if (topOverlap) {
    stepRows.push(`
      <div class="live-step-row">
        <span>${esc(topOverlap.ticker)} look-through exposure</span>
        <span>${fmtPct(topOverlap.pctOfAum)}</span>
      </div>
    `);
  }
  if (stepRows.length === 0) {
    stepRows.push(`
      <div class="live-step-row">
        <span>Enter a cash amount above $0 to stage tickets</span>
        <span>$0</span>
      </div>
    `);
  }
  document.getElementById("heroLiveSteps").innerHTML = stepRows.join("");
  document.getElementById("heroTaxNote").textContent =
    `Est. Fed LTCG drag: ${fmtUsd(waterfall.estimatedTaxDrag)}`;
}

function renderBriefSection(hh, analysis, waterfall) {
  document.getElementById("briefIntro").textContent =
    `${hh.taxBracket} · ${hh.cashNeedReason || "Liquidity plan"}. Every figure updates live from browser-local holdings math.`;

  const cashStateCls = waterfall.passed ? "is-good" : "is-short";
  document.getElementById("briefFigures").innerHTML = `
    <div class="fig-item">
      <div class="fig-label">Portfolio</div>
      <div class="fig-value">${fmtUsd(analysis.totalAum)}</div>
      <div class="fig-sub">${plural(hh.holdings.length, "tax lot")}</div>
    </div>
    <div class="fig-item">
      <div class="fig-label">Remaining 2026 RMD</div>
      <div class="fig-value">${analysis.rmdRemaining > 0 ? fmtUsd(analysis.rmdRemaining) : "None"}</div>
      <div class="fig-sub">${analysis.rmdRemaining > 0 ? `Due ${esc(hh.rmd.deadline)}` : "Not required"}</div>
    </div>
    <div class="fig-item">
      <div class="fig-label">Cash raise plan</div>
      <div class="fig-value ${cashStateCls}">${fmtUsd(waterfall.targetCash)}</div>
      <div class="fig-sub">${waterfall.passed ? "Balanced ($0.00 diff)" : `${fmtUsd(waterfall.variance)} short`}</div>
    </div>
    <div class="fig-item">
      <div class="fig-label">Avoidable fee drag</div>
      <div class="fig-value">${fmtUsd(analysis.totalFeeSavings)}/yr</div>
      <div class="fig-sub">${fmtBps(analysis.weightedBps)} weighted ER</div>
    </div>
  `;

  const agenda = [];
  if (analysis.rmdRemaining > 0) {
    agenda.push({
      title: `Take ${fmtUsd(analysis.rmdRemaining)} remaining 2026 RMD before ${hh.rmd.deadline}`,
      desc: "Pull from higher-fee IRA mutual funds first, or consider a QCD if charitable giving is planned.",
      label: "Cash waterfall",
      href: "#section-cash"
    });
  }
  agenda.push({
    title: waterfall.passed
      ? `Confirm ${fmtUsd(waterfall.targetCash)} cash-raise plan (${plural(waterfall.steps.length, "ticket")})`
      : `Resolve ${fmtUsd(waterfall.variance)} shortfall on ${fmtUsd(waterfall.targetCash)} target`,
    desc: waterfall.blockedLots.length
      ? `${plural(waterfall.blockedLots.length, "lot")} held back by the 30-day wash-sale window. Variance is ${fmtUsd(waterfall.variance)}.`
      : `Proceeds reconcile with ${fmtUsd(waterfall.variance)} variance. Est. federal LTCG drag: ${fmtUsd(waterfall.estimatedTaxDrag)}.`,
    label: "Review steps",
    href: "#section-cash"
  });
  if (analysis.feeSwaps.length > 0) {
    const iraSwaps = analysis.feeSwaps.filter(f => f.isTaxFreeSwap).length;
    agenda.push({
      title: `Save ${fmtUsd(analysis.totalFeeSavings)}/yr in legacy mutual-fund fees`,
      desc: `${iraSwaps} of ${analysis.feeSwaps.length} high-fee positions sit in tax-sheltered accounts with low-cost ETF replacements.`,
      label: "Compare swaps",
      href: "#section-holdings"
    });
  }
  const top = analysis.overlapRows[0];
  if (top) {
    agenda.push({
      title: `Check ${top.ticker} look-through concentration at ${fmtPct(top.pctOfAum)} (${fmtUsd(top.totalUsd)})`,
      desc: `Aggregated across ${top.sources.map(s => s.source).join(", ")}.`,
      label: "See overlap",
      href: "#section-holdings"
    });
  }

  document.getElementById("agendaList").innerHTML = agenda
    .map(item => `
      <li class="agenda-item">
        <div>
          <div class="agenda-title">${esc(item.title)}</div>
          <div class="agenda-desc">${esc(item.desc)}</div>
        </div>
        <a href="${item.href}" class="agenda-jump">${esc(item.label)}</a>
      </li>
    `)
    .join("");
}

function renderCashSection(hh, analysis, waterfall) {
  document.getElementById("cashMeta").textContent =
    `${hh.name} · ${hh.cashNeedReason || "Liquidity waterfall"} · ${state.blockWashSale ? "Wash-sale guard active" : "Wash-sale guard off"}`;

  const badge = document.getElementById("reconBadge");
  badge.className = `status-text ${waterfall.passed ? "" : "is-short"}`;
  badge.textContent = waterfall.passed
    ? "Balanced · $0.00 variance"
    : `Shortfall ${fmtUsd(waterfall.variance)}`;

  const warnings = [];
  if (!state.blockWashSale) {
    warnings.push("30-day wash-sale block is turned off. Verify loss lots manually before entering orders.");
  }
  if (waterfall.blockedLots.length) {
    warnings.push(
      `Skipped ${plural(waterfall.blockedLots.length, "lot")} under wash-sale rule: ` +
      waterfall.blockedLots.map(b => `${b.ticker} (${b.account})`).join(", ")
    );
  }

  document.getElementById("waterfallOutput").innerHTML = `
    <div class="kpi-strip">
      <div class="fig-item"><div class="fig-label">Target</div><div class="fig-value">${fmtUsd(waterfall.targetCash)}</div></div>
      <div class="fig-item"><div class="fig-label">Staged proceeds</div><div class="fig-value">${fmtUsd(waterfall.raisedTotal)}</div></div>
      <div class="fig-item"><div class="fig-label">Variance</div><div class="fig-value ${waterfall.passed ? "is-good" : "is-short"}">${fmtUsd(waterfall.variance)}</div></div>
      <div class="fig-item"><div class="fig-label">Est. Fed LTCG drag</div><div class="fig-value">${fmtUsd(waterfall.estimatedTaxDrag)}</div></div>
    </div>
    ${warnings.map(w => `<div class="wf-warning">${esc(w)}</div>`).join("")}
    ${waterfall.steps.length === 0
      ? `<p class="txt-muted">Enter a cash amount above $0 in the top panel to see sell steps.</p>`
      : `<div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Priority</th>
                <th>Account</th>
                <th>Ticker</th>
                <th>Bucket</th>
                <th class="num">Amount</th>
                <th>Tax impact</th>
                <th>Wash check</th>
              </tr>
            </thead>
            <tbody>
              ${waterfall.steps.map(s => `
                <tr>
                  <td>${esc(s.priority)}</td>
                  <td>${esc(s.account)}</td>
                  <td><strong>${esc(s.ticker)}</strong></td>
                  <td>${esc(s.bucket)}</td>
                  <td class="num"><strong>${fmtUsd(s.amount)}</strong></td>
                  <td>${esc(s.taxImpact)}</td>
                  <td class="${s.washStatus.startsWith("WARNING") ? "txt-alert" : "txt-good"}">${esc(s.washStatus)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>`
    }
  `;

  const bucketDefs = [
    { key: "Taxable", cls: "", note: "Brokerage & trust · LTCG and loss harvesting" },
    { key: "Tax-Deferred", cls: "", note: "IRA / 401(k) · ordinary income & RMD" },
    { key: "Tax-Free", cls: "is-roth", note: "Roth · tax-free growth & legacy" }
  ];
  document.getElementById("mmBucketGrid").innerHTML = bucketDefs
    .map(b => {
      const val = analysis.buckets[b.key] || 0;
      const pct = analysis.totalAum > 0 ? (val / analysis.totalAum) * 100 : 0;
      return `
        <div class="bucket-card ${b.cls}">
          <div class="bucket-name">${esc(b.key)}</div>
          <div class="bucket-amt">${fmtUsd(val)}</div>
          <div class="bucket-sub">${fmtPct(pct)} of AUM · ${esc(b.note)}</div>
        </div>
      `;
    })
    .join("");

  document.getElementById("mmIncomeGrid").innerHTML = hh.income
    .map(inc => `
      <div class="fact-row">
        <span class="fact-row-label">${esc(inc.label)}</span>
        <span class="fact-row-val">${fmtUsd(inc.annual)}/yr</span>
      </div>
    `)
    .join("");

  document.getElementById("mmGuardrails").innerHTML = `
    <div>
      <div class="fact-row">
        <span class="fact-row-label">2026 RMD</span>
        <span class="fact-row-val">${analysis.rmdRemaining > 0 ? `${fmtUsd(analysis.rmdRemaining)} left` : "None required"}</span>
      </div>
      <div class="fact-row-note">Age ${esc(hh.primaryAge)} · Deadline ${esc(hh.rmd.deadline)}</div>
    </div>
    <div>
      <div class="fact-row">
        <span class="fact-row-label">Beneficiaries &amp; titling</span>
        <span class="fact-row-val">${esc(hh.estateCompliance.beneficiariesVerified)}</span>
      </div>
      <div class="fact-row-note">${esc(hh.estateCompliance.attorneyContact)}</div>
    </div>
    <div>
      <div class="fact-row">
        <span class="fact-row-label">Form ADV &amp; CPA</span>
        <span class="fact-row-val">${esc(hh.estateCompliance.advDelivered)}</span>
      </div>
      <div class="fact-row-note">${esc(hh.estateCompliance.cpaContact)}</div>
    </div>
  `;
}

function renderHoldingsSection(hh, model, analysis) {
  document.querySelectorAll("#modelPresets .preset-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.model === state.modelKey);
  });
  document.getElementById("holdingsMeta").textContent =
    `${hh.name} · Compared against ${model.label}`;

  const maxDrift = Math.max(...analysis.driftRows.map(d => Math.abs(d.diffPct)));
  document.getElementById("xrayKpis").innerHTML = `
    <div class="fig-item">
      <div class="fig-label">Household AUM</div>
      <div class="fig-value">${fmtUsd(analysis.totalAum)}</div>
      <div class="fig-sub">${esc(hh.custodians.join(" + "))}</div>
    </div>
    <div class="fig-item">
      <div class="fig-label">Unrealized G/L</div>
      <div class="fig-value">${fmtUsd(analysis.totalUnrealized, true)}</div>
      <div class="fig-sub">Basis ${fmtUsd(analysis.totalBasis)}</div>
    </div>
    <div class="fig-item">
      <div class="fig-label">Weighted fee drag</div>
      <div class="fig-value">${fmtBps(analysis.weightedBps)}</div>
      <div class="fig-sub">${fmtUsd(analysis.annualFundFees)}/yr total</div>
    </div>
    <div class="fig-item">
      <div class="fig-label">Max model drift</div>
      <div class="fig-value">${fmtPct(maxDrift)}</div>
      <div class="fig-sub">vs. ${esc(model.label)}</div>
    </div>
  `;

  document.getElementById("driftStatusTag").textContent = model.label;
  document.getElementById("driftBars").innerHTML = analysis.driftRows
    .map(r => {
      const over = r.diffPct > 2.5;
      const action = r.diffUsd > 0 ? `Trim ${fmtUsd(r.diffUsd)}` : `Add ${fmtUsd(Math.abs(r.diffUsd))}`;
      return `
        <div>
          <div class="bar-top">
            <span><strong>${esc(r.cls)}</strong> · ${fmtUsd(r.actualUsd)}</span>
            <span class="txt-muted">${fmtPct(r.actualPct)} vs ${fmtPct(r.targetPct)} · ${esc(action)}</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill ${over ? "is-over" : ""}" style="width:${Math.min(100, r.actualPct)}%"></div>
            <div class="bar-tick" style="left:${Math.min(100, r.targetPct)}%"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const top = analysis.overlapRows[0];
  document.getElementById("overlapTag").textContent = top ? `Top: ${top.ticker} (${fmtPct(top.pctOfAum)})` : "";
  document.getElementById("overlapList").innerHTML = analysis.overlapRows
    .map(o => `
      <div>
        <div class="bar-top">
          <span><strong>${esc(o.ticker)}</strong></span>
          <span><strong>${fmtUsd(o.totalUsd)}</strong> <span class="txt-muted">(${fmtPct(o.pctOfAum)})</span></span>
        </div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${Math.min(100, o.pctOfAum * 6)}%"></div>
        </div>
        <div class="bar-note">${esc(o.sources.map(s => `${s.source} ${fmtUsd(s.usd)}`).join(" · "))}</div>
      </div>
    `)
    .join("");

  document.getElementById("feeSavingsTag").textContent = `Save ${fmtUsd(analysis.totalFeeSavings)}/yr`;
  document.getElementById("feeAuditTableWrap").innerHTML = analysis.feeSwaps.length === 0
    ? `<p class="txt-muted">No high-fee mutual funds detected.</p>`
    : `<table>
        <thead>
          <tr>
            <th>Account</th>
            <th>Holding</th>
            <th class="num">Value</th>
            <th class="num">ER</th>
            <th>Replacement</th>
            <th class="num">Savings</th>
            <th>Tax note</th>
          </tr>
        </thead>
        <tbody>
          ${analysis.feeSwaps.map(f => `
            <tr>
              <td>${esc(f.account)}</td>
              <td><strong>${esc(f.ticker)}</strong> · <span class="txt-muted">${esc(f.name)}</span></td>
              <td class="num">${fmtUsd(f.marketValue)}</td>
              <td class="num">${fmtBps(f.currentBps)}</td>
              <td><strong>${esc(f.altTicker)}</strong> (${fmtBps(f.altBps)})</td>
              <td class="num txt-good">${fmtUsd(f.annualSavings)}/yr</td>
              <td class="${f.isTaxFreeSwap ? "txt-good" : "txt-muted"}">${esc(f.taxNote)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>`;

  const accounts = [...new Set(hh.holdings.map(h => h.account))];
  const accSel = document.getElementById("accountFilter");
  accSel.innerHTML = `<option value="ALL">All accounts (${hh.holdings.length})</option>` +
    accounts.map(a => `<option value="${esc(a)}" ${state.accountFilter === a ? "selected" : ""}>${esc(a)}</option>`).join("");

  const filtered = state.accountFilter === "ALL"
    ? hh.holdings
    : hh.holdings.filter(h => h.account === state.accountFilter);

  document.getElementById("holdingsTableWrap").innerHTML = `
    <table>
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
          const glCls = gl > 0 ? "txt-good" : gl < 0 ? "txt-alert" : "";
          const status =
            h.bucket === "Taxable" && h.recentBuyDays <= 30
              ? `<span class="txt-alert">Wash lock (${h.recentBuyDays}d)</span>`
              : h.bucket !== "Taxable"
                ? `<span class="txt-muted">Tax-sheltered</span>`
                : gl < 0
                  ? `<span class="txt-good">Loss (${esc(h.holdingPeriod)})</span>`
                  : `<span class="txt-muted">Clear (${esc(h.holdingPeriod)})</span>`;
          return `
            <tr>
              <td>${esc(h.account)}</td>
              <td>${esc(h.bucket)}</td>
              <td><strong>${esc(h.ticker)}</strong><br><span class="txt-muted">${esc(h.name)}</span></td>
              <td>${esc(h.assetClass)}</td>
              <td class="num">${fmtUsd(h.marketValue)}</td>
              <td class="num">${fmtUsd(h.costBasis)}</td>
              <td class="num ${glCls}">${fmtUsd(gl, true)}</td>
              <td class="num">${fmtBps(h.expenseRatioBps)}</td>
              <td>${status}</td>
            </tr>
          `;
        }).join("")}
      </tbody>
    </table>
  `;
}

function renderReviewSection(queue) {
  const approvedCount = queue.filter(q => q.status === "approved").length;
  const pendingCount = queue.filter(q => q.status === "pending").length;
  document.getElementById("queueSummary").textContent =
    `${approvedCount} approved · ${pendingCount} pending`;

  const qEl = document.getElementById("approvalQueueList");
  qEl.innerHTML = queue
    .map(item => {
      const stateCls =
        item.status === "approved" ? "is-approved" : item.status === "rejected" ? "is-rejected" : "";
      const stateLabel =
        item.status === "approved" ? "Approved" : item.status === "rejected" ? "Skipped" : "Pending review";
      return `
        <div class="review-card" data-qid="${esc(item.id)}">
          <div class="review-head">
            <div class="review-title">${esc(item.title)}<span class="review-type">${esc(item.type)}</span></div>
            <span class="review-state ${stateCls}">${stateLabel}</span>
          </div>
          <textarea class="review-input" rows="4" data-edit-id="${esc(item.id)}">${esc(item.body)}</textarea>
          <div class="review-actions">
            <button type="button" class="btn-primary" data-action="approve" data-id="${esc(item.id)}" ${item.blocked ? "disabled title='Resolve proceeds shortfall first'" : ""}>Approve</button>
            <button type="button" class="link-underlined" data-action="reject" data-id="${esc(item.id)}">Skip</button>
            <span class="review-guardrail ${item.blocked ? "is-blocked" : ""}">${esc(item.guardrail)}</span>
          </div>
        </div>
      `;
    })
    .join("");

  qEl.querySelectorAll(".review-input").forEach(ta => {
    ta.addEventListener("input", e => {
      const item = queue.find(q => q.id === e.target.dataset.editId);
      if (item) {
        item.body = e.target.value;
        if (item.status === "approved") item.status = "pending";
      }
    });
  });

  qEl.querySelectorAll("button[data-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const item = queue.find(q => q.id === btn.dataset.id);
      if (!item) return;
      if (btn.dataset.action === "approve" && item.blocked) {
        logEvent("APPROVAL_BLOCKED", `${item.type}: proceeds shortfall ${fmtUsd(item.waterfallVariance || 0)}`);
        const fb = document.getElementById("exportFeedback");
        fb.style.color = "#8f3224";
        fb.textContent = "Cannot approve while cash-raise proceeds are short.";
        return;
      }
      item.status = btn.dataset.action === "approve" ? "approved" : "rejected";
      logEvent(
        item.status === "approved" ? "ADVISOR_APPROVED" : "ADVISOR_SKIPPED",
        `${item.type}: ${item.title}`
      );
      renderAll();
    });
  });
}

function renderNotesSection(hh, copilot) {
  document.getElementById("crmSyncTag").textContent = plural(hh.crmNotes.length, "note");
  document.getElementById("crmNotesList").innerHTML = hh.crmNotes
    .map(n => `
      <div class="note-card">
        <div class="note-meta">${esc(n.date)}<br>${esc(n.author)}</div>
        <div>
          <div class="note-title">${esc(n.title)}</div>
          <div class="note-body">${esc(n.body)}</div>
        </div>
      </div>
    `)
    .join("");

  const traceEl = document.getElementById("mcpTraceList");
  traceEl.innerHTML = copilot.trace
    .map((step, i) => {
      const cls = step.status === "FLAGGED" ? "is-flagged" : step.status === "STAGED" ? "is-staged" : "";
      return `
        <div class="trace-item ${i === 0 ? "open" : ""}">
          <button type="button" class="trace-toggle">
            <div>
              <div class="trace-name">${i + 1}. ${esc(step.tool)}()</div>
              <div class="trace-desc">${esc(step.summary)}</div>
            </div>
            <span class="trace-status ${cls}">${esc(step.status)}</span>
          </button>
          <pre class="trace-pre">${esc(JSON.stringify(step.payload, null, 2))}</pre>
        </div>
      `;
    })
    .join("");

  traceEl.querySelectorAll(".trace-toggle").forEach(btn => {
    btn.addEventListener("click", () => btn.parentElement.classList.toggle("open"));
  });
}

function renderAuditLog() {
  document.getElementById("auditCount").textContent = plural(state.auditLog.length, "event");
  document.getElementById("auditLogView").textContent = JSON.stringify(state.auditLog, null, 2);
}

function renderPrintSheet(hh, analysis, waterfall, copilot) {
  document.getElementById("printBriefSheet").innerHTML = `
    <div class="print-head">
      <h1>${esc(hh.name)} · Review Brief</h1>
      <div class="txt-muted">${esc(hh.meetingTime)} · ${esc(hh.advisor)} · AUM ${fmtUsd(analysis.totalAum)} · ER ${fmtBps(analysis.weightedBps)}</div>
    </div>
    <div class="print-sec">
      <h3>Agenda</h3>
      <ul style="padding-left:18px;">${copilot.talkingPoints.map(p => `<li style="margin-bottom:4px;">${p}</li>`).join("")}</ul>
    </div>
    <div class="print-sec">
      <h3>Cash-raise plan (${fmtUsd(waterfall.targetCash)} · Variance ${fmtUsd(waterfall.variance)})</h3>
      <table>
        <thead><tr><th>Priority</th><th>Account</th><th>Ticker</th><th class="num">Amount</th><th>Tax impact</th></tr></thead>
        <tbody>${waterfall.steps.map(s => `<tr><td>${esc(s.priority)}</td><td>${esc(s.account)}</td><td>${esc(s.ticker)}</td><td class="num">${fmtUsd(s.amount)}</td><td>${esc(s.taxImpact)}</td></tr>`).join("")}</tbody>
      </table>
    </div>
    <p class="txt-muted">Synthetic demo data only. Advisor review required before any CRM updates or trades.</p>
  `;
}

function buildApprovedPayload() {
  const hh = currentHousehold();
  const analysis = analyzePortfolio(hh, currentTargetModel(hh));
  const wf = buildRaiseCashWaterfall(hh, analysis, state.cashNeed, {
    blockWashSale: state.blockWashSale,
    prioritizeRmd: state.prioritizeRmd
  });
  const queue = state.queuesByHousehold[hh.id] || [];
  return {
    schema: "advisorprep.review.v1",
    exported_at: new Date().toISOString(),
    environment: "SYNTHETIC_DEMO_BROWSER_LOCAL",
    household: hh.name,
    proceeds_reconciled_zero_variance: wf.passed && wf.variance === 0,
    waterfall_variance_usd: wf.variance,
    wash_sale_guard_enabled: state.blockWashSale,
    approved_actions: queue
      .filter(q => q.status === "approved" && !q.blocked)
      .map(a => ({ type: a.type, target: a.target, title: a.title, content: a.body })),
    operator_audit_trail: state.auditLog
  };
}

function initReveals() {
  if (!("IntersectionObserver" in window)) return;
  document.documentElement.classList.add("js-reveal");
  const io = new IntersectionObserver(
    entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("in-view");
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.08 }
  );
  document.querySelectorAll(".reveal").forEach(el => io.observe(el));
}

function bindEvents() {
  document.getElementById("householdSelect").addEventListener("change", e => {
    state.selectedId = e.target.value;
    state.accountFilter = "ALL";
    state.modelKey = "household";
    const hh = currentHousehold();
    state.cashNeed = hh.defaultCashNeed;
    document.getElementById("exportFeedback").textContent = "";
    logEvent("HOUSEHOLD_LOADED", `${hh.name} (${plural(hh.holdings.length, "lot")})`);
    renderAll();
  });

  document.getElementById("btnRerunTrace").addEventListener("click", () => {
    logEvent("TRACE_RERUN", currentHousehold().name);
    renderAll();
  });

  document.querySelectorAll("#modelPresets .preset-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      state.modelKey = btn.dataset.model;
      logEvent("MODEL_BENCHMARK_SET", btn.textContent.trim());
      renderAll();
    });
  });

  document.getElementById("accountFilter").addEventListener("change", e => {
    state.accountFilter = e.target.value;
    renderAll();
  });

  const syncCash = val => {
    state.cashNeed = Math.max(0, Number(val) || 0);
    renderAll();
  };
  document.getElementById("cashNeedInput").addEventListener("input", e => syncCash(e.target.value));
  document.getElementById("cashNeedSlider").addEventListener("input", e => syncCash(e.target.value));

  document.getElementById("chkBlockWashSale").addEventListener("change", e => {
    state.blockWashSale = e.target.checked;
    logEvent("GUARDRAIL_TOGGLE", `Wash-sale block: ${state.blockWashSale ? "ON" : "OFF"}`);
    renderAll();
  });

  document.getElementById("chkPrioritizeRmd").addEventListener("change", e => {
    state.prioritizeRmd = e.target.checked;
    logEvent("GUARDRAIL_TOGGLE", `Prioritize RMD: ${state.prioritizeRmd ? "ON" : "OFF"}`);
    renderAll();
  });

  document.getElementById("btnStageTradeTicket").addEventListener("click", () => {
    const hh = currentHousehold();
    const analysis = analyzePortfolio(hh, currentTargetModel(hh));
    const wf = buildRaiseCashWaterfall(hh, analysis, state.cashNeed, {
      blockWashSale: state.blockWashSale,
      prioritizeRmd: state.prioritizeRmd
    });
    const queue = ensureQueue(hh, analysis, wf);
    const tradeItem = queue.find(q => q.id === `q-trade-${hh.id}`);
    if (tradeItem) {
      tradeItem.title = `Raise-cash ticket: ${fmtUsd(wf.targetCash)} (${wf.passed ? "$0.00 diff" : `${fmtUsd(wf.variance)} short`})`;
      tradeItem.body = wf.steps
        .map((s, i) => `${i + 1}. ${s.account}: Raise ${fmtUsd(s.amount)} from ${s.ticker} (${s.taxImpact}; ${s.washStatus})`)
        .join("\n") + `\n\nCheck: Target ${fmtUsd(wf.targetCash)} vs. Staged ${fmtUsd(wf.raisedTotal)} (diff ${fmtUsd(wf.variance)})`;
      tradeItem.status = "pending";
      tradeItem.blocked = !wf.passed;
      tradeItem.waterfallVariance = wf.variance;
      tradeItem.guardrail = wf.passed ? "Balanced · manual OMS entry" : "Blocked: proceeds shortfall";
    }
    logEvent("TRADE_TICKET_STAGED", `${fmtUsd(wf.targetCash)} (diff ${fmtUsd(wf.variance)})`);
    renderAll();
    document.getElementById("section-review").scrollIntoView({ behavior: "smooth" });
  });

  document.getElementById("btnDownloadAuditJson").addEventListener("click", () => {
    const payload = buildApprovedPayload();
    const fb = document.getElementById("exportFeedback");
    if (payload.approved_actions.length === 0) {
      fb.style.color = "#8f3224";
      fb.textContent = "Approve at least one item before exporting.";
      return;
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `advisorprep-${currentHousehold().id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    fb.style.color = "#35592c";
    fb.textContent = `Exported ${plural(payload.approved_actions.length, "approved item")}.`;
    logEvent("AUDIT_JSON_EXPORTED", plural(payload.approved_actions.length, "approved item"));
  });

  document.getElementById("btnCopyWebhookJson").addEventListener("click", async () => {
    const payload = buildApprovedPayload();
    const fb = document.getElementById("exportFeedback");
    if (payload.approved_actions.length === 0) {
      fb.style.color = "#8f3224";
      fb.textContent = "Approve at least one item before copying.";
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      fb.style.color = "#35592c";
      fb.textContent = `Copied ${plural(payload.approved_actions.length, "approved item")}.`;
    } catch {
      fb.style.color = "#2a1d17";
      fb.textContent = "Clipboard unavailable. Use Export approved JSON.";
    }
  });

  document.getElementById("btnPrintBrief").addEventListener("click", () => {
    logEvent("CLIENT_BRIEF_PRINTED", currentHousehold().name);
    window.print();
  });

  // CSV Modal
  const modal = document.getElementById("csvModal");
  const openModal = () => {
    modal.classList.remove("hidden");
    const box = document.getElementById("csvValidationBox");
    box.classList.add("hidden");
    box.classList.remove("is-err");
  };
  const closeModal = () => modal.classList.add("hidden");

  document.getElementById("btnOpenCsvModal").addEventListener("click", openModal);
  document.getElementById("btnCloseCsvModal").addEventListener("click", closeModal);
  document.getElementById("btnCancelCsv").addEventListener("click", closeModal);
  modal.addEventListener("click", e => {
    if (e.target === modal) closeModal();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) closeModal();
  });

  document.getElementById("btnLoadSampleCsv").addEventListener("click", () => {
    document.getElementById("csvTextarea").value = SAMPLE_CUSTODIAN_CSV;
  });

  document.getElementById("csvFileInput").addEventListener("change", e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      document.getElementById("csvTextarea").value = String(ev.target?.result || "");
    };
    reader.readAsText(file);
  });

  document.getElementById("btnApplyCsv").addEventListener("click", () => {
    const raw = document.getElementById("csvTextarea").value.trim();
    const res = parseCustodianCsv(raw);
    const valBox = document.getElementById("csvValidationBox");
    if (!res.ok) {
      valBox.textContent = res.error;
      valBox.classList.remove("hidden");
      valBox.classList.add("is-err");
      return;
    }

    const customId = "imported-csv-household";
    const existingIdx = state.households.findIndex(h => h.id === customId);
    const imported = {
      id: customId,
      name: "Imported CSV Household",
      meetingTime: "Local CSV parse",
      advisor: "Advisor review",
      primaryAge: 68,
      taxBracket: "35% Fed / 9.3% CA",
      custodians: [...new Set(res.holdings.map(h => h.custodian))],
      ipsModel: MODEL_PRESETS.balanced,
      rmd: { requiredAnnual: 0, takenYtd: 0, deadline: "N/A" },
      defaultCashNeed: 150000,
      cashNeedReason: "Imported CSV stress test",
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
      crmNotes: [
        {
          date: new Date().toISOString().slice(0, 10),
          author: "CSV parser",
          title: `Parsed ${plural(res.holdings.length, "row")} locally`,
          body: res.warnings.length
            ? `Warnings: ${res.warnings.join(" | ")}`
            : "Columns validated cleanly with zero ambiguous rows."
        }
      ],
      holdings: res.holdings
    };

    if (existingIdx >= 0) state.households[existingIdx] = imported;
    else state.households.unshift(imported);

    delete state.queuesByHousehold[customId];
    state.selectedId = customId;
    state.accountFilter = "ALL";
    state.cashNeed = imported.defaultCashNeed;
    populateHouseholdSelect();
    logEvent("CSV_IMPORTED_LOCAL", `${plural(res.holdings.length, "row")} (${res.warnings.length} warnings)`);
    closeModal();
    renderAll();
    document.getElementById("section-holdings").scrollIntoView({ behavior: "smooth" });
  });
}

populateHouseholdSelect();
bindEvents();
logEvent("SESSION_INIT", "Loaded synthetic households (browser-local only)");
renderAll();
initReveals();
