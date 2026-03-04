# Quilam Covenant Dashboard

A Next.js financial monitoring and forecasting application for Raylo's Quilam securitisation facility. Monitors 18 financial covenants against thresholds and forecasts Borrowing Base Level (BBL) using a Monte Carlo simulation engine. No AI/LLM at runtime — all computations are deterministic TypeScript backed by BigQuery.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 (App Router), React 19, TypeScript |
| Data | Google Cloud BigQuery (`@google-cloud/bigquery`) |
| Charts | Recharts |
| Styling | Tailwind CSS 4 |
| Testing | Jest 30 |
| Deployment | Google Cloud Run (Docker, standalone output) |

---

## Project Structure

```
src/
├── app/                    # Next.js App Router pages & API routes
│   ├── page.tsx            # Covenant dashboard (home)
│   ├── analytics/          # Pool analytics (credit quality, eligibility, concentration)
│   ├── bridge/             # BBL waterfall bridge
│   ├── forecast/           # Fan chart & forecast
│   ├── forecast/methodology/ # Model documentation page
│   ├── trends/             # Covenant time-series charts
│   ├── search/             # Agreement-level search
│   ├── data-quality/       # Data quality monitoring
│   └── api/                # API routes (see below)
├── components/             # React components
├── contexts/               # EntityContext (Quilam / Honeybear toggle)
├── hooks/                  # useFetch (90s timeout, stale-while-revalidate)
├── lib/                    # Core business logic
│   ├── bigquery.ts         # All SQL queries (~1,750 lines)
│   ├── forecast.ts         # Monte Carlo engine (~3,000 lines)
│   ├── forecast-types.ts   # TypeScript interfaces for forecast
│   ├── self-correction.ts  # EWMA bias correction from actuals
│   ├── cache.ts            # In-memory LRU TTL cache
│   ├── data-provider.ts    # Mock ↔ BigQuery abstraction
│   ├── covenants.ts        # 18 covenant definitions & status logic
│   ├── compute.ts          # KPI aggregation
│   ├── formatters.ts       # Currency/date formatting
│   ├── retry.ts            # withRetry + formatApiError
│   ├── risk-analytics.ts   # VaR, CVaR, breach probability
│   ├── search-queries.ts   # Agreement search across PPR/Honeybear
│   └── csv.ts              # CSV export helper
├── types/                  # Domain TypeScript interfaces
└── __tests__/              # Jest tests (12 test files)
```

---

## Pages

| Route | Purpose |
|-------|---------|
| `/` | Covenant Dashboard — 18 KPI cards, status badges (BREACH/TIGHT/OK), drilldown modals |
| `/analytics` | Pool Analytics — point-in-time breakdown of the Quilam PPR pool: credit quality (TU/Raylo scores, arrears), eligibility split, concentration (manufacturer, asset category), loan characteristics (term, seasoning). Filterable by population (All / Eligible / Ineligible). Count and OPB views. |
| `/bridge` | Bridge Waterfall — 16 BBL movement lines (originations, amortisation, cancellations, defaults, cures), date range picker |
| `/forecast` | Fan Chart — actual BBL + P10/P25/P50/P75/P90 forecast, reforecast button, component decomposition, variance/backtest table |
| `/forecast/methodology` | Forecast model documentation |
| `/trends` | Time-series charts per covenant (last 90 days) with threshold overlay |
| `/search` | Agreement-level multi-filter search with CSV export |
| `/data-quality` | Data freshness and row counts by table |

---

## API Routes

