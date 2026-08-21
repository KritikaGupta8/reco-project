const express = require("express");
const { generateFailures } = require("../data/generate");
const { askClaudeForJson } = require("../lib/claude");
const store = require("../lib/store");

const router = express.Router();
const FAIL_KEY = "failures";
const CLUSTER_KEY = "clusters";

function ensureSeeded() {
  let rows = store.get(FAIL_KEY);
  if (!rows) {
    rows = generateFailures();
    store.set(FAIL_KEY, rows);
  }
  return rows;
}

// GET /api/failures — raw failed transaction log + any cached clusters
router.get("/", (req, res) => {
  const rows = ensureSeeded();
  const clusters = store.get(CLUSTER_KEY) || null;
  res.json({ rows, clusters, stats: computeStats(rows) });
});

// POST /api/failures/reset — regenerate mock failures, clear old clusters
router.post("/reset", (req, res) => {
  const rows = generateFailures();
  store.set(FAIL_KEY, rows);
  store.set(CLUSTER_KEY, null);
  res.json({ rows, clusters: null, stats: computeStats(rows) });
});

// POST /api/failures/cluster — sends failures to Claude, groups by root
// cause, returns recommended action + drafted message per cluster.
router.post("/cluster", async (req, res) => {
  const rows = ensureSeeded();

  const payload = rows.map((t) => ({
    id: t.id,
    bank: t.bank,
    method: t.method,
    amount: t.amount,
    errorCode: t.errorCode,
    errorDesc: t.errorDesc,
    minsAgo: t.minsAgo,
  }));

  const prompt = `You are a payment operations lead triaging failed transactions. Group the transactions below into root-cause clusters (e.g. bank-side outage, customer input error, insufficient funds, suspected fraud pattern, gateway timeout). For each cluster, identify a likely cause given the bank/method/error concentration and timing, recommend an action (retry-safe / needs customer action / escalate to bank / fraud review), and draft ONE short message: either a customer-facing nudge or an internal ops note, whichever fits better.

Respond with ONLY a JSON array, no preamble, no markdown fences, in this exact shape:
[{"name":"short cluster name","txnIds":["TXN-000001"],"cause":"1-2 sentence explanation referencing the actual pattern (bank/error/timing)","recommendation":"retry-safe | needs customer action | escalate to bank | fraud review","message":"the drafted message, under 30 words"}]

Failed transactions:
${JSON.stringify(payload, null, 2)}`;

  try {
    const clusters = await askClaudeForJson(prompt);
    store.set(CLUSTER_KEY, clusters);
    res.json({ rows, clusters, stats: computeStats(rows) });
  } catch (e) {
    console.error("[failures/cluster]", e.message);
    const status = e.code === "NO_API_KEY" ? 412 : 502;
    res.status(status).json({ error: e.message });
  }
});

function computeStats(rows) {
  const byBank = {};
  rows.forEach((r) => (byBank[r.bank] = (byBank[r.bank] || 0) + 1));
  const topBank = Object.entries(byBank).sort((a, b) => b[1] - a[1])[0] || ["—", 0];
  return {
    total: rows.length,
    uniqueBanks: Object.keys(byBank).length,
    topBank: topBank[0],
    topBankCount: topBank[1],
  };
}

module.exports = router;
