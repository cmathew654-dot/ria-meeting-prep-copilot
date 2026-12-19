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
  activeTab: "brief",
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

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".tab").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  document.querySelectorAll(".panel").forEach(panel => {
    panel.classList.toggle("active", panel.id === `tab-${tabName}`);
  });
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

  renderBriefTab(hh, analysis, waterfall, copilot, queue);
  renderCashTab(hh, analysis, waterfall);
  renderHoldingsTab(hh, model, analysis);
  renderPrintSheet(hh, analysis, waterfall, copilot);
  renderAuditLog();
}

function renderBriefTab(hh, analysis, waterfall, copilot, queue) {
  document.getElementById("briefTitle").textContent = hh.name;
  document.getElementById("briefMeta").textContent =
    `${hh.meetingTime} · ${hh.advisor} · ${hh.custodians.join(" + ")} · ${hh.taxBracket}`;

  const diffClass = waterfall.passed ? "is-sage" : "is-amber";
  document.getElementById("briefFigures").innerHTML = `
    <div class="fig">
      <div class="fig-label">Portfolio</div>
      <div class="fig-val">${fmtUsd(analysis.totalAum)}</div>
      <div class="fig-sub">${plural(hh.holdings.length, "tax lot")}</div>
    </div>
    <div class="fig">
      <div class="fig-label">Remaining 2026 RMD</div>
      <div class="fig-val">${analysis.rmdRemaining > 0 ? fmtUsd(analysis.rmdRemaining) : "None"}</div>
      <div class="fig-sub">${analysis.rmdRemaining > 0 ? `Due ${esc(hh.rmd.deadline)}` : "Not subject"}</div>
    </div>
    <div class="fig">
      <div class="fig-label">Cash raise plan</div>
      <div class="fig-val ${diffClass}">${fmtUsd(waterfall.targetCash)}</div>
      <div class="fig-sub">${waterfall.passed ? "Balanced ($0.00 diff)" : `${fmtUsd(waterfall.variance)} short`}</div>
    </div>
    <div class="fig">
      <div class="fig-label">Avoidable fee drag</div>
      <div class="fig-val">${fmtUsd(analysis.totalFeeSavings)}/yr</div>
      <div class="fig-sub">${fmtBps(analysis.weightedBps)} weighted ER</div>
    </div>
  `;

  // Concise, plain-English numbered meeting agenda (no fake alert boxes)
  const agenda = [];
  if (analysis.rmdRemaining > 0) {
    agenda.push({
      title: `Take ${fmtUsd(analysis.rmdRemaining)} remaining 2026 RMD before ${hh.rmd.deadline}`,
      desc: "Pull from higher-fee IRA mutual funds first, or discuss a QCD if charitable giving is planned.",
      linkLabel: "Open raise cash →",
      tab: "cash"
    });
  }
  agenda.push({
    title: waterfall.passed
      ? `Confirm ${fmtUsd(waterfall.targetCash)} cash-raise plan (${plural(waterfall.steps.length, "ticket")})`
      : `Resolve ${fmtUsd(waterfall.variance)} shortfall on ${fmtUsd(waterfall.targetCash)} cash target`,
    desc: waterfall.blockedLots.length
      ? `${plural(waterfall.blockedLots.length, "lot")} held back by 30-day wash-sale window; proceeds staged at ${fmtUsd(waterfall.variance)} variance.`
      : `Proceeds reconcile to ${fmtUsd(waterfall.variance)} variance. Est. federal LTCG drag: ${fmtUsd(waterfall.estimatedTaxDrag)}.`,
    linkLabel: "Review tickets →",
    tab: "cash"
  });
  if (analysis.feeSwaps.length > 0) {
    const iraSwaps = analysis.feeSwaps.filter(f => f.isTaxFreeSwap).length;
    agenda.push({
      title: `Save ${fmtUsd(analysis.totalFeeSavings)}/yr in legacy mutual-fund fees`,
      desc: `${iraSwaps} of ${analysis.feeSwaps.length} high-fee positions sit in tax-sheltered accounts with low-cost ETF replacements.`,
      linkLabel: "Compare swaps →",
      tab: "holdings"
    });
  }
  const top = analysis.overlapRows[0];
  if (top) {
    agenda.push({
      title: `Review ${top.ticker} look-through concentration at ${fmtPct(top.pctOfAum)} (${fmtUsd(top.totalUsd)})`,
      desc: `Aggregated across ${top.sources.map(s => s.source).join(", ")}.`,
      linkLabel: "See overlap →",
      tab: "holdings"
    });
  }

  document.getElementById("agendaList").innerHTML = agenda
    .map((item, idx) => `
      <li class="agenda-row">
        <span class="agenda-num">0${idx + 1}</span>
        <div>
          <div class="agenda-title">${esc(item.title)}</div>
          <div class="agenda-desc">${esc(item.desc)}</div>
        </div>
        <button type="button" class="agenda-link no-print" data-jump-tab="${item.tab}">${esc(item.linkLabel)}</button>
      </li>
    `)
    .join("");

  document.querySelectorAll("[data-jump-tab]").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.jumpTab));
  });

  // Review queue right inside the brief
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
        <div class="review-item" data-qid="${esc(item.id)}">
          <div class="review-top">
            <div class="review-title">${esc(item.title)}<span class="review-kind">${esc(item.type)}</span></div>
            <span class="review-state ${stateCls}">${stateLabel}</span>
          </div>
          <textarea class="review-textarea" rows="4" data-edit-id="${esc(item.id)}">${esc(item.body)}</textarea>
          <div class="review-actions no-print">
            <button type="button" class="btn-approve" data-action="approve" data-id="${esc(item.id)}" ${item.blocked ? "disabled title='Resolve proceeds shortfall first'" : ""}>Approve</button>
            <button type="button" class="text-btn" data-action="reject" data-id="${esc(item.id)}">Skip</button>
            <span class="quiet-note">${esc(item.guardrail)}</span>
          </div>
        </div>
      `;
    })
    .join("");

  qEl.querySelectorAll(".review-textarea").forEach(ta => {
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
        fb.style.color = "#9b2c2c";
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

  // Recent notes
  document.getElementById("crmSyncTag").textContent = `${plural(hh.crmNotes.length, "note")}`;
  document.getElementById("crmNotesList").innerHTML = hh.crmNotes
    .map(n => `
      <div class="note-row">
        <div class="note-meta">${esc(n.date)}<br>${esc(n.author)}</div>
        <div>
          <div class="note-title">${esc(n.title)}</div>
          <div class="note-body">${esc(n.body)}</div>
        </div>
      </div>
    `)
    .join("");

  // Collapsed simulated pipeline trace
  const traceEl = document.getElementById("mcpTraceList");
  traceEl.innerHTML = copilot.trace
    .map((step, i) => {
      const cls = step.status === "FLAGGED" ? "is-flagged" : step.status === "STAGED" ? "is-staged" : "";
      return `
        <div class="trace-row ${i === 0 ? "open" : ""}">
          <button type="button" class="trace-btn">
            <div>
              <div class="trace-name">${i + 1}. ${esc(step.tool)}()</div>
              <div class="trace-desc">${esc(step.summary)}</div>
            </div>
            <span class="trace-tag ${cls}">${esc(step.status)}</span>
          </button>
          <pre class="trace-pre">${esc(JSON.stringify(step.payload, null, 2))}</pre>
        </div>
      `;
    })
    .join("");

  traceEl.querySelectorAll(".trace-btn").forEach(btn => {
    btn.addEventListener("click", () => btn.parentElement.classList.toggle("open"));
  });
}

function renderCashTab(hh, analysis, waterfall) {
  document.getElementById("cashMeta").textContent =
    `${hh.name} · ${hh.cashNeedReason || "Liquidity waterfall"} · Wash-sale aware`;

  const recon = document.getElementById("reconBadge");
  recon.className = `recon-line ${waterfall.passed ? "" : "is-short"}`;
  recon.textContent = waterfall.passed
    ? `Variance $0.00 · Balanced`
    : `Shortfall ${fmtUsd(waterfall.variance)}`;

  const inp = document.getElementById("cashNeedInput");
  const sld = document.getElementById("cashNeedSlider");
  inp.value = state.cashNeed;
  sld.max = Math.max(500000, Math.round(analysis.totalAum * 0.25));
  sld.value = Math.min(Number(sld.max), state.cashNeed);
  document.getElementById("chkBlockWashSale").checked = state.blockWashSale;
  document.getElementById("chkPrioritizeRmd").checked = state.prioritizeRmd;

  const warnings = [];
  if (!state.blockWashSale) {
    warnings.push("30-day wash-sale block is turned off. Verify loss lots manually before placing trades.");
  }
  if (waterfall.blockedLots.length) {
    warnings.push(
      `Skipped ${plural(waterfall.blockedLots.length, "lot")} under wash-sale rule: ` +
      waterfall.blockedLots.map(b => `${b.ticker} (${b.account})`).join(", ")
    );
  }

  document.getElementById("waterfallOutput").innerHTML = `
    <div class="figures" style="margin-bottom:14px;">
      <div class="fig"><div class="fig-label">Target</div><div class="fig-val">${fmtUsd(waterfall.targetCash)}</div></div>
      <div class="fig"><div class="fig-label">Staged proceeds</div><div class="fig-val">${fmtUsd(waterfall.raisedTotal)}</div></div>
      <div class="fig"><div class="fig-label">Variance</div><div class="fig-val ${waterfall.passed ? "is-sage" : "is-amber"}">${fmtUsd(waterfall.variance)}</div></div>
      <div class="fig"><div class="fig-label">Est. Fed LTCG drag</div><div class="fig-val">${fmtUsd(waterfall.estimatedTaxDrag)}</div></div>
    </div>
    ${warnings.map(w => `<p class="wf-note">${esc(w)}</p>`).join("")}
    ${waterfall.steps.length === 0
      ? `<p class="muted">Enter a cash amount above $0 to see sell steps.</p>`
      : `<div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Step</th>
                <th>Account</th>
                <th>Ticker</th>
                <th>Bucket</th>
                <th class="num">Amount</th>
                <th>Tax impact</th>
                <th>Wash check</th>
              </tr>
            </thead>
            <tbody>
              ${waterfall.steps
                .map(s => `
                  <tr>
                    <td>${esc(s.priority)}</td>
                    <td>${esc(s.account)}</td>
                    <td><strong>${esc(s.ticker)}</strong></td>
                    <td>${esc(s.bucket)}</td>
                    <td class="num"><strong>${fmtUsd(s.amount)}</strong></td>
                    <td>${esc(s.taxImpact)}</td>
                    <td class="${s.washStatus.startsWith("WARNING") ? "flag-txt" : "ok-txt"}">${esc(s.washStatus)}</td>
                  </tr>
                `)
                .join("")}
            </tbody>
          </table>
        </div>`
    }
  `;

  const bucketDefs = [
    { key: "Taxable", cls: "", note: "Brokerage & trust · LTCG and loss harvesting" },
    { key: "Tax-Deferred", cls: "is-deferred", note: "IRA / 401(k) · ordinary income & RMD" },
    { key: "Tax-Free", cls: "is-roth", note: "Roth · tax-free growth & legacy" }
  ];
  document.getElementById("mmBucketGrid").innerHTML = bucketDefs
    .map(b => {
      const val = analysis.buckets[b.key] || 0;
      const pct = analysis.totalAum > 0 ? (val / analysis.totalAum) * 100 : 0;
      return `
        <div class="bucket-col ${b.cls}">
          <div class="bucket-name">${esc(b.key)}</div>
          <div class="bucket-amt">${fmtUsd(val)}</div>
          <div class="bucket-sub">${fmtPct(pct)} of AUM · ${esc(b.note)}</div>
        </div>
      `;
    })
    .join("");

  document.getElementById("mmIncomeGrid").innerHTML = hh.income
    .map(inc => `
      <div>
        <div class="simple-stat-label">${esc(inc.label)}</div>
        <div class="simple-stat-val">${fmtUsd(inc.annual)}/yr</div>
      </div>
    `)
    .join("");

  document.getElementById("mmGuardrails").innerHTML = `
    <div>
      <div class="simple-stat-label">2026 RMD</div>
      <div class="simple-stat-val">${analysis.rmdRemaining > 0 ? `${fmtUsd(analysis.rmdRemaining)} left` : "None required"}</div>
      <div class="simple-stat-sub">Age ${esc(hh.primaryAge)} · Deadline ${esc(hh.rmd.deadline)}</div>
    </div>
    <div>
      <div class="simple-stat-label">Beneficiaries &amp; titling</div>
      <div class="simple-stat-val">${esc(hh.estateCompliance.beneficiariesVerified)}</div>
      <div class="simple-stat-sub">${esc(hh.estateCompliance.attorneyContact)}</div>
    </div>
    <div>
      <div class="simple-stat-label">Form ADV &amp; CPA</div>
      <div class="simple-stat-val">${esc(hh.estateCompliance.advDelivered)}</div>
      <div class="simple-stat-sub">${esc(hh.estateCompliance.cpaContact)}</div>
    </div>
  `;
}

function renderHoldingsTab(hh, model, analysis) {
  document.querySelectorAll("#modelPresets .seg-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.model === state.modelKey);
  });
  document.getElementById("holdingsMeta").textContent =
    `${hh.name} · Compared against ${model.label}`;

  const maxDrift = Math.max(...analysis.driftRows.map(d => Math.abs(d.diffPct)));
  document.getElementById("xrayKpis").innerHTML = `
    <div class="fig">
      <div class="fig-label">Household AUM</div>
      <div class="fig-val">${fmtUsd(analysis.totalAum)}</div>
      <div class="fig-sub">${esc(hh.custodians.join(" + "))}</div>
    </div>
    <div class="fig">
      <div class="fig-label">Unrealized G/L</div>
      <div class="fig-val">${fmtUsd(analysis.totalUnrealized, true)}</div>
      <div class="fig-sub">Basis ${fmtUsd(analysis.totalBasis)}</div>
    </div>
    <div class="fig">
      <div class="fig-label">Weighted fee drag</div>
      <div class="fig-val">${fmtBps(analysis.weightedBps)}</div>
      <div class="fig-sub">${fmtUsd(analysis.annualFundFees)}/yr total</div>
    </div>
    <div class="fig">
      <div class="fig-label">Max model drift</div>
      <div class="fig-val">${fmtPct(maxDrift)}</div>
      <div class="fig-sub">vs. ${esc(model.label)}</div>
    </div>
  `;

  document.getElementById("driftStatusTag").textContent = model.label;
  document.getElementById("driftBars").innerHTML = analysis.driftRows
    .map(r => {
      const over = r.diffPct > 2.5;
      const action = r.diffUsd > 0 ? `Trim ${fmtUsd(r.diffUsd)}` : `Add ${fmtUsd(Math.abs(r.diffUsd))}`;
      return `
        <div class="bar-row">
          <div class="bar-top">
            <span><strong>${esc(r.cls)}</strong> · ${fmtUsd(r.actualUsd)}</span>
            <span class="muted">${fmtPct(r.actualPct)} vs ${fmtPct(r.targetPct)} · ${esc(action)}</span>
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
      <div class="bar-row">
        <div class="bar-top">
          <span><strong>${esc(o.ticker)}</strong></span>
          <span><strong>${fmtUsd(o.totalUsd)}</strong> <span class="muted">(${fmtPct(o.pctOfAum)})</span></span>
        </div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${Math.min(100, o.pctOfAum * 6)}%"></div>
        </div>
        <div class="bar-sub">${esc(o.sources.map(s => `${s.source} ${fmtUsd(s.usd)}`).join(" · "))}</div>
      </div>
    `)
    .join("");

  document.getElementById("feeSavingsTag").textContent = `Save ${fmtUsd(analysis.totalFeeSavings)}/yr`;
  document.getElementById("feeAuditTableWrap").innerHTML = analysis.feeSwaps.length === 0
    ? `<p class="muted">No high-fee mutual funds detected.</p>`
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
          ${analysis.feeSwaps
            .map(f => `
              <tr>
                <td>${esc(f.account)}</td>
                <td><strong>${esc(f.ticker)}</strong> · <span class="muted">${esc(f.name)}</span></td>
                <td class="num">${fmtUsd(f.marketValue)}</td>
                <td class="num">${fmtBps(f.currentBps)}</td>
                <td><strong>${esc(f.altTicker)}</strong> (${fmtBps(f.altBps)})</td>
                <td class="num pos">${fmtUsd(f.annualSavings)}/yr</td>
                <td class="${f.isTaxFreeSwap ? "ok-txt" : "muted"}">${esc(f.taxNote)}</td>
              </tr>
            `)
            .join("")}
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
        ${filtered
          .map(h => {
            const gl = h.marketValue - h.costBasis;
            const glCls = gl > 0 ? "pos" : gl < 0 ? "neg" : "";
            const status =
              h.bucket === "Taxable" && h.recentBuyDays <= 30
                ? `<span class="flag-txt">Wash lock (${h.recentBuyDays}d)</span>`
                : h.bucket !== "Taxable"
                  ? `<span class="muted">Tax-sheltered</span>`
                  : gl < 0
                    ? `<span class="ok-txt">Loss (${esc(h.holdingPeriod)})</span>`
                    : `<span class="muted">Clear (${esc(h.holdingPeriod)})</span>`;
            return `
              <tr>
                <td>${esc(h.account)}</td>
                <td>${esc(h.bucket)}</td>
                <td><strong>${esc(h.ticker)}</strong><br><span class="muted small">${esc(h.name)}</span></td>
                <td>${esc(h.assetClass)}</td>
                <td class="num">${fmtUsd(h.marketValue)}</td>
                <td class="num">${fmtUsd(h.costBasis)}</td>
                <td class="num ${glCls}">${fmtUsd(gl, true)}</td>
                <td class="num">${fmtBps(h.expenseRatioBps)}</td>
                <td>${status}</td>
              </tr>
            `;
          })
          .join("")}
      </tbody>
    </table>
  `;
}

