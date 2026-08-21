// Mock data generation + rule-based reconciliation logic.
// In production this file would be replaced by real Razorpay settlement
// pulls, a bank statement parser, and your order DB — the matching engine
// below is written to work the same way regardless of data source.

const BANKS = ["HDFC", "ICICI", "SBI", "Axis", "Kotak", "Yes Bank"];
const METHODS = ["UPI", "Card", "Netbanking", "Wallet"];
const ERROR_CODES = [
  { code: "BAD_REQUEST_ERROR", desc: "invalid VPA" },
  { code: "GATEWAY_ERROR", desc: "bank gateway timeout" },
  { code: "GATEWAY_ERROR", desc: "issuer declined" },
  { code: "SERVER_ERROR", desc: "upstream 5xx" },
  { code: "BAD_REQUEST_ERROR", desc: "insufficient funds" },
  { code: "GATEWAY_ERROR", desc: "OTP timeout" },
];

function pad(n, w) {
  return String(n).padStart(w, "0");
}
function rand(a, b) {
  return a + Math.random() * (b - a);
}
function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Generates three "source of truth" datasets — Razorpay settlement,
 * bank credit statement, and internal order ledger — with deliberate
 * discrepancies planted in some rows, then runs a rule-based matcher
 * over them. Anything the rules can't confidently explain is marked
 * needsAi: true for the LLM step.
 */
function generateReconciliation(n = 28) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    const orderId = "ORD-" + pad(4000 + i, 5);
    const utr = "UTR" + pad(100000 + i * 7, 8);
    const base = Math.round(rand(300, 18000));

    let orderAmt = base;
    let settledAmt = base;
    let bankCredit = base;
    let status = "matched";
    let explanation = "Amounts match across all three sources.";
    let needsAi = false;
    let resolvedBy = "rule";

    const roll = Math.random();
    if (roll < 0.55) {
      // clean match — nothing to do
    } else if (roll < 0.75) {
      // fee deduction — resolvable by a fixed rule (2% + 18% GST on the fee)
      const fee = round2(base * 0.02);
      const gst = round2(fee * 0.18);
      settledAmt = round2(base - fee - gst);
      bankCredit = settledAmt;
      status = "fee";
      explanation = `Auto-resolved by rule: Razorpay fee ₹${fee} + GST ₹${gst} deducted before settlement.`;
    } else if (roll < 0.88) {
      // genuine drift — rules can't tell why, needs AI judgment
      const drift = Math.round(rand(15, 900));
      settledAmt = base - drift;
      bankCredit = base - drift + Math.round(rand(-40, 40));
      status = "mismatch";
      explanation = null;
      needsAi = true;
      resolvedBy = null;
    } else {
      // missing credit or duplicate credit
      if (Math.random() < 0.5) {
        bankCredit = 0;
        status = "missing";
      } else {
        bankCredit = base * 2;
        status = "mismatch";
      }
      explanation = null;
      needsAi = true;
      resolvedBy = null;
    }

    rows.push({
      id: orderId,
      orderId,
      utr,
      orderAmt,
      settledAmt,
      bankCredit,
      status,
      explanation,
      needsAi,
      resolvedBy,
    });
  }
  return rows;
}

function generateFailures(n = 22) {
  const rows = [];
  const now = Date.now();
  for (let i = 0; i < n; i++) {
    const err = pick(ERROR_CODES);
    const bank = pick(BANKS);
    const method =
      err.desc.includes("VPA") || err.desc.includes("OTP") ? "UPI" : pick(METHODS);
    const amount = Math.round(rand(150, 25000));
    const minsAgo = Math.round(rand(2, 340));
    rows.push({
      id: "TXN-" + pad(78000 + i * 3, 6),
      bank,
      method,
      amount,
      errorCode: err.code,
      errorDesc: err.desc,
      minsAgo,
      timestamp: new Date(now - minsAgo * 60000).toISOString(),
    });
  }
  // Seed a realistic bank-side spike: several HDFC UPI gateway timeouts
  // clustered in the last 40 minutes.
  for (let i = 0; i < 5; i++) {
    const minsAgo = Math.round(rand(2, 40));
    rows.push({
      id: "TXN-" + pad(78900 + i, 6),
      bank: "HDFC",
      method: "UPI",
      amount: Math.round(rand(200, 4000)),
      errorCode: "GATEWAY_ERROR",
      errorDesc: "bank gateway timeout",
      minsAgo,
      timestamp: new Date(now - minsAgo * 60000).toISOString(),
    });
  }
  return rows.sort((a, b) => a.minsAgo - b.minsAgo);
}

module.exports = { generateReconciliation, generateFailures };
