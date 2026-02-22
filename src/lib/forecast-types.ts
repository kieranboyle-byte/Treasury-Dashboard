// ─── Term Buckets ───────────────────────────────────────────────────────────

export type TermBucket = "12m" | "24m" | "36m" | "monthly_rolling" | "monitor";
export const TERM_BUCKETS: TermBucket[] = ["12m", "24m", "36m", "monthly_rolling", "monitor"];

/** Per-term metrics for originations (daily weighted averages). */
export interface TermMetrics {
  aov: number;             // average order value (outstanding_principal_net at origination)
  monthly_payment: number; // original_principal_interest_installment_net
  device_rv: number;       // original_residual_value_amount
  yield_pct: number;       // interest_rate (%)
}

const ZERO_TERM_METRICS: TermMetrics = { aov: 0, monthly_payment: 0, device_rv: 0, yield_pct: 0 };
export { ZERO_TERM_METRICS };

// ─── Training Data (from BQ decomposition or mock) ──────────────────────────

export interface DailyDecompositionRow {
  snapshot_date: string;
  bbl_total: number;

  // ── Originations (per-term + aggregates) ──
  /** Total originations (sum of all terms) */
  originations: number;
  originations_12m: number;
  originations_24m: number;
  originations_36m: number;
  originations_monthly_rolling: number;
  originations_monitor: number;
  /** Backward compat: sum of 12m+24m+36m */
  originations_standard: number;
  /** Legacy — always 0 */
  originations_secondary: number;

  // ── Amortisation (per-term + aggregate) ──
  amortisation: number;
  amortisation_12m: number;
  amortisation_24m: number;
  amortisation_36m: number;
  amortisation_monthly_rolling: number;
  amortisation_monitor: number;

  // ── Cancellations (per-term + aggregate) ──
  cancellations: number;
  cancellations_12m: number;
  cancellations_24m: number;
  cancellations_36m: number;
  cancellations_monthly_rolling: number;
  cancellations_monitor: number;

  // ── Defaults (per-term + aggregate) ──
  defaults: number;
  defaults_12m: number;
  defaults_24m: number;
  defaults_36m: number;
  defaults_monthly_rolling: number;
  defaults_monitor: number;

  // ── Counts ──
  is_weekend: boolean;
  day_of_week: number; // 0=Sun..6=Sat

  origination_count: number;
  origination_count_12m: number;
  origination_count_24m: number;
  origination_count_36m: number;
  origination_count_monthly_rolling: number;
  origination_count_monitor: number;
  /** Backward compat: sum of 12m+24m+36m */
  origination_count_standard: number;
  origination_count_secondary: number;

  cancellation_count: number;
  cancellation_count_12m: number;
  cancellation_count_24m: number;
  cancellation_count_36m: number;
  cancellation_count_monthly_rolling: number;
  cancellation_count_monitor: number;

  /** Net default count: new defaults minus cures on this day (can be negative) */
  default_count: number;
  default_count_12m: number;
  default_count_24m: number;
  default_count_36m: number;
  default_count_monthly_rolling: number;
  default_count_monitor: number;

  // ── Per-term origination metrics (daily weighted averages) ──
  term_metrics_12m: TermMetrics;
  term_metrics_24m: TermMetrics;
  term_metrics_36m: TermMetrics;
  term_metrics_monthly_rolling: TermMetrics;
  term_metrics_monitor: TermMetrics;
}

// ─── Driver Configuration ────────────────────────────────────────────────────

export type DriverName =
  | `originations_${TermBucket}`
  | `amortisation_${TermBucket}`
  | `cancellations_${TermBucket}`
  | `defaults_${TermBucket}`;

export type ModelPhase = 0 | 1 | 2;

export interface DriverConfig {
  name: DriverName;
  modelType: "level" | "rate";
  transform: "none" | "log1p";
  winsorize: [number, number] | null;
}

/** All 20 drivers: 4 movement types × 5 term buckets. */
export const DRIVER_CONFIGS: DriverConfig[] = [
  // Originations — rate drivers, winsorized
  { name: "originations_12m", modelType: "rate", transform: "none", winsorize: [1, 99] },
  { name: "originations_24m", modelType: "rate", transform: "none", winsorize: [1, 99] },
  { name: "originations_36m", modelType: "rate", transform: "none", winsorize: [1, 99] },
  { name: "originations_monthly_rolling", modelType: "rate", transform: "none", winsorize: [1, 99] },
  { name: "originations_monitor", modelType: "rate", transform: "none", winsorize: [1, 99] },
  // Amortisation — rate drivers
  { name: "amortisation_12m", modelType: "rate", transform: "none", winsorize: null },
  { name: "amortisation_24m", modelType: "rate", transform: "none", winsorize: null },
  { name: "amortisation_36m", modelType: "rate", transform: "none", winsorize: null },
  { name: "amortisation_monthly_rolling", modelType: "rate", transform: "none", winsorize: null },
  { name: "amortisation_monitor", modelType: "rate", transform: "none", winsorize: null },
  // Cancellations — rate drivers
  { name: "cancellations_12m", modelType: "rate", transform: "none", winsorize: null },
  { name: "cancellations_24m", modelType: "rate", transform: "none", winsorize: null },
  { name: "cancellations_36m", modelType: "rate", transform: "none", winsorize: null },
  { name: "cancellations_monthly_rolling", modelType: "rate", transform: "none", winsorize: null },
  { name: "cancellations_monitor", modelType: "rate", transform: "none", winsorize: null },
  // Defaults — level drivers, winsorized
  { name: "defaults_12m", modelType: "level", transform: "none", winsorize: [1, 99] },
  { name: "defaults_24m", modelType: "level", transform: "none", winsorize: [1, 99] },
  { name: "defaults_36m", modelType: "level", transform: "none", winsorize: [1, 99] },
  { name: "defaults_monthly_rolling", modelType: "level", transform: "none", winsorize: [1, 99] },
  { name: "defaults_monitor", modelType: "level", transform: "none", winsorize: [1, 99] },
];