| Route | TTL | Purpose |
|-------|-----|---------|
| `GET /api/covenants?days=90` | 1h | 18 covenant metrics + KPIs |
| `GET /api/analytics?date1=&population=` | 24h | Pool analytics snapshot (credit quality, eligibility, concentration, loan characteristics); `population=all\|eligible\|ineligible` |
| `GET /api/bridge?date1=&date2=` | 1h | BBL waterfall (max 90-day span) |
| `GET /api/bridge-drilldown?sort=&date1=&date2=` | 1h | Agreements in bridge bucket |
| `GET /api/drilldown?covenant=&date=` | 1h | Agreements subject to covenant rule |
| `GET /api/kpi-listing?kpi=&date=` | 1h | Agreements matching KPI criterion |
| `GET /api/dates` | 1h | Available snapshot dates |
| `GET /api/forecast/run?horizon=60` | 24h | Run Monte Carlo; `&reforecast=true` invalidates cache |
| `GET /api/forecast/training-data?days=500` | 1h | Honeybear decomposition training data |
| `GET /api/forecast/backtest` | fresh | Accuracy vs past forecasts |
| `GET /api/forecast/drilldown?date=&driver=` | 1h | Per-agreement driver contribution |
| `GET /api/search` | 30min | Agreement search (snapshot or movements mode) |
| `GET /api/search-dates` | 30min | Available search dates |
| `GET /api/timeline?agreementNumber=&date1=&date2=` | 1h | Full agreement movement history |
| `GET /api/data-quality?days=90` | 1h | Data quality metrics |

All routes validate date format, clamp ranges, and return structured errors — never leaking stack traces.

---

## Data Sources

### Critical distinction — two BBL figures exist:

| Source | Table | BBL | Use for |
|--------|-------|-----|---------|
| **Quilam PPR** | `raylo-production.finance.quilam_ppr_daily_snapshot` | ~£83M (after advance rates) | **Actuals, covenants, bridge, forecast target** |
| **Honeybear** | `raylo-production.dbt_production.reports_honey_bear_data_tape_snapshot` | ~£95M (full book) | Forecast training data only (driver patterns) |

**Always use Quilam PPR for actual/display values. Never use Honeybear BBL as a covenant or portfolio figure.**

### Bridge Category Logic

The bridge waterfall classifies BBL movements into 16 buckets. Critical rule:

> Non-SME ineligible originations include **both** `for_business_use_flag=0` (mandatory enrolment) **and** `flag=1` (other ineligible). These are not separate buckets — mandatory enrolment is a subset of "other ineligible".

This must match the Excel model exactly. See `BRIDGE_CATEGORY_CASE` in `src/lib/bigquery.ts`.

---

## Forecast Model

### Overview

10,000 Monte Carlo paths simulating daily BBL changes. Pure TypeScript, seeded PRNG for reproducibility.

**Stochastic elements:**
- GBM (geometric Brownian motion) base
- GARCH(1,1) time-varying volatility
- 2-state regime-switching HMM (growth vs contraction)
- Merton jump-diffusion for outlier days
- Correlated drivers via Cholesky decomposition

**Deterministic elements:**
- Per-DOW component predictions: originations, amortisation, cancellations, defaults
- `dayNet = originations − amortisation − cancellations − defaults` (single source of truth — reconciles exactly with the component decomposition UI)
- Monthly seasonality (Honeybear-derived)
- Self-correction EWMA bias adjustments

### Three Forecast Phases

| Phase | Horizon | Method | Ridge λ |
|-------|---------|--------|---------|
| 0 | 0–30 days | Per-DOW/weekend means | — |
| 1 | 30–60 days | 7-feature ridge regression | 1.0 |
| 2 | 60+ days | Full feature ridge regression | 10.0 |

**Current horizon: 60 days** (set in `src/app/forecast/page.tsx`)

### Ridge Regression Features

Intercept, DOW (sin/cos), DOM (sin/cos), month (sin/cos), lag_1/7/28, rolling 7d/28d mean/std, linear_trend, is_weekend, is_month_end/start, prev_BBL.

Recency-weighted exponential decay: `w_i = exp(-0.005 × (n-1-i))`

Winsorized [1–99th percentile] for originations and defaults.

### Quilam Blending Rule

If < 90 days of Quilam PPR data available: skip per-DOW ridge, use per-DOW average directly. Disable book growth feedback. If ≥ 2 Quilam observations per DOW, override Honeybear means with Quilam per-DOW average.

### Self-Correction (EWMA)

Two layers applied each forecast run:

1. **Driver-level (additive):** Per-driver, per-DOW. EWMA α=0.15, min 3 observations. Compares previous forecast snapshot vs actual actuals.
2. **Component-level (multiplicative):** Per-component, per-DOW ratios. Applies from 1st observation.

