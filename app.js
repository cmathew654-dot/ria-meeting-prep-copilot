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
  activeTab: "copilot",
  modelKey: "household",
  accountFilter: "ALL",
  cashNeed: HOUSEHOLDS[0].defaultCashNeed,
  blockWashSale: true,
  prioritizeRmd: true,
  promptText: "Prep full 2:00 PM client review brief — surface RMD/compliance risks, fee drag, and stage Wealthbox follow-ups.",
  queuesByHousehold: {},
  auditLog: []
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function currentHousehold() {
  return state.households.find(h => h.id === state.selectedId) || state.households[0];
}

function currentTargetModel(hh) {
  if (state.modelKey === "household") return hh.ipsModel;
  return MODEL_PRESETS[state.modelKey] || hh.ipsModel;
}

function logEvent(action, detail) {
  const ts = new Date().toLocaleTimeString("en-US", { hour12: true, hour: "2-digit", minute: "2-digit", second: "2-digit" });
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
    opt.textContent = `${h.name} (${fmtUsd(aum)})`;
    if (h.id === state.selectedId) opt.selected = true;
    sel.appendChild(opt);
  }
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach(panel => {
    panel.classList.toggle("active", panel.id === `tab-${tabName}`);
  });
}

function renderAll(animateTrace = false) {
  const hh = currentHousehold();
  const model = currentTargetModel(hh);
  const analysis = analyzePortfolio(hh, model);
  const waterfall = buildRaiseCashWaterfall(hh, analysis, state.cashNeed, {
    blockWashSale: state.blockWashSale,
    prioritizeRmd: state.prioritizeRmd
  });
  const copilot = runMcpCopilot(hh, analysis, waterfall, state.promptText);
  const queue = ensureQueue(hh, analysis, waterfall);

  renderHeaderKpis(hh, analysis, queue);
  renderCopilotTab(hh, analysis, copilot, animateTrace);
  renderXrayTab(hh, model, analysis);
  renderMoneyMapTab(hh, analysis, waterfall);
  renderQueueTab(hh, queue);
  renderPrintSheet(hh, analysis, waterfall, copilot);
}

function renderHeaderKpis(hh, analysis, queue) {
  const el = document.getElementById("headerKpis");
  el.innerHTML = `
    <div class="hkpi">
      <span class="hkpi-label">Total AUM</span>
      <span class="hkpi-val">${fmtUsd(analysis.totalAum)}</span>
    </div>
    <div class="hkpi">
      <span class="hkpi-label">Weighted ER</span>
      <span class="hkpi-val">${fmtBps(analysis.weightedBps)}</span>
    </div>
    <div class="hkpi">
      <span class="hkpi-label">Tax Bracket</span>
      <span class="hkpi-val">${hh.taxBracket}</span>
    </div>
  `;

  document.getElementById("badgeAlerts").textContent = analysis.alerts.length;
  const pendingCount = queue.filter(q => q.status === "pending").length;
  document.getElementById("badgeQueue").textContent = pendingCount;
}