function renderAuditLog() {
  document.getElementById("auditCount").textContent = plural(state.auditLog.length, "event");
  document.getElementById("auditLogView").textContent = JSON.stringify(state.auditLog, null, 2);
}

function renderPrintSheet(hh, analysis, waterfall, copilot) {
  document.getElementById("printBriefSheet").innerHTML = `
    <div class="print-head">
      <h1>${esc(hh.name)} — Review Brief</h1>
      <div style="color:#66707a;">${esc(hh.meetingTime)} · ${esc(hh.advisor)} · AUM ${fmtUsd(analysis.totalAum)} · ER ${fmtBps(analysis.weightedBps)}</div>
    </div>
    <div class="print-sec">
      <h3>Agenda</h3>
      <ul style="padding-left:18px;">${copilot.talkingPoints.map(p => `<li style="margin-bottom:4px;">${p}</li>`).join("")}</ul>
    </div>
    <div class="print-sec">
      <h3>Cash-raise plan (${fmtUsd(waterfall.targetCash)} · Variance ${fmtUsd(waterfall.variance)})</h3>
      <table>
        <thead><tr><th>Step</th><th>Account</th><th>Ticker</th><th class="num">Amount</th><th>Tax impact</th></tr></thead>
        <tbody>${waterfall.steps.map(s => `<tr><td>${esc(s.priority)}</td><td>${esc(s.account)}</td><td>${esc(s.ticker)}</td><td class="num">${fmtUsd(s.amount)}</td><td>${esc(s.taxImpact)}</td></tr>`).join("")}</tbody>
      </table>
    </div>
    <p style="color:#66707a;font-size:11px;">Synthetic demo data only. Advisor review required before any CRM updates or trades.</p>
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

function bindEvents() {
  document.querySelectorAll(".tab").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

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

  document.querySelectorAll("#modelPresets .seg-btn").forEach(btn => {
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
        .map((s, i) => `${i + 1}. ${s.account} — Raise ${fmtUsd(s.amount)} from ${s.ticker} (${s.taxImpact}; ${s.washStatus})`)
        .join("\n") + `\n\nCheck: Target ${fmtUsd(wf.targetCash)} vs. Staged ${fmtUsd(wf.raisedTotal)} (diff ${fmtUsd(wf.variance)})`;
      tradeItem.status = "pending";
      tradeItem.blocked = !wf.passed;
      tradeItem.waterfallVariance = wf.variance;
      tradeItem.guardrail = wf.passed ? "Balanced · manual OMS entry" : "Blocked: proceeds shortfall";
    }
    logEvent("TRADE_TICKET_STAGED", `${fmtUsd(wf.targetCash)} (diff ${fmtUsd(wf.variance)})`);
    renderAll();
    switchTab("brief");
  });

  document.getElementById("btnDownloadAuditJson").addEventListener("click", () => {
    const payload = buildApprovedPayload();
    const fb = document.getElementById("exportFeedback");
    if (payload.approved_actions.length === 0) {
      fb.style.color = "#8f5a0a";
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
    fb.style.color = "#1b5e43";
    fb.textContent = `Exported ${plural(payload.approved_actions.length, "approved item")}.`;
    logEvent("AUDIT_JSON_EXPORTED", plural(payload.approved_actions.length, "approved item"));
  });

  document.getElementById("btnCopyWebhookJson").addEventListener("click", async () => {
    const payload = buildApprovedPayload();
    const fb = document.getElementById("exportFeedback");
    if (payload.approved_actions.length === 0) {
      fb.style.color = "#8f5a0a";
      fb.textContent = "Approve at least one item before copying.";
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      fb.style.color = "#1b5e43";
      fb.textContent = `Copied ${plural(payload.approved_actions.length, "approved item")}.`;
    } catch {
      fb.style.color = "#162a3a";
      fb.textContent = "Clipboard unavailable — use Export JSON.";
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
    switchTab("holdings");
  });
}

populateHouseholdSelect();
bindEvents();
logEvent("SESSION_INIT", "Loaded synthetic households (browser-local only)");
renderAll();