Snapshots saved to `data/forecast-snapshot.json` (gitignored).

### PRNG Seeds

- `seed=42` — Monte Carlo paths (BBL)
- `seed=7` — Component decomposition noise

### Key Formulas

```
GARCH(1,1): σ²[t] = ω + α·ε²[t-1] + β·σ²[t-1]
  Grid: α ∈ [0.03, 0.24], β ∈ [0.07, 0.84], α+β < 1

HMM: 2 states (growth/contraction), Baum-Welch EM, 20 iterations

Saturday override: base × max(0.3, 1.0 + 0.20·sin + 0.15·cos + ...)
  [10%-trimmed unweighted mean, seasonal variation 0.3× to 1.5×]

Mean reversion blend: α = 1 - 1/(1 + step/90)
  [Saturday forced to 0.85 blend from day 0]
```

---

## 18 Covenants

| Code | Covenant | Threshold | Denominator |
|------|----------|-----------|-------------|
| A | TU Score < 550 | 10% | total_fundable_opb |
| B | TU Score < 570 | 32.5% | total_fundable_opb |
| C | Largest Vendor | 35% | total_fundable_opb |
| E | WA LTV Ratio | 125% | — |
| F | Non-Phone Assets | 50% | total_fundable_opb |
| G | Discounted RV / OPB | 50% | total_fundable_opb |
| H | Exception Receivables | 5% | total_fundable_opb |
| I | Raylo RV Share | 50% | total_discounted_rv |
| J | Qualifying Equipment | 7.5% | total_fundable_opb |
| K | Qual.Eq + TU<600 | 2.5% | total_fundable_opb |
| L | 1-Month Term | 6% | total_fundable_opb |
| M | Console Assets | 20% | total_fundable_opb |
| N | TV Assets | 5% | total_fundable_opb |
| O | SME Receivables | 10% | total_fundable_opb |
| P | SME TU < 585 | 10% | sme_fundable |
| Q | SME TU < 600 | 25% | sme_fundable |
| R | SME TU<600 or >5 Deals | 30% | sme_fundable |
| S | SME > 5 Deals | 10% | sme_fundable |

Status: **BREACH** if actual > threshold · **TIGHT** if within 15% of threshold · **OK** otherwise

---

## Caching

In-memory LRU TTL cache (`src/lib/cache.ts`). Serverless-safe — no background timers.

- Max 500 entries, LRU eviction to 80% capacity
- `CACHE_HEADERS = "private, no-store"` for financial PII
- **Single instance only** — use `--min-instances=1` on Cloud Run to preserve 24h forecast cache

### TTL Schedule

| Data | TTL | Reason |
|------|-----|--------|
| Forecast | 24h | Quilam snapshot lands daily overnight |
| Covenants, dates | 1h | — |
| Drilldowns, search | 30min | — |

Reforecast button passes `?reforecast=true` which calls `invalidateCache()` before re-running.

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `MOCK_MODE` | `true` | `true` = use mock data (no BigQuery), `false` = live |
| `BQ_PROJECT_ID` | `raylo-production` | GCP project for BigQuery queries |
| `BQ_LOCATION` | `EU` | BigQuery dataset location |
| `BQ_MAX_BYTES` | `5000000000` | Max bytes billed per query (5GB) |
| `GOOGLE_APPLICATION_CREDENTIALS` | — | Path to service account JSON (local only; use Workload Identity on Cloud Run) |

---

## Local Development

### Prerequisites

- Node.js 20+
- (Optional) `gcloud` CLI for live BigQuery access

### Setup

```bash
git clone https://github.com/RayloNoCode/Treasury-Dashboard
cd Treasury-Dashboard
npm install
```

### Mock mode (no BigQuery required)

```bash
# .env.local is already set to MOCK_MODE=false — override for local dev:
MOCK_MODE=true npm run dev
```

### Live BigQuery mode