// ─── Feature Vector ──────────────────────────────────────────────────────────

export interface FeatureRow {
  date: string;
  target: number;
  features: Record<string, number>;
}

// ─── Fitted Driver ───────────────────────────────────────────────────────────

export interface FittedDriver {
  driver: DriverConfig;
  coefficients: Record<string, number>;
  rSquared: number;
  residuals: number[];
  residualMean: number;
  residualStd: number;
  meanPrediction: number;
  weekdayMean: number;
  weekendMean: number;
  /** Last 28 raw (pre-transform) target values from training — seeds forecast lag features */
  trailingValues: number[];
  /** Per-day-of-week means from training data — anchors lag features during forecast */
  dowMeans: Record<number, number>;
  /** Unweighted per-day-of-week means — simple average without recency weighting.
   *  Used for weekend overrides where recency weighting inflates predictions. */
  dowMeansRaw: Record<number, number>;
}

// ─── Forecast Output ─────────────────────────────────────────────────────────

export interface ForecastPoint {
  date: string;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
}

export interface ComponentForecast {
  driver: DriverName;
  meanDaily: number;
  weekdayMean: number;
  weekendMean: number;
  modelType: "level" | "rate";
}

/** Per-day deterministic driver predictions from the Monte Carlo engine. */
export interface DailyDriverPrediction {
  date: string;

  // ── Originations (per-term + aggregates) ──
  /** Total originations in GBP (sum of all terms). */
  originations: number;
  originations_12m: number;
  originations_24m: number;
  originations_36m: number;
  originations_monthly_rolling: number;
  originations_monitor: number;
  /** Backward compat: sum of 12m+24m+36m */
  originations_standard: number;
  originations_secondary: number;

  // ── Amortisation (per-term + aggregate) ──
  amortisation: number;
  amortisation_12m: number;
  amortisation_24m: number;
  amortisation_36m: number;
  amortisation_monthly_rolling: number;
  amortisation_monitor: number;

  // ── Cancellations (per-term + aggregate) ──
  cancellations: number;
  cancellations_12m: number;
  cancellations_24m: number;
  cancellations_36m: number;
  cancellations_monthly_rolling: number;
  cancellations_monitor: number;

  // ── Defaults (per-term + aggregate) ──
  defaults: number;
  defaults_12m: number;
  defaults_24m: number;
  defaults_36m: number;
  defaults_monthly_rolling: number;
  defaults_monitor: number;

  /** Deterministic BBL after this day's movements. */
  bbl: number;

  // ── Counts ──
  origination_count: number;
  origination_count_12m: number;
  origination_count_24m: number;
  origination_count_36m: number;
  origination_count_monthly_rolling: number;
  origination_count_monitor: number;
  origination_count_standard: number;
  origination_count_secondary: number;

  cancellation_count: number;
  cancellation_count_12m: number;
  cancellation_count_24m: number;
  cancellation_count_36m: number;
  cancellation_count_monthly_rolling: number;
  cancellation_count_monitor: number;

  default_count: number;
  default_count_12m: number;
  default_count_24m: number;
  default_count_36m: number;
  default_count_monthly_rolling: number;
  default_count_monitor: number;

  /** Implied average order value: originations £ / origination_count. */
  origination_aov: number;

  // ── Per-term origination metrics ──
  term_metrics_12m: TermMetrics;
  term_metrics_24m: TermMetrics;
  term_metrics_36m: TermMetrics;
  term_metrics_monthly_rolling: TermMetrics;
  term_metrics_monitor: TermMetrics;
}

