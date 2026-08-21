require("dotenv").config();
const path = require("path");
const express = require("express");
const cors = require("cors");

const reconciliationRoutes = require("./routes/reconciliation");
const triageRoutes = require("./routes/triage");

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

// --- API routes ---
app.use("/api/reconciliation", reconciliationRoutes);
app.use("/api/failures", triageRoutes);

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    hasApiKey: Boolean(process.env.ANTHROPIC_API_KEY),
    model: process.env.CLAUDE_MODEL || "claude-sonnet-4-6",
  });
});

// --- Serve the frontend (static build lives in ../frontend/public) ---
const FRONTEND_DIR = path.join(__dirname, "..", "frontend", "public");
app.use(express.static(FRONTEND_DIR));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api")) return next();
  res.sendFile(path.join(FRONTEND_DIR, "index.html"));
});

// --- Error handler ---
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`Reco API listening on http://localhost:${PORT}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn(
      "⚠️  ANTHROPIC_API_KEY not set — AI endpoints will return 412 until you add it to backend/.env"
    );
  }
});