```bash
gcloud auth application-default login
# Ensure .env.local has MOCK_MODE=false and BQ_PROJECT_ID=raylo-production
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Tests

```bash
npm test
npm run test:watch
npm run test:coverage
```

---

## Deployment (Google Cloud Run)

### Docker

The app uses Next.js standalone output (`output: "standalone"` in `next.config.ts`) for a lean ~200MB image.

```bash
docker build -t quilam-dashboard .
docker run -p 3000:3000 -e MOCK_MODE=true quilam-dashboard
```

### Cloud Run via GitHub Integration

1. GCP Console → Cloud Run → **Create Service**
2. Select **"Continuously deploy from a repository"**
3. Connect `RayloNoCode/Treasury-Dashboard`, branch: `main`
4. Build type: **Dockerfile** (auto-detected)
5. Set environment variables:
   - `MOCK_MODE=false`
   - `BQ_PROJECT_ID=raylo-production`
   - `BQ_LOCATION=EU`
   - `BQ_MAX_BYTES=5000000000`
6. Set **Minimum instances = 1** (preserves in-memory forecast cache)
7. Grant the Cloud Run service account these BigQuery IAM roles on `raylo-production`:
   - `roles/bigquery.user`
   - `roles/bigquery.dataViewer`

No `GOOGLE_APPLICATION_CREDENTIALS` needed — Cloud Run uses Workload Identity automatically.

---

## Key Implementation Notes for Claude

These are non-obvious facts that are critical to get right:

1. **Always use Quilam PPR BBL for actuals.** Honeybear `bbl_total` (~£95M) is the full book before advance rates. Quilam PPR BBL (~£83M) is the securitisation-eligible amount. Every displayed figure and covenant uses Quilam.

2. **Bridge category non-SME ineligible:** `for_business_use_flag=0` (mandatory enrolment) is classified the same as `flag=1` (other ineligible) — both are "Non-SME Mandatory/Other Ineligible Originations". Do not split into separate bridge buckets.

3. **Originations in decomposition:** Use `principal_net_total_due` (not `outstanding_principal_net`). Filter on `agreement_started_date >= snapshot_date` only (new agreements, not backfilled).

4. **Forecast seeded PRNG:** seed=42 for MC paths, seed=7 for component noise. These must not change — they ensure reproducible forecasts.

5. **Saturday special case:** Saturday BBL changes use a separate deterministic override (10%-trimmed unweighted mean + seasonal factor), not ridge regression. This prevents the model from learning from batch-processing artefacts.

6. **Self-correction thresholds:** Driver-level EWMA requires ≥3 observations (avoids Saturday noise on first run). Component-level applies from 1st observation.

7. **Phase detection:** The phase is determined by days from today, not by the forecast horizon parameter. A 60-day run will use Phase 0 logic for the first 30 days and Phase 1 for days 30–60.

8. **Cache is single-instance.** There is no Redis or shared cache. If Cloud Run scales to multiple instances, each has its own cache. Set `--min-instances=1` and `--max-instances=1` if strict cache sharing is required (or accept each instance independently queries BigQuery once per 24h).

9. **`useFetch` timeout is 90s** (`src/hooks/useFetch.ts`). The forecast model takes ~30s on a cold BigQuery run. Do not reduce this timeout.

10. **CLAUDE.md** in the repo root contains additional implementation notes on the bridge waterfall SQL and forecast model internals.

11. **Forecast P50 / component decomposition reconciliation:** `deterministicBBL` (which drives the fan chart P50) is computed from `totalOrigGbp − totalAmortGbp − totalCancGbp − totalDefGbp` using the same per-DOW gross flow averages shown in the component decomposition UI. There is no post-hoc calibration step. For any date range `[today, T]`, the sum of component nets equals `deterministicBBL[T] − lastBBL` exactly.

12. **Analytics page population filter:** The `/api/analytics` route accepts `population=all|eligible|ineligible` which appends `AND eligible_receivable_flag = 1/0` to every BigQuery query. Cache keys include the population parameter — do not merge population variants into a single cache entry.

---

## Scripts

```bash
npm run dev          # Start dev server (http://localhost:3000)
npm run build        # Production build
npm run start        # Start production server
npm run lint         # ESLint
npm test             # Jest test suite
npm run test:watch   # Jest watch mode
npm run test:coverage # Coverage report
```
