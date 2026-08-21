// Reco frontend — talks only to our own backend (/api/*). No AI keys or
// AI calls happen in the browser; the server does all of that.

const API_BASE = ""; // same-origin; change if frontend is hosted separately

let reconData = { rows: [], stats: {} };
let triageData = { rows: [], clusters: null, stats: {} };

document.getElementById("today-date").textContent = new Date().toLocaleDateString("en-IN", {
  day: "2-digit", month: "short", year: "numeric",
});

/* ---------------- Tab switching ---------------- */
document.querySelectorAll(".navbtn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".navbtn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tabpane").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
  });
});

/* ---------------- Helpers ---------------- */
function rupees(n) {
  return "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}
function statCard(label, value, cls, sub) {
  return `<div class="stat">
    <div class="label">${label}</div>
    <div class="value ${cls || ""}">${value}</div>
    ${sub ? `<div class="sub">${sub}</div>` : ""}
  </div>`;
}
function badge(status) {
  const map = {
    matched: ["matched", "Matched"],
    fee: ["fee", "Fee-adjusted"],
    mismatch: ["mismatch", "Mismatch"],
    missing: ["missing", "Missing credit"],
  };
  const [cls, label] = map[status] || ["missing", status];
  return `<span class="badge ${cls}">${label}</span>`;
}
function showError(elId, msg) {
  const el = document.getElementById(elId);
  if (!msg) {
    el.classList.remove("show");
    el.textContent = "";
    return;
  }
  el.textContent = msg;
  el.classList.add("show");
}
function fireStamp(nearEl, label = "Reviewed") {
  const stamp = document.getElementById("stamp");
  const rect = nearEl.getBoundingClientRect();
  stamp.style.left = rect.left - 40 + "px";
  stamp.style.top = rect.bottom + 14 + "px";
  stamp.textContent = label;
  stamp.classList.remove("show");
  void stamp.offsetWidth;
  stamp.classList.add("show");
}
async function api(path, opts) {
  const res = await fetch(API_BASE + path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/* ---------------- API health ---------------- */
async function checkHealth() {
  const statusEl = document.getElementById("api-status");
  const textEl = document.getElementById("api-status-text");
  try {
    const h = await api("/api/health");
    statusEl.className = "status " + (h.hasApiKey ? "ok" : "bad");
    textEl.textContent = h.hasApiKey ? "AI connected" : "no API key set";
  } catch {
    statusEl.className = "status bad";
    textEl.textContent = "backend unreachable";
  }
}

/* ---------------- Reconciliation ---------------- */
function renderRecon() {
  const rows = reconData.rows || [];
  const stats = reconData.stats || {};
  document.getElementById("recon-body").innerHTML = rows
    .map((r) => {
      const explain = r.explanation
        ? `<div class="explain ${r.resolvedBy === "ai" ? "ai" : ""}">${r.explanation}</div>`
        : r.needsAi
        ? `<div class="explain" style="color:var(--slate-dim); font-family:var(--font-mono); font-size:11px;">awaiting AI review</div>`
        : "";
      return `<tr>
        <td class="mono">${r.orderId}</td>
        <td class="mono">${r.utr}</td>
        <td class="num">${rupees(r.orderAmt)}</td>
        <td class="num">${rupees(r.settledAmt)}</td>
        <td class="num">${r.bankCredit === 0 ? '<span style="color:var(--red)">—</span>' : rupees(r.bankCredit)}</td>
        <td>${badge(r.status)}</td>
        <td>${explain}</td>
      </tr>`;
    })
    .join("");

  document.getElementById("recon-stats").innerHTML = `
    ${statCard("Total records", stats.total ?? 0, "gold")}
    ${statCard("Clean matches", stats.matched ?? 0, "green")}
    ${statCard("Fee-adjusted", stats.feeAdjusted ?? 0, "gold")}
    ${statCard(
      "Exceptions",
      stats.exceptions ?? 0,
      "red",
      stats.explained ? `${stats.explained} explained by AI` : "needs review"
    )}
  `;
  document.getElementById("recon-desc").textContent = `${stats.total ?? 0} records · Razorpay · Bank · Orders`;

  const btn = document.getElementById("btn-explain");
  const remaining = (stats.exceptions ?? 0) - (stats.explained ?? 0);
  btn.querySelector(".label").textContent = remaining > 0 ? "Explain mismatches with AI" : "All exceptions explained";
}

async function loadReconciliation() {
  const data = await api("/api/reconciliation");
  reconData = data;
  renderRecon();
  renderOverview();
}

document.getElementById("btn-explain").addEventListener("click", async () => {
  const btn = document.getElementById("btn-explain");
  showError("recon-error", null);
  btn.classList.add("loading");
  btn.disabled = true;
  try {
    const data = await api("/api/reconciliation/explain", { method: "POST" });
    reconData = data;
    renderRecon();
    renderOverview();
    fireStamp(btn, "Reviewed");
  } catch (e) {
    showError(
      "recon-error",
      e.status === 412
        ? "No ANTHROPIC_API_KEY configured on the server — add one to backend/.env and restart."
        : "AI request failed: " + e.message
    );
  } finally {
    btn.classList.remove("loading");
    btn.disabled = false;
  }
});

document.getElementById("btn-recon-reset").addEventListener("click", async () => {
  showError("recon-error", null);
  const data = await api("/api/reconciliation/reset", { method: "POST" });
  reconData = data;
  renderRecon();
  renderOverview();
});

/* ---------------- Failure triage ---------------- */
function renderTriage() {
  const rows = triageData.rows || [];
  const stats = triageData.stats || {};
  document.getElementById("triage-body").innerHTML = rows
    .map(
      (t) => `<tr>
        <td class="mono">${t.id}</td>
        <td>${t.bank}</td>
        <td>${t.method}</td>
        <td class="num">${rupees(t.amount)}</td>
        <td class="mono" style="color:var(--red)">${t.errorCode}</td>
        <td class="mono">${t.minsAgo}m ago</td>
      </tr>`
    )
    .join("");

  document.getElementById("triage-stats").innerHTML = `
    ${statCard("Failed today", stats.total ?? 0, "red")}
    ${statCard("Unique banks", stats.uniqueBanks ?? 0, "gold")}
    ${statCard("Top failing bank", stats.topBank ?? "—", "gold", `${stats.topBankCount ?? 0} failures`)}
    ${statCard("Clusters found", triageData.clusters ? triageData.clusters.length : "—", "", triageData.clusters ? "" : "run triage to generate")}
  `;
  document.getElementById("triage-desc").textContent = `${stats.total ?? 0} failed transactions`;

  if (triageData.clusters && triageData.clusters.length) {
    renderClusters(triageData.clusters);
    document.getElementById("cluster-card").style.display = "block";
  } else {
    document.getElementById("cluster-card").style.display = "none";
  }
}

function renderClusters(clusters) {
  const recMap = {
    "retry-safe": "var(--green)",
    "needs customer action": "var(--gold)",
    "escalate to bank": "var(--red)",
    "fraud review": "var(--red)",
  };
  document.getElementById("clusters-body").innerHTML = clusters
    .map(
      (c) => `<div class="cluster">
        <div class="cluster-top">
          <div class="name">${c.name}</div>
          <div class="count">${(c.txnIds || []).length} transactions</div>
        </div>
        <div class="cause">${c.cause || ""}</div>
        <div class="rec" style="border-color:${(recMap[c.recommendation] || "var(--line)")}55;">
          <span class="tag" style="color:${recMap[c.recommendation] || "var(--gold)"}; border-color:${(recMap[c.recommendation] || "var(--gold-dim)")}88;">${c.recommendation || "review"}</span>
          <span>${c.message || ""}</span>
        </div>
      </div>`
    )
    .join("");
}

async function loadFailures() {
  const data = await api("/api/failures");
  triageData = data;
  renderTriage();
  renderOverview();
}

document.getElementById("btn-cluster").addEventListener("click", async () => {
  const btn = document.getElementById("btn-cluster");
  showError("triage-error", null);
  btn.classList.add("loading");
  btn.disabled = true;
  try {
    const data = await api("/api/failures/cluster", { method: "POST" });
    triageData = data;
    renderTriage();
    renderOverview();
    fireStamp(btn, "Triaged");
  } catch (e) {
    showError(
      "triage-error",
      e.status === 412
        ? "No ANTHROPIC_API_KEY configured on the server — add one to backend/.env and restart."
        : "AI request failed: " + e.message
    );
  } finally {
    btn.classList.remove("loading");
    btn.disabled = false;
  }
});

document.getElementById("btn-triage-reset").addEventListener("click", async () => {
  showError("triage-error", null);
  const data = await api("/api/failures/reset", { method: "POST" });
  triageData = data;
  renderTriage();
  renderOverview();
});

/* ---------------- Overview ---------------- */
function renderOverview() {
  const rStats = reconData.stats || {};
  const tStats = triageData.stats || {};

  document.getElementById("overview-stats").innerHTML = `
    ${statCard("Reconciliation exceptions", rStats.exceptions ?? "—", "red")}
    ${statCard("Failed payments", tStats.total ?? "—", "red")}
    ${statCard("Auto-resolved (fees)", rStats.feeAdjusted ?? "—", "green")}
    ${statCard("Sources linked", 3, "gold", "Razorpay · Bank · Orders")}
  `;

  const items = [
    { t: "Reconciliation exceptions", d: `${rStats.exceptions ?? 0} records need review — genuine mismatches or missing bank credits.`, tab: "recon" },
    { t: "Failed payment spike", d: `${tStats.total ?? 0} failed transactions today. Run triage to find the root cause.`, tab: "triage" },
    { t: "Fee-adjusted settlements", d: `${rStats.feeAdjusted ?? 0} records auto-resolved by rule — Razorpay fee + GST accounted for.`, tab: "recon" },
  ];
  document.getElementById("overview-list").innerHTML = items
    .map(
      (it) => `<div style="padding:16px 20px; border-bottom:1px solid rgba(255,255,255,0.04); cursor:pointer;" class="ov-item" data-tab="${it.tab}">
        <div style="font-family:var(--font-display); font-weight:600; font-size:14.5px; margin-bottom:3px;">${it.t}</div>
        <div style="font-size:12.5px; color:var(--slate); line-height:1.5;">${it.d}</div>
      </div>`
    )
    .join("");
  document.querySelectorAll(".ov-item").forEach((el) => {
    el.addEventListener("click", () => {
      document.querySelector(`.navbtn[data-tab="${el.dataset.tab}"]`).click();
    });
  });
}

/* ---------------- Boot ---------------- */
(async function init() {
  checkHealth();
  try {
    await Promise.all([loadReconciliation(), loadFailures()]);
  } catch (e) {
    console.error("Failed to load initial data:", e);
    showError("recon-error", "Could not reach backend — is the server running on port 4000?");
  }
})();