function renderCopilotTab(hh, analysis, copilot, animateTrace) {
  document.getElementById("briefTitle").textContent = `${hh.name} — ${hh.meetingTime}`;
  document.getElementById("briefMeta").innerHTML = `<span class="tag-neutral">Advisor: ${hh.advisor}</span>`;

  document.getElementById("briefBody").innerHTML = `
    <div class="brief-callout">${copilot.focusLead}</div>
    <div class="brief-metrics-row">
      <div class="mini-stat">
        <div class="mini-stat-label">Remaining 2026 RMD</div>
        <div class="mini-stat-val">${analysis.rmdRemaining > 0 ? fmtUsd(analysis.rmdRemaining) : "$0 (N/A)"}</div>
      </div>
      <div class="mini-stat">
        <div class="mini-stat-label">Fee Savings Identified</div>
        <div class="mini-stat-val">${fmtUsd(analysis.totalFeeSavings)}/yr</div>
      </div>
      <div class="mini-stat">
        <div class="mini-stat-label">Wash-Sale Locked Lots</div>
        <div class="mini-stat-val">${analysis.washSaleLots.length} ${analysis.washSaleLots.length === 1 ? "lot" : "lots"}</div>
      </div>
    </div>
    <div>
      <div class="brief-section-title">Priority Advisor Talking Points</div>
      <ul class="brief-points">
        ${copilot.talkingPoints.map(p => `<li>${p}</li>`).join("")}
      </ul>
    </div>
  `;

  document.getElementById("crmSyncTag").textContent = `${hh.crmNotes.length} notes · ${hh.custodians.join(" + ")}`;
  document.getElementById("crmNotesList").innerHTML = hh.crmNotes
    .map(n => `
      <div class="crm-note">
        <div class="crm-note-head">
          <span class="crm-note-title">${n.title}</span>
          <span class="crm-note-date">${n.date} · ${n.author}</span>
        </div>
        <div class="crm-note-body">${n.body}</div>
      </div>
    `)
    .join("");

  const traceEl = document.getElementById("mcpTraceList");
  document.getElementById("traceTiming").textContent = "5 steps · read-only";
  traceEl.innerHTML = copilot.trace
    .map((step, i) => {
      const badgeClass =
        step.status === "FLAGGED" ? "tag-crimson" : step.status === "STAGED" ? "tag-amber" : "tag-emerald";
      return `
        <div class="trace-step ${i === 0 ? "open" : ""}" data-trace-idx="${i}">
          <button type="button" class="trace-step-head">
            <div style="min-width:0;">
              <div class="trace-tool-name">${i + 1}. ${escapeHtml(step.tool)}()</div>
              <div class="trace-summary">${escapeHtml(step.summary)}</div>
            </div>
            <div class="trace-right">
              <span class="${badgeClass}">${escapeHtml(step.status)}</span>
              <span class="trace-chevron" aria-hidden="true">▸</span>
            </div>
          </button>
          <pre class="trace-payload">${escapeHtml(JSON.stringify(step.payload, null, 2))}</pre>
        </div>
      `;
    })
    .join("");

  traceEl.querySelectorAll(".trace-step-head").forEach(btn => {
    btn.addEventListener("click", () => {
      btn.parentElement.classList.toggle("open");
    });
  });

  if (animateTrace) {
    const steps = [...traceEl.querySelectorAll(".trace-step")];
    steps.forEach((s, idx) => {
      s.style.opacity = "0.25";
      setTimeout(() => {
        s.style.transition = "opacity 0.22s ease";
        s.style.opacity = "1";
      }, idx * 140);
    });
  }

  const alertsEl = document.getElementById("alertsList");
  alertsEl.innerHTML = analysis.alerts
    .map(a => {
      const cls = a.severity === "high" ? "alert-high" : a.severity === "med" ? "alert-med" : "alert-low";
      const tagCls = a.severity === "high" ? "tag-crimson" : a.severity === "med" ? "tag-amber" : "tag-neutral";
      return `
        <div class="alert-item ${cls}">
          <div class="alert-top">
            <span class="alert-title">${a.title}</span>
            <span class="${tagCls}">${a.code}</span>
          </div>
          <div class="alert-desc">${a.desc}</div>
        </div>
      `;
    })
    .join("");
}

