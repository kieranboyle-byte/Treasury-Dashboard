# Quilam Covenant Dashboard

Financial covenant monitoring and BBL forecasting dashboard for Raylo's securitisation facility.

## Tech Stack

Next.js 16 (App Router), React 19, TypeScript (strict), Recharts, Tailwind CSS 4, Google Cloud BigQuery.

## Architecture

```
Browser → Next.js API routes → BigQuery (raylo-production)
                              ↓
                        In-memory cache (LRU, 500 max entries)
```

No LLM/AI at runtime — all figures come directly from BigQuery or deterministic TypeScript computation.

## Data Sources

Two BigQuery tables feed the dashboard:

| Table | Alias | Era | Usage |
|-------|-------|-----|-------|
| `finance.quilam_ppr_daily_snapshot` | PPR | Current | Bridge, covenants, search, forecast actuals (BBL) |
| `dbt_production.reports_honey_bear_data_tape_snapshot` | Honeybear/HB | Historical | Forecast training (components, decomposition) |

**Key distinction**: Honeybear `bbl_total` = `outstanding_principal_net` (~£95M, full book). Quilam PPR BBL = `bbl_ret + bbl_ac` (~£83M, after advance rates). Always use Quilam PPR for actual BBL values.

## Bridge Classification

The bridge waterfall (`BRIDGE_CATEGORY_CASE` in `bigquery.ts`) must mirror the Excel model exactly. Key rules:

- **Originations**: `agreement_started_date >= @date1` (not backfilled agreements)
- **Origination valuation**: `principal_net_total_due` (not `outstanding_principal_net`)
- **Non-SME Mandatory Enrolment**: `non_enrolment_exclusion_flag = 0` (flag=0 = subject to mandatory enrolment)
- **Other Ineligible** (row 9): Includes ALL non-SME ineligible originations (both flag=0 and flag=1). **Non-SME Mandatory Enrolment** (row 10) is a subset of row 9, not a separate bucket
- **Cures**: `advance_rate increased AND settled_date IS NULL AND existing agreement` (0→1, 0→0.1, 0.1→1)

## Forecast Model

Pure TypeScript Monte Carlo simulation in `forecast.ts`:

- 10,000 paths with GBM + GARCH(1,1) + 2-state HMM + Merton jump diffusion
- Trains on Honeybear decomposition data, forecasts Quilam BBL
- Pass 2: component decomposition with Poisson count noise + log-normal GBP noise (seeded PRNG, seed=7)
- Pass 3: stochastic BBL simulation (seeded PRNG, seed=42)
- Self-correction via EWMA bias from previous forecast snapshot (`self-correction.ts`)

Per-DOW component averages are overridden with Quilam decomposition when ≥2 observations per DOW.

## Covenants

18 covenants (A–S) defined in `covenants.ts`. Key ones:
- **Covenant E**: WA LTV Ratio (`e_pct`), threshold 125% Max
- **Covenant I**: Raylo RV Share (`i_pct`), threshold 50% Max, denominator `total_discounted_rv`

## Caching

- In-memory `Map<string, CacheEntry>` — single-instance only
- Forecast run: **24 hours** (snapshot lands daily overnight; reforecast button invalidates)
- Covenants/dates: 1 hour
- Drilldowns/search: 30 minutes
- Cloud Run: use `minInstances: 1` to avoid multi-instance cache misses

## Key Files

### Core Logic (`src/lib/`)
| File | Purpose |
|------|---------|
| `bigquery.ts` | All SQL queries, bridge classification CASE, decomposition queries |
| `forecast.ts` | Monte Carlo engine, ridge regression, component decomposition |
| `forecast-types.ts` | TypeScript interfaces (DailyDriverPrediction, ForecastResult, etc.) |
| `self-correction.ts` | EWMA bias correction from previous forecast vs actuals |
| `covenants.ts` | Covenant definitions, thresholds, status logic |
| `compute.ts` | KPI calculations from covenant snapshots |
| `cache.ts` | In-memory LRU cache with TTL |
| `search-queries.ts` | Search queries across PPR/HB with date era switching |
| `data-provider.ts` | Abstraction layer switching between mock and BigQuery |
| `risk-analytics.ts` | VaR, CVaR, covenant breach probability |

### API Routes (`src/app/api/`)
| Route | Cache TTL | Notes |
|-------|-----------|-------|
| `/api/covenants?days=90` | 1 hour | Covenant snapshots |
| `/api/bridge?date1=&date2=` | 1 hour | Max 90-day span |
| `/api/forecast/run?horizon=150` | 24 hours | Reforecast invalidates cache |
| `/api/forecast/training-data` | 1 hour | Honeybear decomposition |
| `/api/forecast/drilldown?date=` | 1 hour | Per-agreement decomposition |
| `/api/search` | 30 min | Snapshot or movements mode |
| `/api/drilldown` | 30 min | Covenant drilldown |

### Pages (`src/app/`)
| Route | Purpose |
|-------|---------|
| `/` | Covenant dashboard with KPI cards |
| `/bridge` | BBL movement waterfall |
| `/forecast` | Fan chart, component decomposition, accuracy |
| `/trends` | Covenant time-series charts |
| `/search` | Agreement-level search |
| `/data-quality` | Data quality monitoring |

## Environment Variables

```
MOCK_MODE=false
BQ_PROJECT_ID=raylo-production
BQ_LOCATION=EU
BQ_MAX_BYTES=5000000000
```

## Conventions

- All API routes validate inputs (date format regex, semantic date checks, range clamping)
- Error responses never leak stack traces to clients
- Bridge logic must match the Excel model — verify against Excel formulas before changing
- `formatApiError()` for structured error logging (3 forecast routes still use bare `console.error`)
- Originations in decomposition queries use `principal_net_total_due` and filter on `agreement_started_date >= prev_snapshot_date`
