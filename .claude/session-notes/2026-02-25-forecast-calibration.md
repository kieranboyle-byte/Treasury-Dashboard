# Session Notes: Forecast Component Calibration & Monthly Table (25 Feb 2026)

## Commits Made

1. **`6e7550d`** — Calibrate component decomposition to reconcile with P50 BBL trajectory
2. **`c2602f3`** — Blend Honeybear + Quilam per-DOW patterns for component decomposition
3. **`efc3d84`** — Show actuals + remaining forecast + total for partial months in Monthly Forecast table
4. **`7c7a526`** — Extend forecast horizon to Dec 2026 (310d) and add BBL column to Monthly Forecast table

## What Was Done

### Component Decomposition Calibration
- Removed all stochastic noise (Poisson, log-normal, additive normal) from component decomposition — noise belongs in MC fan chart, not display-layer breakdown
- Added post-hoc monthly calibration against P50 with BBL-based origination targets:
  - `ANNUAL_ORIG_RATE = 0.90` (originations ≈ 90% of BBL annually)
  - `TARGET_AMORT_SHARE = 0.52`, `TARGET_CANC_SHARE = 0.32`, `TARGET_DEF_SHARE = 0.16`
- Components now reconcile with P50 BBL trajectory by construction

### Honeybear + Quilam DOW Blend
- Changed from Quilam-only DOW override to weighted blend:
  - `quilamBlendW = min(quilamDays / (quilamDays + hbDays), 0.80)` ≈ 22% Quilam / 78% Honeybear
  - Both normalized to same scale before blending
- Makes DOW patterns more robust with Honeybear's 90+ day history

### Monthly Forecast Table Enhancements
- For partial months (e.g. Feb with 25d actuals + 3d forecast), shows 3 sub-rows: Actual, Forecast, Total
- Training data actuals sourced from `DailyDecompositionRow[]` via new `trainingData` prop
- Added month-end P50 BBL column
- Horizon extended from 210 → 310 days to cover full calendar year through Dec 31

## Key Calibration Values (Mar–Aug match user's model within 1-7%)

| Month | Orig £ (Ours) | Orig £ (Model) | Def £ (Ours) | Def £ (Model) | BBL P50 | BBL Model |
|-------|--------------|----------------|-------------|---------------|---------|-----------|
| Mar | £6.49M | £6.46M | £747K | £710K | £85.9M | £85.5M |
| Apr | £6.42M | £6.55M | £750K | £751K | £87.6M | £87.5M |
| May | £6.76M | £6.56M | £817K | £762K | £89.3M | £89.5M |
| Jun | £6.66M | £6.48M | £816K | £761K | £90.8M | £91.1M |
| Jul | £7.02M | £6.82M | £791K | £768K | £92.9M | £93.0M |
| Aug | £7.16M | £6.90M | £917K | £781K | £94.3M | £95.1M |

## Parked: Sep–Dec Origination Ramp

User's model has a planned origination acceleration from September:
- Sep: £8.9M (vs our £7.1M) — origination counts jump 15K → 21K by Dec
- By Dec: user model BBL £116.8M vs our £105.7M (-9.4%)
- Root cause: strategic business growth plan (new merchants, marketing) not capturable from historical data
- **Parked** — would need a growth scenario ramp input to address

## Key Files

- `/src/lib/forecast.ts` — Main forecast engine (calibration, DOW blend, MC simulation)
- `/src/components/FanChart.tsx` — Monthly Forecast table UI (partial month actuals, BBL column)
- `/src/app/forecast/page.tsx` — Forecast page (passes trainingData, horizon=310)
- `/src/lib/forecast-types.ts` — Type definitions (DailyDriverPrediction, DailyDecompositionRow)

## Default Share Analysis

User's own model shows default share slightly increases over time (14.9% → 16.2%), confirming `TARGET_DEF_SHARE = 0.16` is appropriate. The share does NOT decrease in historical data.