function renderXrayTab(hh, model, analysis) {
  document.querySelectorAll("#modelPresets .preset-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.model === state.modelKey);
  });

  const kpiEl = document.getElementById("xrayKpis");
  const maxDrift = Math.max(...analysis.driftRows.map(d => Math.abs(d.diffPct)));
  kpiEl.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Household AUM</div>
      <div class="kpi-val">${fmtUsd(analysis.totalAum)}</div>
      <div class="kpi-sub">${hh.holdings.length} lots across ${hh.custodians.join(" + ")}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Unrealized Gain / Loss</div>
      <div class="kpi-val">${fmtUsd(analysis.totalUnrealized, true)}</div>
      <div class="kpi-sub">Total cost basis ${fmtUsd(analysis.totalBasis)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Weighted Fund Fee Drag</div>
      <div class="kpi-val">${fmtBps(analysis.weightedBps)}</div>
      <div class="kpi-sub">${fmtUsd(analysis.annualFundFees)}/yr · Save ${fmtUsd(analysis.totalFeeSavings)}/yr</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Max Model Drift</div>
      <div class="kpi-val">${fmtPct(maxDrift)}</div>
      <div class="kpi-sub">vs. ${model.label}</div>
    </div>
  `;

  document.getElementById("driftStatusTag").textContent = model.label;
  document.getElementById("driftBars").innerHTML = analysis.driftRows
    .map(r => {
      const over = r.diffPct > 2.5;
      const action = r.diffUsd > 0 ? `Trim ${fmtUsd(r.diffUsd)}` : `Add ${fmtUsd(Math.abs(r.diffUsd))}`;
      return `
        <div class="drift-row">
          <div class="drift-head">
            <span><strong>${r.cls}</strong> · ${fmtUsd(r.actualUsd)}</span>
            <span class="mono">${fmtPct(r.actualPct)} actual vs ${fmtPct(r.targetPct)} target (${r.diffPct >= 0 ? "+" : ""}${r.diffPct.toFixed(1)}% · ${action})</span>
          </div>
          <div class="drift-track">
            <div class="drift-fill ${over ? "over" : ""}" style="width:${Math.min(100, r.actualPct)}%"></div>
            <div class="drift-target-marker" style="left:${Math.min(100, r.targetPct)}%" title="Target ${r.targetPct}%"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const topOverlap = analysis.overlapRows[0];
  document.getElementById("overlapTag").textContent = topOverlap
    ? `Top: ${topOverlap.ticker} (${fmtPct(topOverlap.pctOfAum)})`
    : "Low Overlap";

  document.getElementById("overlapList").innerHTML = analysis.overlapRows
    .map(o => `
      <div class="overlap-row">
        <div class="overlap-top">
          <span><strong>${o.ticker}</strong> <span class="muted">effective exposure</span></span>
          <span class="mono"><strong>${fmtUsd(o.totalUsd)}</strong> (${fmtPct(o.pctOfAum)} of AUM)</span>
        </div>
        <div class="overlap-bar-bg">
          <div class="overlap-bar-fill" style="width:${Math.min(100, o.pctOfAum * 6)}%"></div>
        </div>
        <div class="overlap-sources">Sources: ${o.sources.map(s => `${s.source} ${fmtUsd(s.usd)}`).join(" · ")}</div>
      </div>
    `)
    .join("");

  document.getElementById("feeSavingsTag").textContent = `Potential Savings: ${fmtUsd(analysis.totalFeeSavings)}/yr`;
  const feeWrap = document.getElementById("feeAuditTableWrap");
  if (analysis.feeSwaps.length === 0) {
    feeWrap.innerHTML = `<p class="muted">No high-fee legacy mutual funds above threshold detected in this household.</p>`;
  } else {
    feeWrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Account / Bucket</th>
            <th>Current Holding</th>
            <th class="num">Value</th>
            <th class="num">Current ER</th>
            <th>Low-Cost Alt</th>
            <th class="num">Annual Savings</th>
            <th>Tax Impact Guardrail</th>
          </tr>
        </thead>
        <tbody>
          ${analysis.feeSwaps
            .map(f => `
              <tr>
                <td><strong>${f.account}</strong><br><span class="muted">${f.bucket}</span></td>
                <td><span class="mono"><strong>${f.ticker}</strong></span> · ${f.name}</td>
                <td class="num">${fmtUsd(f.marketValue)}</td>
                <td class="num">${fmtBps(f.currentBps)}</td>
                <td><span class="mono"><strong>${f.altTicker}</strong></span> (${fmtBps(f.altBps)})</td>
                <td class="num gain-pos">${fmtUsd(f.annualSavings)}/yr</td>
                <td><span class="${f.isTaxFreeSwap ? "tag-emerald" : "tag-amber"}">${f.taxNote}</span></td>
              </tr>
            `)
            .join("")}
        </tbody>
      </table>
    `;
  }

  // Account filter dropdown
  const accounts = [...new Set(hh.holdings.map(h => h.account))];
  const accSel = document.getElementById("accountFilter");
  accSel.innerHTML = `<option value="ALL">All Accounts (${hh.holdings.length} lots)</option>` +
    accounts.map(a => `<option value="${escapeHtml(a)}" ${state.accountFilter === a ? "selected" : ""}>${escapeHtml(a)}</option>`).join("");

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
          <th>Asset Class</th>
          <th class="num">Market Value</th>
          <th class="num">Cost Basis</th>
          <th class="num">Unrealized G/L</th>
          <th class="num">ER</th>
          <th>Wash-Sale / Tax Status</th>
        </tr>
      </thead>
      <tbody>
        ${filtered
          .map(h => {
            const gl = h.marketValue - h.costBasis;
            const glClass = gl > 0 ? "gain-pos" : gl < 0 ? "gain-neg" : "";
            const washBadge =
              h.bucket === "Taxable" && h.recentBuyDays <= 30
                ? `<span class="tag-crimson">30d Wash Lock (${h.recentBuyDays}d ago)</span>`
                : h.bucket !== "Taxable"
                  ? `<span class="tag-neutral">${escapeHtml(h.bucket)} (Tax-Sheltered)</span>`
                  : gl < 0
                    ? `<span class="tag-emerald">Harvestable Loss (${escapeHtml(h.holdingPeriod)})</span>`
                    : `<span class="tag-neutral">Clean (${escapeHtml(h.holdingPeriod)})</span>`;
            return `
              <tr>
                <td><strong>${escapeHtml(h.account)}</strong></td>
                <td>${escapeHtml(h.bucket)}</td>
                <td><span class="mono"><strong>${escapeHtml(h.ticker)}</strong></span><br><span class="muted">${escapeHtml(h.name)}</span></td>
                <td>${escapeHtml(h.assetClass)}</td>
                <td class="num">${fmtUsd(h.marketValue)}</td>
                <td class="num">${fmtUsd(h.costBasis)}</td>
                <td class="num ${glClass}">${fmtUsd(gl, true)}</td>
                <td class="num">${fmtBps(h.expenseRatioBps)}</td>
                <td>${washBadge}</td>
              </tr>
            `;
          })
          .join("")}
      </tbody>
    </table>
  `;
}

function renderMoneyMapTab(hh, analysis, waterfall) {
  document.getElementById("mmHeadline").textContent = `${hh.name} — Income, Tax Buckets & Liquidity Waterfall`;

  document.getElementById("mmIncomeGrid").innerHTML = hh.income
    .map(inc => `
      <div class="mm-tile">
        <div class="mini-stat-label">${inc.label}</div>
        <div class="mini-stat-val">${fmtUsd(inc.annual)}/yr</div>
      </div>
    `)
    .join("");

  const bucketDefs = [
    { key: "Taxable", cls: "bucket-taxable", note: "Brokerage / Trust · LTCG & Tax-Loss Harvesting" },
    { key: "Tax-Deferred", cls: "bucket-deferred", note: "IRA / 401(k) · Ordinary Income & RMD Subject" },
    { key: "Tax-Free", cls: "bucket-roth", note: "Roth IRA · Tax-Free Growth & Legacy Bucket" }
  ];
  document.getElementById("mmBucketGrid").innerHTML = bucketDefs
    .map(b => {
      const val = analysis.buckets[b.key] || 0;
      const pct = analysis.totalAum > 0 ? (val / analysis.totalAum) * 100 : 0;
      return `
        <div class="bucket-card ${b.cls}">
          <div class="bucket-title">${b.key}</div>
          <div class="bucket-amount">${fmtUsd(val)}</div>
          <div class="bucket-meta"><strong>${fmtPct(pct)}</strong> of household AUM · ${b.note}</div>
        </div>
      `;
    })
    .join("");

  document.getElementById("mmGuardrails").innerHTML = `
    <div class="mm-tile">
      <div class="mini-stat-label">2026 RMD Status</div>
      <div class="mini-stat-val">${analysis.rmdRemaining > 0 ? `${fmtUsd(analysis.rmdRemaining)} Rem.` : "No RMD Required"}</div>
      <div class="muted" style="font-size:11.5px;">Age ${hh.primaryAge} · Deadline ${hh.rmd.deadline}</div>
    </div>
    <div class="mm-tile">
      <div class="mini-stat-label">Beneficiaries &amp; Titling</div>
      <div class="mini-stat-val" style="font-size:13px;">${hh.estateCompliance.beneficiariesVerified}</div>
      <div class="muted" style="font-size:11.5px;">Attorney: ${hh.estateCompliance.attorneyContact}</div>
    </div>
    <div class="mm-tile">
      <div class="mini-stat-label">Form ADV &amp; CPA Loop</div>
      <div class="mini-stat-val" style="font-size:13px;">${hh.estateCompliance.advDelivered}</div>
      <div class="muted" style="font-size:11.5px;">CPA: ${hh.estateCompliance.cpaContact}</div>
    </div>
  `;

  // Sync waterfall inputs
  const inp = document.getElementById("cashNeedInput");
  const sld = document.getElementById("cashNeedSlider");
  inp.value = state.cashNeed;
  sld.max = Math.max(500000, Math.round(analysis.totalAum * 0.25));
  sld.value = Math.min(Number(sld.max), state.cashNeed);
  document.getElementById("chkBlockWashSale").checked = state.blockWashSale;
  document.getElementById("chkPrioritizeRmd").checked = state.prioritizeRmd;

  const reconBadge = document.getElementById("reconBadge");
  reconBadge.className = `recon-pill ${waterfall.passed ? "recon-pass" : "recon-fail"}`;
  reconBadge.textContent = waterfall.passed
    ? `Proceeds Variance: $0.00 · RECONCILED PASS`
    : `Proceeds Shortfall: ${fmtUsd(waterfall.variance)} · BLOCKED`;

  const wfEl = document.getElementById("waterfallOutput");
  const overrideHtml = !state.blockWashSale
    ? `<div class="alert-item alert-high" style="margin-bottom:12px;">
         <div class="alert-top"><span class="alert-title">Wash-Sale Guard Override Active</span><span class="tag-crimson">UNPROTECTED</span></div>
         <div class="alert-desc">30-day wash-sale hard block is switched OFF. Loss lots purchased within 30 days remain eligible for tax-loss harvesting and require manual compliance review.</div>
       </div>`
    : "";
  const blockedHtml = waterfall.blockedLots.length
    ? `<div class="alert-item alert-high" style="margin-bottom:12px;">
         <div class="alert-top"><span class="alert-title">Wash-Sale Guardrail Activated (${waterfall.blockedLots.length} lot bypassed)</span><span class="tag-crimson">HARD BLOCK</span></div>
         <div class="alert-desc">${waterfall.blockedLots.map(b => `<strong>${escapeHtml(b.ticker)}</strong> (${escapeHtml(b.account)}): ${escapeHtml(b.reason)}`).join(" · ")}</div>
       </div>`
    : "";

  wfEl.innerHTML = `
    <div class="wf-summary-bar">
      <div class="mini-stat"><div class="mini-stat-label">Target Cash Raise</div><div class="mini-stat-val">${fmtUsd(waterfall.targetCash)}</div></div>
      <div class="mini-stat"><div class="mini-stat-label">Staged Proceeds Sum</div><div class="mini-stat-val">${fmtUsd(waterfall.raisedTotal)}</div></div>
      <div class="mini-stat"><div class="mini-stat-label">Reconciliation Variance</div><div class="mini-stat-val ${waterfall.passed ? "gain-pos" : "gain-neg"}">${fmtUsd(waterfall.variance)}</div></div>
      <div class="mini-stat"><div class="mini-stat-label">Est. Fed LTCG Tax Drag</div><div class="mini-stat-val">${fmtUsd(waterfall.estimatedTaxDrag)}</div></div>
    </div>
    ${overrideHtml}
    ${blockedHtml}
    ${waterfall.steps.length === 0
      ? `<p class="muted">Set a target cash raise above $0 to model the tax-smart funding waterfall.</p>`
      : `<div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Waterfall Step</th>
                <th>Account</th>
                <th>Ticker</th>
                <th>Bucket</th>
                <th class="num">Raise Amount</th>
                <th>Tax Treatment</th>
                <th>Wash-Sale Check</th>
              </tr>
            </thead>
            <tbody>
              ${waterfall.steps
                .map(s => `
                  <tr>
                    <td><strong>${escapeHtml(s.priority)}</strong></td>
                    <td>${escapeHtml(s.account)}</td>
                    <td class="mono"><strong>${escapeHtml(s.ticker)}</strong></td>
                    <td>${escapeHtml(s.bucket)}</td>
                    <td class="num"><strong>${fmtUsd(s.amount)}</strong></td>
                    <td>${escapeHtml(s.taxImpact)}</td>
                    <td><span class="${s.washStatus.startsWith("WARNING") ? "tag-crimson" : "tag-emerald"}">${escapeHtml(s.washStatus)}</span></td>
                  </tr>
                `)
                .join("")}
            </tbody>
          </table>
        </div>`
    }
  `;
}

function renderQueueTab(hh, queue) {
  const approved = queue.filter(q => q.status === "approved").length;
  const pending = queue.filter(q => q.status === "pending").length;
  const rejected = queue.filter(q => q.status === "rejected").length;
  document.getElementById("queueCounts").innerHTML = `
    <span class="tag-emerald">${approved} Approved</span>
    <span class="tag-amber">${pending} Pending</span>
    <span class="tag-neutral">${rejected} Rejected</span>
  `;

  const listEl = document.getElementById("approvalQueueList");
  listEl.innerHTML = queue
    .map(item => {
      const badgeCls =
        item.status === "approved" ? "tag-emerald" : item.status === "rejected" ? "tag-crimson" : "tag-amber";
      const statusText =
        item.status === "approved" ? "APPROVED BY ADVISOR" : item.status === "rejected" ? "REJECTED" : "LOCKED · PENDING REVIEW";
      return `
        <div class="queue-item status-${item.status}" data-qid="${item.id}">
          <div class="queue-item-head">
            <div>
              <span class="tag-neutral" style="margin-right:6px;">${escapeHtml(item.type)}</span>
              <span class="queue-item-title">${escapeHtml(item.title)}</span>
            </div>
            <span class="${badgeCls}">${statusText}</span>
          </div>
          <textarea class="queue-edit-box" rows="5" data-edit-id="${escapeHtml(item.id)}">${escapeHtml(item.body)}</textarea>
          <div class="queue-item-foot">
            <span class="queue-meta">${escapeHtml(item.target)} · ${escapeHtml(item.guardrail)}</span>
            <div class="queue-actions">
              <button type="button" class="btn btn-sm btn-reject" data-action="reject" data-id="${escapeHtml(item.id)}">Reject</button>
              <button type="button" class="btn btn-sm btn-approve" data-action="approve" data-id="${escapeHtml(item.id)}" ${item.blocked ? "disabled title='Blocked: resolve proceeds shortfall first'" : ""}>Approve Action</button>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  listEl.querySelectorAll(".queue-edit-box").forEach(ta => {
    ta.addEventListener("input", e => {
      const item = queue.find(q => q.id === e.target.dataset.editId);
      if (item) {
        item.body = e.target.value;
        if (item.status === "approved") item.status = "pending";
      }
    });
  });

  listEl.querySelectorAll("button[data-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const item = queue.find(q => q.id === btn.dataset.id);
      if (!item) return;
      if (btn.dataset.action === "approve" && item.blocked) {
        logEvent("APPROVAL_BLOCKED", `${item.type}: proceeds reconciliation shortfall (${fmtUsd(item.waterfallVariance || 0)})`);
        const fb = document.getElementById("exportFeedback");
        fb.style.color = "#b91c1c";
        fb.textContent = "Cannot approve a blocked ticket with an un-reconciled proceeds shortfall.";
        return;
      }
      item.status = btn.dataset.action === "approve" ? "approved" : "rejected";
      logEvent(
        item.status === "approved" ? "ADVISOR_APPROVED" : "ADVISOR_REJECTED",
        `${item.type}: ${item.title}`
      );
      renderAll(false);
    });
  });

  renderAuditLog();
}

function renderAuditLog() {
  document.getElementById("auditCount").textContent = `${state.auditLog.length} ${state.auditLog.length === 1 ? "event" : "events"}`;
  document.getElementById("auditLogView").textContent = JSON.stringify(state.auditLog, null, 2);
}

function renderPrintSheet(hh, analysis, waterfall, copilot) {
  document.getElementById("printBriefSheet").innerHTML = `
    <div class="print-header">
      <div>
        <h1 style="font-size:18pt;margin:0;">${hh.name} — Client Review Brief</h1>
        <div style="font-size:9.5pt;color:#475569;">Prepared via AdvisorPrep (Synthetic Demo) · ${hh.meetingTime} · Advisor: ${hh.advisor}</div>
      </div>
      <div style="text-align:right;font-family:monospace;">
        <div><strong>Total AUM: ${fmtUsd(analysis.totalAum)}</strong></div>
        <div style="font-size:9pt;">Weighted ER: ${fmtBps(analysis.weightedBps)}</div>
      </div>
    </div>

    <div class="print-grid">
      <div class="print-box"><strong>Taxable Bucket</strong><br>${fmtUsd(analysis.buckets.Taxable)} (${fmtPct((analysis.buckets.Taxable / analysis.totalAum) * 100)})</div>
      <div class="print-box"><strong>Tax-Deferred (IRA)</strong><br>${fmtUsd(analysis.buckets["Tax-Deferred"])} (${fmtPct((analysis.buckets["Tax-Deferred"] / analysis.totalAum) * 100)})</div>
      <div class="print-box"><strong>Tax-Free (Roth)</strong><br>${fmtUsd(analysis.buckets["Tax-Free"])} (${fmtPct((analysis.buckets["Tax-Free"] / analysis.totalAum) * 100)})</div>
    </div>

    <h3 style="margin-bottom:6px;">Key Agenda &amp; Planning Findings</h3>
    <ul style="padding-left:18px;margin-bottom:14px;">
      ${copilot.talkingPoints.map(p => `<li style="margin-bottom:4px;">${p}</li>`).join("")}
    </ul>

    <h3 style="margin-bottom:6px;">Reconciled Liquidity Waterfall (${fmtUsd(waterfall.targetCash)} · Variance ${fmtUsd(waterfall.variance)})</h3>
    <table>
      <thead><tr><th>Step</th><th>Account</th><th>Ticker</th><th class="num">Amount</th><th>Tax / Guardrail</th></tr></thead>
      <tbody>
        ${waterfall.steps.map(s => `<tr><td>${s.priority}</td><td>${s.account}</td><td>${s.ticker}</td><td class="num">${fmtUsd(s.amount)}</td><td>${s.taxImpact}</td></tr>`).join("")}
      </tbody>
    </table>
    <p style="margin-top:14px;font-size:8.5pt;color:#64748b;">Synthetic demonstration data only. Human-gated advisor review required before executing any CRM updates or trades.</p>
  `;
}

function buildApprovedPayload() {
  const hh = currentHousehold();
  const model = currentTargetModel(hh);
  const analysis = analyzePortfolio(hh, model);
  const liveWaterfall = buildRaiseCashWaterfall(hh, analysis, state.cashNeed, {
    blockWashSale: state.blockWashSale,
    prioritizeRmd: state.prioritizeRmd
  });
  const queue = state.queuesByHousehold[hh.id] || [];
  const approved = queue.filter(q => q.status === "approved" && !q.blocked);
  const approvedBlocked = queue.filter(q => q.status === "approved" && q.blocked);
  const piiChecked = document.getElementById("chkPii").checked;
  const washChecked = document.getElementById("chkWash").checked;
  const reconChecked = document.getElementById("chkRecon").checked;
  const derivedReconciled = liveWaterfall.passed && liveWaterfall.variance === 0;
  return {
    schema: "advisorprep.wealthbox.handoff.v1",
    exported_at: new Date().toISOString(),
    environment: "SYNTHETIC_DEMO_BROWSER_LOCAL",
    household: hh.name,
    computed_checks: {
      proceeds_reconciled_zero_variance: derivedReconciled,
      waterfall_variance_usd: liveWaterfall.variance,
      wash_sale_guard_enabled: state.blockWashSale
    },
    operator_confirmations: {
      no_real_client_pii: piiChecked,
      wash_sale_and_rmd_reviewed: washChecked,
      variance_reviewed: reconChecked
    },
    all_confirmations_checked: piiChecked && washChecked && reconChecked,
    approved_blocked_count: approvedBlocked.length,
    approved_actions: approved.map(a => ({
      type: a.type,
      target: a.target,
      title: a.title,
      content: a.body
    })),
    operator_audit_trail: state.auditLog
  };
}

function bindEvents() {
  // Tabs
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Household switch
  document.getElementById("householdSelect").addEventListener("change", e => {
    state.selectedId = e.target.value;
    state.accountFilter = "ALL";
    state.modelKey = "household";
    const hh = currentHousehold();
    state.cashNeed = hh.defaultCashNeed;
    document.getElementById("chkPii").checked = false;
    document.getElementById("chkWash").checked = false;
    document.getElementById("chkRecon").checked = false;
    document.getElementById("exportFeedback").textContent = "";
    logEvent("HOUSEHOLD_LOADED", `${hh.name} (${hh.holdings.length} lots)`);
    renderAll(true);
  });

  // Copilot submit & quick prompt chips
  document.getElementById("copilotForm").addEventListener("submit", e => {
    e.preventDefault();
    const val = document.getElementById("copilotInput").value.trim();
    if (val) state.promptText = val;
    logEvent("MCP_COPILOT_RUN", state.promptText.slice(0, 72));
    renderAll(true);
  });

  document.querySelectorAll("#quickPrompts .chip").forEach(chip => {
    chip.addEventListener("click", () => {
      state.promptText = chip.dataset.prompt;
      document.getElementById("copilotInput").value = state.promptText;
      logEvent("MCP_COPILOT_RUN", chip.textContent.trim());
      renderAll(true);
    });
  });

  document.getElementById("btnJumpQueue").addEventListener("click", () => switchTab("queue"));

  // Model presets
  document.querySelectorAll("#modelPresets .preset-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      state.modelKey = btn.dataset.model;
      logEvent("MODEL_BENCHMARK_SET", btn.textContent.trim());
      renderAll(false);
    });
  });

  // Account filter
  document.getElementById("accountFilter").addEventListener("change", e => {
    state.accountFilter = e.target.value;
    renderAll(false);
  });

  // Waterfall controls
  const syncCash = val => {
    state.cashNeed = Math.max(0, Number(val) || 0);
    renderAll(false);
  };
  document.getElementById("cashNeedInput").addEventListener("input", e => syncCash(e.target.value));
  document.getElementById("cashNeedSlider").addEventListener("input", e => syncCash(e.target.value));
  document.getElementById("chkBlockWashSale").addEventListener("change", e => {
    state.blockWashSale = e.target.checked;
    logEvent("GUARDRAIL_TOGGLE", `Wash-sale block: ${state.blockWashSale ? "ON" : "OFF"}`);
    renderAll(false);
  });
  document.getElementById("chkPrioritizeRmd").addEventListener("change", e => {
    state.prioritizeRmd = e.target.checked;
    logEvent("GUARDRAIL_TOGGLE", `Prioritize RMD: ${state.prioritizeRmd ? "ON" : "OFF"}`);
    renderAll(false);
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
      tradeItem.title = `Raise-Cash Ticket: ${fmtUsd(wf.targetCash)} (Variance ${fmtUsd(wf.variance)})`;
      tradeItem.body = wf.steps
        .map((s, idx) => `${idx + 1}. [${s.priority}] ${s.account} — Raise ${fmtUsd(s.amount)} from ${s.ticker} | ${s.taxImpact} | ${s.washStatus}`)
        .join("\n") + `\n\nRECONCILIATION CHECK: Target ${fmtUsd(wf.targetCash)} == Staged ${fmtUsd(wf.raisedTotal)} (Variance ${fmtUsd(wf.variance)} · ${wf.passed ? "PASS" : "BLOCKED"})`;
      tradeItem.status = "pending";
      tradeItem.blocked = !wf.passed;
      tradeItem.waterfallVariance = wf.variance;
      tradeItem.washOverrideUsed = Boolean(wf.washOverrideUsed);
      tradeItem.guardrail = wf.passed ? "Reconciled ($0.00 variance) · Manual OMS entry" : "BLOCKED: Proceeds shortfall";
    }
    logEvent("TRADE_TICKET_STAGED", `Updated raise-cash ticket to ${fmtUsd(wf.targetCash)} (variance ${fmtUsd(wf.variance)})`);
    renderAll(false);
    switchTab("queue");
  });

  function validateExportReady(payload) {
    if (payload.approved_blocked_count > 0) {
      return "Blocked trade ticket cannot be exported while proceeds variance is non-zero.";
    }
    if (payload.approved_actions.length === 0) {
      return "Approve at least one non-blocked item on the left before exporting.";
    }
    if (!payload.all_confirmations_checked) {
      return "Check all three review confirmation boxes above before exporting.";
    }
    return null;
  }

  // Export & Copy Audit JSON
  document.getElementById("btnDownloadAuditJson").addEventListener("click", () => {
    const payload = buildApprovedPayload();
    const fb = document.getElementById("exportFeedback");
    const err = validateExportReady(payload);
    if (err) {
      fb.style.color = "#b45309";
      fb.textContent = err;
      return;
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `advisorprep-audit-${currentHousehold().id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    fb.style.color = "#047857";
    fb.textContent = `Exported ${payload.approved_actions.length} approved action(s) + review log JSON.`;
    logEvent("AUDIT_JSON_EXPORTED", `${payload.approved_actions.length} approved action(s)`);
  });

  document.getElementById("btnCopyWebhookJson").addEventListener("click", async () => {
    const payload = buildApprovedPayload();
    const fb = document.getElementById("exportFeedback");
    const err = validateExportReady(payload);
    if (err) {
      fb.style.color = "#b45309";
      fb.textContent = err;
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      fb.style.color = "#047857";
      fb.textContent = `Copied review JSON (${payload.approved_actions.length} approved action(s)) to clipboard.`;
    } catch {
      fb.style.color = "#0f2942";
      fb.textContent = "Clipboard blocked by browser permissions — use Export JSON button instead.";
    }
  });

  // Print buttons
  const doPrint = () => {
    logEvent("CLIENT_BRIEF_PRINTED", currentHousehold().name);
    window.print();
  };
  document.getElementById("btnPrintBrief").addEventListener("click", doPrint);
  document.getElementById("btnPrintFromMap").addEventListener("click", doPrint);

  // CSV Modal
  const modal = document.getElementById("csvModal");
  const openModal = () => {
    modal.classList.remove("hidden");
    document.getElementById("csvValidationBox").classList.add("hidden");
  };
  const closeModal = () => modal.classList.add("hidden");

  document.getElementById("btnOpenCsvModal").addEventListener("click", openModal);
  document.getElementById("btnCloseCsvModal").addEventListener("click", closeModal);
  document.getElementById("btnCancelCsv").addEventListener("click", closeModal);

  document.getElementById("btnLoadSampleCsv").addEventListener("click", () => {
    document.getElementById("csvTextarea").value = SAMPLE_CUSTODIAN_CSV;
  });

  document.getElementById("btnLoadSampleCsvInline").addEventListener("click", () => {
    openModal();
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
      return;
    }

    const customId = "imported-csv-household";
    const existingIdx = state.households.findIndex(h => h.id === customId);
    const importedHousehold = {
      id: customId,
      name: "Imported CSV Household (Browser-Local)",
      meetingTime: "Ad-Hoc Review · Live Parse",
      advisor: "Advisor Review",
      primaryAge: 68,
      taxBracket: "35% Fed / 9.3% CA",
      custodians: [...new Set(res.holdings.map(h => h.custodian))],
      ipsModel: MODEL_PRESETS.balanced,
      rmd: { requiredAnnual: 0, takenYtd: 0, deadline: "N/A" },
      defaultCashNeed: 150000,
      cashNeedReason: "Imported CSV Liquidity Stress Test ($150,000)",
      income: [
        { label: "Estimated Portfolio Yield", annual: Math.round(res.holdings.reduce((s, h) => s + h.marketValue, 0) * 0.022) },
        { label: "Target Annual Distribution", annual: 180000 }
      ],
      estateCompliance: {
        advDelivered: "Verify on file",
        beneficiariesVerified: "Verify on custodian portal",
        cpaContact: "Client CPA",
        attorneyContact: "Client Estate Counsel"
      },
      crmNotes: [
        {
          date: new Date().toISOString().slice(0, 10),
          author: "CSV Local Parser",
          title: `Parsed ${res.holdings.length} custodial holding rows locally`,
          body: res.warnings.length
            ? `Flagged ${res.warnings.length} item(s) for operator review: ${res.warnings.join(" | ")}`
            : "All ticker, market value, cost basis, and expense ratio columns validated cleanly with zero ambiguous rows."
        }
      ],
      holdings: res.holdings
    };

    if (existingIdx >= 0) state.households[existingIdx] = importedHousehold;
    else state.households.unshift(importedHousehold);

    delete state.queuesByHousehold[customId];
    state.selectedId = customId;
    state.accountFilter = "ALL";
    state.cashNeed = importedHousehold.defaultCashNeed;
    populateHouseholdSelect();
    logEvent("CSV_IMPORTED_LOCAL", `Parsed ${res.holdings.length} rows (${res.warnings.length} warnings)`);
    closeModal();
    renderAll(true);
    switchTab("xray");
  });
}

// Bootstrap
populateHouseholdSelect();
document.getElementById("copilotInput").value = state.promptText;
bindEvents();
logEvent("SESSION_INIT", "Loaded synthetic RIA households (zero external PII, human-gated writes)");
renderAll(false);
