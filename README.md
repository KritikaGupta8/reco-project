# Reco — Reconciliation & Failure Triage Copilot

An ops copilot for payment teams: reconciles Razorpay settlements against
bank credits and order records, and triages failed transactions by root
cause — using rules for the boring 80% and Claude for the judgment calls.

## Architecture

```
reco/
├── backend/              Express API (Node 18+)
│   ├── server.js         entry point, serves API + static frontend
│   ├── data/
│   │   ├── generate.js   mock settlement/bank/order data + rule-based matcher
│   │   └── store.json    auto-created JSON "database" (gitignored)
│   ├── lib/
│   │   ├── claude.js     server-side Anthropic API wrapper (key never leaves server)
│   │   └── store.js      tiny JSON-file persistence layer
│   ├── routes/
│   │   ├── reconciliation.js   GET/reset/explain endpoints
│   │   └── triage.js           GET/reset/cluster endpoints
│   └── .env.example
└── frontend/
    └── public/            static HTML/CSS/JS, no build step
        ├── index.html
        ├── style.css
        └── app.js          calls the backend over fetch()
```

The Express server serves both the API (`/api/*`) and the static frontend,
so the whole thing runs as one process on one port.

## Why this split

- **Security**: your `ANTHROPIC_API_KEY` lives only in `backend/.env` and is
  never sent to the browser. The frontend calls your own `/api/*` routes;
  only the backend talks to `api.anthropic.com`.
- **Determinism where it counts**: `data/generate.js` resolves clean matches
  and fee deductions with a fixed rule (2% + 18% GST), so you're not paying
  an LLM call — or risking a hallucinated answer — for the 80% of records
  that don't need judgment. Only genuine anomalies go to Claude.
- **Persistence**: `lib/store.js` writes to a flat JSON file so state
  survives a server restart, without pulling in a real database for a demo.
  Swap it for Postgres/Mongo later without touching the routes.

## Setup

```bash
cd backend
npm install
cp .env.example .env
# edit .env and paste your ANTHROPIC_API_KEY (get one at console.anthropic.com)
npm start
```

Then open **http://localhost:4000** — the backend serves the frontend too,
so there's nothing else to run.

For auto-restart on file changes during development:

```bash
npm run dev
```

## API reference

| Method | Route                          | Description                                          |
|--------|---------------------------------|-------------------------------------------------------|
| GET    | `/api/health`                   | Server status + whether an API key is configured      |
| GET    | `/api/reconciliation`           | Current ledger + summary stats                        |
| POST   | `/api/reconciliation/reset`     | Regenerate mock data (simulate a new settlement day)   |
| POST   | `/api/reconciliation/explain`   | Sends unresolved exceptions to Claude, stores answers  |
| GET    | `/api/failures`                 | Failed transaction log + cached clusters (if any)      |
| POST   | `/api/failures/reset`           | Regenerate mock failures, clears cached clusters       |
| POST   | `/api/failures/cluster`         | Sends failures to Claude, returns root-cause clusters  |

All AI routes return **HTTP 412** with a clear error message if
`ANTHROPIC_API_KEY` isn't set — the frontend surfaces this directly instead
of failing silently.

## Swapping in real data

Replace the calls in `data/generate.js` with:
- Razorpay Settlements API / CSV export → `orderAmt`/`settledAmt`
- Bank statement parser (CSV/MT940) → `bankCredit`
- Your order DB → `orderId` ground truth

The matching + AI-explanation logic in `routes/reconciliation.js` doesn't
change — it only cares about the shape `{ orderId, utr, orderAmt,
settledAmt, bankCredit, status, needsAi }`.

## Notes for the hackathon demo

- Click **"New day"** to regenerate mock data live during a demo.
- Click **"Explain mismatches with AI"** / **"Cluster & triage with AI"** to
  trigger real, live Claude calls — this is the actual judge-facing moment,
  not canned output.
- The stamp animation fires after each successful AI pass, as a visual
  "reviewed" confirmation.