export interface ForecastDiagnostics {
  phase: ModelPhase;
  trainingDays: number;
  lastRetrained: string;
  blockLength: number;
  paths: number;
  coefficients: Record<DriverName, Record<string, number>>;
  rSquared: Record<DriverName, number>;
  residualStats: Record<
    DriverName,
    { mean: number; stddev: number; skewness: number }
  >;
  /** Regime-switching HMM parameters (populated in Phase 2+). */
  regime?: {
    currentRegimeProb: number;
    transitionMatrix: number[][];
    drifts: number[];
    vols: number[];
  };
  /** Jump-diffusion (Merton) parameters. */
  jump?: {
    lambda: number;
    muJ: number;
    sigmaJ: number;
    outlierCount: number;
  };
  /** Driver correlation matrix (flattened upper triangle for 20×20). */
  correlationSample?: { driver1: string; driver2: string; corr: number }[];
  /** GARCH(1,1) fitted parameters. */
  garch?: {
    alpha: number;
    beta: number;
    omega: number;
    unconditionalVol: number;
    lastVol: number;
  };
  /** Honeybear training data days (distinct from quilamBblDays). */
  honeybearTrainingDays?: number;
  /** Monthly seasonality multipliers (0-indexed month → multiplier). */
  monthlySeasonality?: Record<number, number>;
  /** Origination monthly growth rate (compounding). */
  monthlyGrowthRate?: number;
  /** Origination-to-net ratio for growth amplification. */
  origToNetRatio?: number;
  /** Per-DOW adjusted net BBL change used for deterministic trajectory. */
  adjustedNetByDow?: Record<number, number>;
}

export interface ForecastResult {
  actual: { date: string; bbl: number }[];
  forecast: ForecastPoint[];
  components: ComponentForecast[];
  /** Per-day deterministic driver predictions for the forecast horizon. */
  dailyDriverPredictions?: DailyDriverPrediction[];
  diagnostics: ForecastDiagnostics;
  forecastVersion: string;
  /** Forecast vs actuals comparison for overlapping dates. */
  forecastAccuracy?: ForecastAccuracyRow[];
  /** Self-correction metadata (populated after ≥2 forecasts). */
  selfCorrection?: {
    correctionsApplied: number;
    totalObservations: number;
    avgCorrectionMagnitude: number;
    lastCorrectionDate: string;
  };
}

// ─── Variance / Backtest ─────────────────────────────────────────────────────

export interface VarianceRow {
  date: string;
  actual: number;
  p50: number;
  varianceGbp: number;
  variancePct: number;
  withinP10P90: boolean;
  withinP25P75: boolean;
}

export interface BacktestMetrics {
  mae: number;
  mape: number;
  directionalAccuracy: number;
  coverageP10P90: number;
  coverageP25P75: number;
  biggestMiss: { date: string; amount: number } | null;
  overlapDays: number;
}

export interface BacktestResult {
  metrics: BacktestMetrics | null;
  variance: VarianceRow[];
}

// ─── Threshold ───────────────────────────────────────────────────────────────

export interface ThresholdBreachProbability {
  horizon: number;
  probability: number;
}

// ─── Reforecast Variance ─────────────────────────────────────────────────────

export interface ReforecastVarianceRow {
  date: string;
  actual: number | null;
  oldForecastP50: number;
  newForecastP50: number;
  deltaGbp: number;
  deltaPct: number;
}

// ─── Self-Correction Types ──────────────────────────────────────────────────

export interface ForecastSnapshot {
  forecastVersion: string;
  generatedAt: string;
  startDate: string;
  predictions: Record<string, DailyDriverPrediction>;
}

export interface DriverDowError {
  driver: DriverName;
  dow: number;             // 0=Sun..6=Sat
  forecastedValue: number;
  actualValue: number;
  error: number;           // actual - forecast
  errorPct: number;        // error / |forecast|
}

export interface BiasCorrection {
  driver: DriverName;
  dow: number;
  /** Exponentially-weighted moving average of errors */
  ewmaError: number;
  /** Number of observations that fed into this correction */
  observationCount: number;
  lastUpdated: string;
}

export interface CorrectionState {
  version: number;
  lastForecastVersion: string;
  corrections: BiasCorrection[];
  /** Per-component, per-DOW multiplicative ratio corrections for the decomposition display */
  componentRatios: ComponentRatioCorrection[];
  history: {
    date: string;
    errors: DriverDowError[];
  }[];
}

export type DecompositionComponent = "originations" | "amortisation" | "cancellations" | "defaults";

export interface ComponentRatioCorrection {
  component: DecompositionComponent;
  dow: number;              // 0=Sun..6=Sat
  /** EWMA of (actual_total / predicted_total). 1.0 = no correction */
  ewmaRatio: number;
  /** Number of observations that fed into this ratio */
  observationCount: number;
  lastUpdated: string;
}

export interface ForecastAccuracyRow {
  date: string;
  predicted: {
    originations: number;
    amortisation: number;
    cancellations: number;
    defaults: number;
    bbl: number;
  };
  actual: {
    originations: number;
    amortisation: number;
    cancellations: number;
    defaults: number;
    bbl: number;
  };
}

// ─── API Response Types ──────────────────────────────────────────────────────

export interface ForecastRunResponse {
  forecast: ForecastResult;
  backtest: BacktestResult | null;
  previousForecast?: ForecastPoint[];
  reforecastVariance?: ReforecastVarianceRow[];
  trainingData?: DailyDecompositionRow[];
  /** Self-correction state summary for UI indicators */
  correctionSummary?: {
    correctionsApplied: number;
    version: number;
    historyDays: number;
  };
}

export interface ForecastTrainingDataResponse {
  rows: DailyDecompositionRow[];
  latestDate: string;
}
