const express = require("express");
const { generateReconciliation } = require("../data/generate");
const { askClaudeForJson } = require("../lib/claude");
const store = require("../lib/store");

const router = express.Router();
const KEY = "reconciliation";

function ensureSeeded() {
  let rows = store.get(KEY);
  if (!rows) {
    rows = generateReconciliation();
    store.set(KEY, rows);
  }
  return rows;
}

// GET /api/reconciliation — current ledger + summary stats
router.get("/", (req, res) => {
  const rows = ensureSeeded();
  res.json({ rows, stats: computeStats(rows) });
});

// POST /api/reconciliation/reset — regenerate mock data (new "day")
router.post("/reset", (req, res) => {
  const rows = generateReconciliation();
  store.set(KEY, rows);
  res.json({ rows, stats: computeStats(rows) });
});

// POST /api/reconciliation/explain — sends unresolved exceptions to Claude,
// stores the returned explanations, and returns the updated ledger.
router.post("/explain", async (req, res) => {
  const rows = ensureSeeded();
  const targets = rows.filter((r) => r.needsAi && !r.explanation);

  if (targets.length === 0) {
    return res.json({ rows, stats: computeStats(rows), explained: 0 });
  }

  const payload = targets.map((r) => ({
    orderId: r.orderId,
    orderAmt: r.orderAmt,
    settledAmt: r.settledAmt,
    bankCredit: r.bankCredit,
    status: r.status,
  }));

  const prompt = `You are a payments reconciliation analyst. For each transaction below, write ONE short plain-English explanation (max 18 words) of the most likely reason for the discrepancy between order amount, settled amount, and bank credit. Consider causes like: partial refund, duplicate bank credit, delayed settlement, currency rounding, chargeback hold, or genuine processing error. Be specific and concrete, not generic.

Respond with ONLY a JSON array, no preamble, no markdown fences, in this exact shape:
[{"orderId":"ORD-00001","explanation":"..."}]

Transactions:
${JSON.stringify(payload, null, 2)}`;

  try {
    const parsed = await askClaudeForJson(prompt);
    const map = {};
    (Array.isArray(parsed) ? parsed : []).forEach((p) => {
      if (p && p.orderId) map[p.orderId] = p.explanation;
    });

    const updated = rows.map((r) => {
      if (map[r.orderId]) {
        return { ...r, explanation: map[r.orderId], resolvedBy: "ai" };
      }
      return r;
    });
    store.set(KEY, updated);
    res.json({ rows: updated, stats: computeStats(updated), explained: Object.keys(map).length });
  } catch (e) {
    console.error("[reconciliation/explain]", e.message);
    const status = e.code === "NO_API_KEY" ? 412 : 502;
    res.status(status).json({ error: e.message });
  }
});

function computeStats(rows) {
  return {
    total: rows.length,
    matched: rows.filter((r) => r.status === "matched").length,
    feeAdjusted: rows.filter((r) => r.status === "fee").length,
    exceptions: rows.filter((r) => r.needsAi).length,
    explained: rows.filter((r) => r.needsAi && r.explanation).length,
  };
}

module.exports = router;
