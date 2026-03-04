import {
  DailyDecompositionRow,
  DailyDriverPrediction,
  DriverConfig,
  DriverName,
  DRIVER_CONFIGS,
  FeatureRow,
  FittedDriver,
  ForecastPoint,
  ForecastResult,
  ComponentForecast,
  ForecastDiagnostics,
  ModelPhase,
  BacktestResult,
  BacktestMetrics,
  VarianceRow,
  ThresholdBreachProbability,
  TermMetrics,
  TERM_BUCKETS,
  TermBucket,
  ZERO_TERM_METRICS,
  BiasCorrection,
  ComponentRatioCorrection,
  ForecastAccuracyRow,
} from "./forecast-types";

import {
  runSelfCorrection,
  saveForecastSnapshot,
  buildForecastSnapshot,
  getCorrectionForDriverDow,
  getComponentRatio,
} from "./self-correction";

// ─── Linear Algebra Helpers ──────────────────────────────────────────────────

export function dot(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`dot: dimension mismatch (${a.length} vs ${b.length})`);
  }
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function transpose(A: number[][]): number[][] {
  const m = A.length;
  const n = A[0].length;
  const T: number[][] = Array.from({ length: n }, () => new Array(m));
  for (let i = 0; i < m; i++)
    for (let j = 0; j < n; j++) T[j][i] = A[i][j];
  return T;
}

export function matMul(A: number[][], B: number[][]): number[][] {
  const m = A.length;
  const n = B[0].length;
  const k = B.length;
  const C: number[][] = Array.from({ length: m }, () => new Array(n).fill(0));
  for (let i = 0; i < m; i++)
    for (let j = 0; j < n; j++)
      for (let l = 0; l < k; l++) C[i][j] += A[i][l] * B[l][j];
  return C;
}

export function choleskyDecompose(A: number[][]): number[][] {
  const n = A.length;
  const L: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = 0;
      for (let k = 0; k < j; k++) sum += L[i][k] * L[j][k];
      if (i === j) {
        const val = A[i][i] - sum;
        L[i][j] = Math.sqrt(Math.max(val, 1e-12));
      } else {
        L[i][j] = (A[i][j] - sum) / L[j][j];
      }
    }
  }
  return L;
}

export function forwardSolve(L: number[][], b: number[]): number[] {
  const n = b.length;
  const x = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = 0; j < i; j++) sum += L[i][j] * x[j];
    x[i] = (b[i] - sum) / L[i][i];
  }
  return x;
}

export function backwardSolve(U: number[][], b: number[]): number[] {
  const n = b.length;
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = 0;
    for (let j = i + 1; j < n; j++) sum += U[i][j] * x[j];
    x[i] = (b[i] - sum) / U[i][i];
  }
  return x;
}

/** Replace NaN/Infinity with 0 in-place. */
function sanitise(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

/**
 * Ridge regression: solve (X'WX + λI)β = X'Wy
 * Returns coefficients and R².
 */
export function ridgeRegression(
  X: number[][],
  y: number[],
  w: number[],
  lambda: number
): { coefficients: number[]; rSquared: number } {
  const n = X.length;
  if (n === 0) return { coefficients: [], rSquared: 0 };
  const p = X[0].length;

  // Clone inputs to avoid mutating the caller's arrays
  const ys = y.map(sanitise);
  const ws = w.map(sanitise);
  const Xs = X.map(row => row.map(sanitise));

  // Build weighted X and y
  const sqrtW = ws.map(Math.sqrt);
  const Xw = Xs.map((row, i) => row.map((v) => v * sqrtW[i]));
  const yw = ys.map((v, i) => v * sqrtW[i]);

  // XtWX + λI
  const XtX: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < p; i++)
    for (let j = 0; j < p; j++)
      for (let k = 0; k < n; k++) XtX[i][j] += Xw[k][i] * Xw[k][j];
  for (let i = 0; i < p; i++) XtX[i][i] += lambda;

  // Xty
  const Xty: number[] = new Array(p).fill(0);
  for (let i = 0; i < p; i++)
    for (let k = 0; k < n; k++) Xty[i] += Xw[k][i] * yw[k];

  // Solve via Cholesky
  const L = choleskyDecompose(XtX);
  const z = forwardSolve(L, Xty);
  const Lt = transpose(L);
  const coefficients = backwardSolve(Lt, z);

  // Compute R²
  const yHat = Xs.map((row) => dot(row, coefficients));
  const wSum = ws.reduce((a, b) => a + b, 0);
  const yMeanW = ys.reduce((s, v, i) => s + v * ws[i], 0) / wSum;
  const ssTot = ys.reduce((s, v, i) => s + ws[i] * (v - yMeanW) ** 2, 0);
  const ssRes = ys.reduce((s, v, i) => s + ws[i] * (v - yHat[i]) ** 2, 0);
  const rSquared = ssTot > 0 ? 1 - ssRes / ssTot : 0;

  return { coefficients, rSquared };
}

// ─── Seeded PRNG (Mulberry32) ────────────────────────────────────────────────

export function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Winsorization ───────────────────────────────────────────────────────────

export function winsorize(
  values: number[],
  lower: number,
  upper: number
): number[] {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const lo = sorted[Math.floor((n * lower) / 100)] ?? sorted[0];
  const hi = sorted[Math.min(Math.ceil((n * upper) / 100), n) - 1] ?? sorted[n - 1];
  return values.map((v) => Math.max(lo, Math.min(hi, v)));
}

// ─── Phase Detection ─────────────────────────────────────────────────────────

export function detectPhase(trainingDays: number): ModelPhase {
  if (trainingDays < 30) return 0;
  if (trainingDays < 60) return 1;
  return 2;
}

// ─── Feature Engineering ─────────────────────────────────────────────────────

export function buildFeatures(
  data: DailyDecompositionRow[],
  driver: DriverConfig
): FeatureRow[] {
  const n = data.length;
  // Pre-compute raw values for this driver
  const rawVals: number[] = data.map((row, i) => {
    if (driver.modelType === "rate") {
      const prevBBL = i > 0 ? data[i - 1].bbl_total : data[i].bbl_total;
      if (prevBBL <= 0) return 0;
      return row[driver.name] / prevBBL;
    }
    return row[driver.name] as number;
  });

  const minLag = Math.min(28, n - 1);
  const result: FeatureRow[] = [];

  for (let i = minLag; i < n; i++) {
    const row = data[i];
    const rawTarget = rawVals[i];
    const target =
      driver.transform === "log1p"
        ? Math.log1p(Math.max(0, rawTarget))
        : rawTarget;

    // snapshot_date reflects the PREVIOUS day's state: a row dated Saturday
    // actually captures Friday's activity.  Use (snapshot_date - 1) for all
    // calendar features so the model learns the correct day-of-week patterns
    // for originations, amortisation, cancellations, defaults.
    const [fy, fm, fd_] = row.snapshot_date.split("-").map(Number);
    const activityDate = new Date(Date.UTC(fy, fm - 1, fd_ - 1));
    const dow = activityDate.getUTCDay();
    const dom = activityDate.getUTCDate();
    const month = activityDate.getUTCMonth();
    const daysInMonth = new Date(Date.UTC(activityDate.getUTCFullYear(), activityDate.getUTCMonth() + 1, 0)).getUTCDate();

    // Lag features
    const lag1 = i >= 1 ? rawVals[i - 1] : 0;
    const lag7 = i >= 7 ? rawVals[i - 7] : lag1;
    const lag28 = i >= 28 ? rawVals[i - 28] : lag7;

    const windowStart7 = Math.max(0, i - 7);
    const slice7 = rawVals.slice(windowStart7, i);
    const roll7Mean =
      slice7.length > 0
        ? slice7.reduce((a, b) => a + b, 0) / slice7.length
        : 0;
    const roll7Std =
      slice7.length > 1
        ? Math.sqrt(
            slice7.reduce((s, v) => s + (v - roll7Mean) ** 2, 0) /
              slice7.length
          )
        : 0;

    const windowStart28 = Math.max(0, i - 28);
    const slice28 = rawVals.slice(windowStart28, i);
    const roll28Mean =
      slice28.length > 0
        ? slice28.reduce((a, b) => a + b, 0) / slice28.length
        : 0;

    const prevBBL = i > 0 ? data[i - 1].bbl_total : data[0].bbl_total;

    const features: Record<string, number> = {
      intercept: 1,
      is_weekend: dow === 0 || dow === 6 ? 1 : 0,
      is_saturday: dow === 6 ? 1 : 0,
      is_monday: dow === 1 ? 1 : 0,
      is_month_end: dom >= daysInMonth - 1 ? 1 : 0,
      is_month_start: dom <= 2 ? 1 : 0,
      linear_trend: i / Math.max(n - 1, 1),
      dow_sin: Math.sin((2 * Math.PI * dow) / 7),
      dow_cos: Math.cos((2 * Math.PI * dow) / 7),
      dom_sin: Math.sin((2 * Math.PI * dom) / 31),
      dom_cos: Math.cos((2 * Math.PI * dom) / 31),
      month_sin: Math.sin((2 * Math.PI * month) / 12),
      month_cos: Math.cos((2 * Math.PI * month) / 12),
      lag_1: lag1,
      lag_7: lag7,
      lag_28: lag28,
      roll_7d_mean: roll7Mean,
      roll_28d_mean: roll28Mean,
      roll_7d_std: roll7Std,
      prev_bbl: prevBBL / 1e8,
    };

    result.push({ date: row.snapshot_date, target, features });
  }

  return result;
}

// ─── Model Fitting ───────────────────────────────────────────────────────────

const PHASE1_FEATURES = [
  "intercept",
  "dow_sin",
  "dow_cos",
  "is_weekend",
  "is_saturday",
  "is_monday",
  "lag_1",
  "roll_7d_mean",
];

export function fitDriver(
  featureRows: FeatureRow[],
  driver: DriverConfig,
  phase: ModelPhase,
  alpha: number = 0.005,
  rawValues?: number[],
  /** Full training data rows — used to compute per-DOW medians from the entire
   *  dataset (not just featureRows which exclude the first 28 days for lag window). */
  fullTrainingData?: DailyDecompositionRow[]
): FittedDriver {
  const n = featureRows.length;
  // Capture the last 28 raw (pre-transform) values for seeding forecast lags.
  // rawValues are passed from buildFeatures' rawVals array.
  const trailing = rawValues
    ? rawValues.slice(Math.max(0, rawValues.length - 28))
    : [];

  if (n === 0) {
    return {
      driver,
      coefficients: {},
      rSquared: 0,
      residuals: [],
      residualMean: 0,
      residualStd: 0,
      meanPrediction: 0,
      weekdayMean: 0,
      weekendMean: 0,
      trailingValues: trailing,
      dowMeans: {},
      dowMeansRaw: {},
    };
  }

  const weights = featureRows.map((_, i) =>
    Math.exp(-alpha * (n - 1 - i))
  );

  let targets = featureRows.map((r) => r.target);
  if (driver.winsorize) {
    targets = winsorize(targets, driver.winsorize[0], driver.winsorize[1]);
  }

  // Compute recency-weighted weekday/weekend means (used in Phase 0 and diagnostics).
  // These use the same exponential weights as ridge regression — quant-style.
  let weekdayWSum = 0, weekdayWTotal = 0;
  let weekendWSum = 0, weekendWTotal = 0;
  featureRows.forEach((r, i) => {
    if (r.features.is_weekend === 1) {
      weekendWSum += targets[i] * weights[i];
      weekendWTotal += weights[i];
    } else {
      weekdayWSum += targets[i] * weights[i];
      weekdayWTotal += weights[i];
    }
  });
  const weekdayMean = weekdayWTotal > 0 ? weekdayWSum / weekdayWTotal : 0;
  const weekendMean = weekendWTotal > 0 ? weekendWSum / weekendWTotal : 0;

  // Per-day-of-week WEIGHTED means — used to anchor lag features during forecast.
  // Uses the same exponential recency weights as ridge regression so anchors
  // reflect recent activity, not the 180-day unweighted average.
  // T-1 adjustment: r.date is the snapshot_date; activity happened the day before.
  const dowWeightedSums: Record<number, number> = {};
  const dowWeightSums: Record<number, number> = {};
  featureRows.forEach((r, i) => {
    const [ay, am, ad] = r.date.split("-").map(Number);
    const actDate = new Date(Date.UTC(ay, am - 1, ad - 1));
    const dow = actDate.getUTCDay();
    dowWeightedSums[dow] = (dowWeightedSums[dow] ?? 0) + targets[i] * weights[i];
    dowWeightSums[dow] = (dowWeightSums[dow] ?? 0) + weights[i];
  });
  const dowMeans: Record<number, number> = {};
  for (const dow of Object.keys(dowWeightSums)) {
    const d = Number(dow);
    dowMeans[d] = dowWeightSums[d] > 0 ? dowWeightedSums[d] / dowWeightSums[d] : 0;
  }

  // Unweighted per-DOW medians for weekend DOWs, means for weekdays.
  // Weekend DOW distributions are highly right-skewed (many near-zero values +
  // occasional large spikes).  The mean is dominated by outliers — for example,
  // Saturday originations spike to £60-70k occasionally but are typically £1-5k.
  // The median is a robust estimator that captures the "typical" Saturday.
  //
  // Use the FULL training data (all 365 days) for DOW medians when available,
  // not just featureRows (which exclude the first 28 days for the lag window).
  // The larger sample (52 Saturdays vs 21) gives a much more stable estimate.
  const dowTargets: Record<number, number[]> = {};
  if (fullTrainingData && fullTrainingData.length > 0) {
    // Compute rates from full training data (same logic as buildFeatures)
    for (let i = 1; i < fullTrainingData.length; i++) {
      const row = fullTrainingData[i];
      const prevBBL = fullTrainingData[i - 1].bbl_total;
      let val: number;
      if (driver.modelType === "rate" && prevBBL > 0) {
        val = (row[driver.name] as number) / prevBBL;
      } else {
        val = row[driver.name] as number;
      }
      // Apply same transform as buildFeatures
      if (driver.transform === "log1p") val = Math.log1p(Math.max(0, val));
      const [fy, fm, fd_] = row.snapshot_date.split("-").map(Number);
      const actDate = new Date(Date.UTC(fy, fm - 1, fd_ - 1));
      const dow = actDate.getUTCDay();
      if (!dowTargets[dow]) dowTargets[dow] = [];
      dowTargets[dow].push(val);
    }
  } else {
    // Fallback: use featureRows (missing first 28 days)
    featureRows.forEach((r, i) => {
      const [ay, am, ad] = r.date.split("-").map(Number);
      const actDate = new Date(Date.UTC(ay, am - 1, ad - 1));
      const dow = actDate.getUTCDay();
      if (!dowTargets[dow]) dowTargets[dow] = [];
      dowTargets[dow].push(targets[i]);
    });
  }
  const dowMeansRaw: Record<number, number> = {};
  for (const dow of Object.keys(dowTargets)) {
    const d = Number(dow);
    const vals = dowTargets[d];
    if (d === 0 || d === 6) {
      // Weekend: use 10% trimmed mean (remove top 10% and bottom 10% outliers).
      // Weekend distributions are highly right-skewed — multiple £30-70k spikes
      // (batch processing carry-over from weekdays) pull the untrimmed mean to
      // ~£20k when the typical Saturday is £3-5k.  10% trim removes 5 outliers
      // per side from 52 Saturdays, giving a robust central estimate.
      const sorted = [...vals].sort((a, b) => a - b);
      const trimN = Math.max(1, Math.floor(sorted.length * 0.10));
      const trimmed = sorted.slice(trimN, sorted.length - trimN);
      dowMeansRaw[d] = trimmed.length > 0
        ? trimmed.reduce((a, b) => a + b, 0) / trimmed.length
        : (vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0);
    } else {
      // Weekday: use simple mean
      dowMeansRaw[d] = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    }
  }

  if (phase === 0) {
    const predictions = featureRows.map((r) =>
      r.features.is_weekend === 1 ? weekendMean : weekdayMean
    );
    const residuals = targets.map((t, i) => t - predictions[i]);
    const resMean =
      residuals.length > 0
        ? residuals.reduce((a, b) => a + b, 0) / residuals.length
        : 0;
    const resStd =
      residuals.length > 1
        ? Math.sqrt(
            residuals.reduce((s, r) => s + (r - resMean) ** 2, 0) /
              residuals.length
          )
        : 0;

    return {
      driver,
      coefficients: {
        intercept_weekday: weekdayMean,
        intercept_weekend: weekendMean,
      },
      rSquared: 0,
      residuals,
      residualMean: resMean,
      residualStd: resStd,
      meanPrediction: (weekdayMean * 5 + weekendMean * 2) / 7,
      weekdayMean,
      weekendMean,
      trailingValues: trailing,
      dowMeans,
      dowMeansRaw,
    };
  }

  // Phase 1 or 2: ridge regression
  const featureKeys =
    phase === 1 ? PHASE1_FEATURES : Object.keys(featureRows[0].features);
  const X = featureRows.map((r) => featureKeys.map((k) => r.features[k] ?? 0));
  const lambda = phase === 1 ? 1.0 : 10.0;

  const { coefficients: coeffArr, rSquared } = ridgeRegression(
    X,
    targets,
    weights,
    lambda
  );

  const coefficients: Record<string, number> = {};
  featureKeys.forEach((k, i) => (coefficients[k] = coeffArr[i]));

  const predictions = X.map((row) => dot(row, coeffArr));
  const residuals = targets.map((t, i) => t - predictions[i]);
  const resMean =
    residuals.length > 0
      ? residuals.reduce((a, b) => a + b, 0) / residuals.length
      : 0;
  const resStd =
    residuals.length > 1
      ? Math.sqrt(
          residuals.reduce((s, r) => s + (r - resMean) ** 2, 0) /
            residuals.length
        )
      : 0;

  return {
    driver,
    coefficients,
    rSquared,
    residuals,
    residualMean: resMean,
    residualStd: resStd,
    meanPrediction:
      predictions.reduce((a, b) => a + b, 0) / predictions.length,
    weekdayMean,
    weekendMean,
    trailingValues: trailing,
    dowMeans,
    dowMeansRaw,
  };
}

// ─── Driver Prediction ───────────────────────────────────────────────────────

/**
 * Predict a single driver value for a given date.
 *
 * @param fd        — Fitted driver (coefficients, phase 0 means, etc.)
 * @param dateStr   — Forecast date (YYYY-MM-DD)
 * @param phase     — Model phase (0/1/2)
 * @param history   — Rolling buffer of recent raw (pre-transform) values.
 *                     The last element is the most recent. Used for lag features.
 * @param prevBBL   — Previous day's BBL, used for the prev_bbl feature (scaled by 1e8).
 * @param trendIdx  — Index for linear_trend (0-based position in training + forecast window).
 * @param trendMax  — Max index for linear_trend normalisation.
 * @param forecastStep — How many days into the forecast (0=first forecast day).
 *                       Used for mean-reversion blending on lag features.
 */
export function predictDriver(
  fd: FittedDriver,
  dateStr: string,
  phase: ModelPhase,
  history?: number[],
  prevBBL?: number,
  trendIdx?: number,
  trendMax?: number,
  forecastStep?: number,
  biasCorrection?: number
): number {
  // T-1 adjustment: forecast dates follow the same convention as training
  // snapshot_dates — the date labels the snapshot, but the activity it
  // captures happened on (date - 1 day).  buildFeatures uses this same
  // offset, so predictDriver must match to keep DOW features aligned.
  const [py, pm, pd] = dateStr.split("-").map(Number);
  const activityDate = new Date(Date.UTC(py, pm - 1, pd - 1));
  const dow = activityDate.getUTCDay();

  if (phase === 0) {
    // Use per-DOW mean if available.  For Saturday (dow=6) use the
    // unweighted mean to avoid recency-inflation of near-zero activity.
    if (dow === 6 && fd.dowMeansRaw[6] !== undefined) return fd.dowMeansRaw[6];
    if (fd.dowMeans[dow] !== undefined) return fd.dowMeans[dow];
    return dow === 0 || dow === 6 ? fd.weekendMean : fd.weekdayMean;
  }

  const dom = activityDate.getUTCDate();
  const month = activityDate.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(activityDate.getUTCFullYear(), activityDate.getUTCMonth() + 1, 0)).getUTCDate();

  // ── Mean-reversion blending ──────────────────────────────────────────────
  // As we go further into the forecast, lag features come entirely from
  // predicted values and can drift.  Blend towards recency-weighted DOW means
  // with increasing weight as the forecast progresses.
  // blendAlpha: 0 at forecast start → ~0.50 at day 90 (gentle logistic)
  const step = forecastStep ?? 0;
  let blendAlpha = step > 0 ? 1 - 1 / (1 + step / 90) : 0;
  // Saturday has near-zero activity but lag_1 from Friday is high, causing
  // the regression to overpredict.  Use a high minimum blend so the Saturday
  // DOW mean dominates from the start.
  if (dow === 6) blendAlpha = Math.max(blendAlpha, 0.85);

  // Day-of-week anchor for this prediction's lag values.
  // Saturday uses unweighted mean to avoid recency-inflation.
  const dowAnchor = (dow === 6 ? fd.dowMeansRaw[6] : fd.dowMeans[dow]) ?? fd.meanPrediction;

  // Use history buffer for dynamic lags, or fall back to meanPrediction
  const h = history ?? [];
  const hLen = h.length;
  const rawLag1 = hLen >= 1 ? h[hLen - 1] : fd.meanPrediction;
  const rawLag7 = hLen >= 7 ? h[hLen - 7] : h[0] ?? fd.meanPrediction;
  const rawLag28 = hLen >= 28 ? h[hLen - 28] : h[0] ?? fd.meanPrediction;

  // Blend lags towards the overall mean to prevent feedback collapse
  const lag1 = rawLag1 * (1 - blendAlpha) + dowAnchor * blendAlpha;
  const lag7 = rawLag7 * (1 - blendAlpha) + dowAnchor * blendAlpha;
  const lag28 = rawLag28 * (1 - blendAlpha) + dowAnchor * blendAlpha;

  // Rolling 7-day mean and stddev — also blend towards training mean
  const slice7 = hLen >= 7 ? h.slice(hLen - 7) : h;
  const rawRoll7Mean = slice7.length > 0
    ? slice7.reduce((a, b) => a + b, 0) / slice7.length
    : fd.meanPrediction;
  const roll7Mean = rawRoll7Mean * (1 - blendAlpha) + fd.meanPrediction * blendAlpha;
  const roll7Std = slice7.length > 1
    ? Math.sqrt(slice7.reduce((s, v) => s + (v - rawRoll7Mean) ** 2, 0) / slice7.length)
    : fd.residualStd;

  // Rolling 28-day mean — also blend towards training mean
  const slice28 = hLen >= 28 ? h.slice(hLen - 28) : h;
  const rawRoll28Mean = slice28.length > 0
    ? slice28.reduce((a, b) => a + b, 0) / slice28.length
    : fd.meanPrediction;
  const roll28Mean = rawRoll28Mean * (1 - blendAlpha) + fd.meanPrediction * blendAlpha;

  // ── linear_trend: allow mild extrapolation, cap at 2.0 ─────────────────
  // During training, linear_trend ranges [0, 1].  During forecast, we allow
  // it to grow beyond 1.0 so the ridge model's learned trend coefficient
  // can project growth forward.  Capped at 2.0 to prevent runaway drift.
  const trend = (trendIdx != null && trendMax != null && trendMax > 0)
    ? Math.min(trendIdx / trendMax, 2.0)
    : 1;

  const features: Record<string, number> = {
    intercept: 1,
    is_weekend: dow === 0 || dow === 6 ? 1 : 0,
    is_saturday: dow === 6 ? 1 : 0,
    is_monday: dow === 1 ? 1 : 0,
    is_month_end: dom >= daysInMonth - 1 ? 1 : 0,
    is_month_start: dom <= 2 ? 1 : 0,
    linear_trend: trend,
    dow_sin: Math.sin((2 * Math.PI * dow) / 7),
    dow_cos: Math.cos((2 * Math.PI * dow) / 7),
    dom_sin: Math.sin((2 * Math.PI * dom) / 31),
    dom_cos: Math.cos((2 * Math.PI * dom) / 31),
    month_sin: Math.sin((2 * Math.PI * month) / 12),
    month_cos: Math.cos((2 * Math.PI * month) / 12),
    lag_1: lag1,
    lag_7: lag7,
    lag_28: lag28,
    roll_7d_mean: roll7Mean,
    roll_28d_mean: roll28Mean,
    roll_7d_std: roll7Std,
    prev_bbl: (prevBBL ?? 0) / 1e8,
  };

  let prediction = 0;
  for (const [key, coeff] of Object.entries(fd.coefficients)) {
    prediction += coeff * (features[key] ?? 0);
  }

  // Saturday has near-zero activity but the regression overpredicts because
  // the intercept and feature coefficients dominate.  Override with the
  // MEDIAN per-DOW value — the distribution is highly right-skewed (many
  // near-zero + occasional large spikes like £60-70k) so the median is a
  // much better estimator than the mean.
  //
  // Add monthly seasonal variation so not all Saturdays are identical:
  // multiply by a factor derived from month_sin/month_cos features (range ~0.7-1.3).
  if (dow === 6 && fd.dowMeansRaw[6] !== undefined) {
    const base = fd.dowMeansRaw[6];
    // Add realistic variation so not all Saturdays are identical:
    // - Month-of-year: captures seasonal patterns (Q4/Q1 busier)
    // - Day-of-month: captures intra-month patterns (month-end vs mid-month)
    // Combined range ~0.5× to 1.5× the base, giving £3.5-10.5k on a £7k base.
    const monthSin = features.month_sin ?? 0;
    const monthCos = features.month_cos ?? 0;
    const domSin = features.dom_sin ?? 0;
    const domCos = features.dom_cos ?? 0;
    const seasonalFactor = 1.0
      + 0.20 * monthSin + 0.15 * monthCos  // ±25% monthly
      + 0.10 * domSin + 0.05 * domCos;      // ±12% intra-month
    return base * Math.max(0.3, seasonalFactor) + (biasCorrection ?? 0);
  }

  return prediction + (biasCorrection ?? 0);
}

// ─── Transform Helpers ───────────────────────────────────────────────────────

function invertTransform(value: number, fd: FittedDriver): number {
  return fd.driver.transform === "log1p" ? Math.expm1(value) : value;
}

// ─── Box-Muller Normal RNG ──────────────────────────────────────────────────

/**
 * Generate a standard normal variate using Box-Muller transform.
 * Consumes two uniform samples from the PRNG.
 */
export function boxMullerNormal(rand: () => number): number {
  const u1 = Math.max(1e-15, rand()); // avoid log(0)
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Sample from a Poisson distribution with mean lambda.
 * Normal approximation for lambda > 20; Knuth's algorithm for small lambda.
 * Always returns a non-negative integer.
 */
function poissonSample(lambda: number, rand: () => number): number {
  if (lambda <= 0) return 0;
  if (lambda > 20) {
    return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * boxMullerNormal(rand)));
  }
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do { k++; p *= rand(); } while (p > L);
  return k - 1;
}

// ─── GARCH(1,1) ─────────────────────────────────────────────────────────────
//
// σ²[t] = ω + α·ε²[t-1] + β·σ²[t-1]
//
// Fits GARCH parameters to a residual series using quasi-MLE (grid search).
// During forecast, generates time-varying volatility: bands widen after
// volatile periods and narrow after calm periods.

export interface GarchParams {
  omega: number;   // long-run variance intercept
  alpha: number;   // shock persistence (weight on ε²[t-1])
  beta: number;    // volatility persistence (weight on σ²[t-1])
  unconditionalVar: number;  // ω / (1 - α - β)
  lastResidual: number;      // most recent ε for seeding forecast
  lastVariance: number;      // most recent σ² for seeding forecast
}

/**
 * Fit GARCH(1,1) to a residual series via grid search quasi-MLE.
 * Constraints: α + β < 1, α ≥ 0, β ≥ 0, ω > 0.
 */
export function fitGarch(residuals: number[]): GarchParams {
  const n = residuals.length;
  if (n < 10) {
    // Not enough data — return constant variance (degenerate GARCH)
    const v = residuals.reduce((s, r) => s + r * r, 0) / Math.max(n, 1);
    return {
      omega: v,
      alpha: 0,
      beta: 0,
      unconditionalVar: v,
      lastResidual: n > 0 ? residuals[n - 1] : 0,
      lastVariance: v,
    };
  }

  const sampleVar = residuals.reduce((s, r) => s + r * r, 0) / n;

  // Grid search over (α, β) space.  ω is implied by unconditional variance:
  // ω = sampleVar × (1 - α - β)
  let bestLL = -Infinity;
  let bestA = 0.05, bestB = 0.85;

  for (let ai = 1; ai <= 8; ai++) {
    const a = ai * 0.03;  // 0.03..0.24
    for (let bi = 1; bi <= 12; bi++) {
      const b = bi * 0.07; // 0.07..0.84
      if (a + b >= 0.999) continue;
      const w = sampleVar * (1 - a - b);
      if (w <= 0) continue;

      // Log-likelihood (Gaussian GARCH)
      let ll = 0;
      let sigma2 = sampleVar;
      for (let i = 1; i < n; i++) {
        sigma2 = w + a * residuals[i - 1] * residuals[i - 1] + b * sigma2;
        sigma2 = Math.max(sigma2, 1e-12);
        ll += -0.5 * (Math.log(sigma2) + (residuals[i] * residuals[i]) / sigma2);
      }
      if (ll > bestLL) {
        bestLL = ll;
        bestA = a;
        bestB = b;
      }
    }
  }

  const omega = sampleVar * (1 - bestA - bestB);

  // Compute last variance for seeding forecast
  let lastVar = sampleVar;
  for (let i = 1; i < n; i++) {
    lastVar = omega + bestA * residuals[i - 1] * residuals[i - 1] + bestB * lastVar;
    lastVar = Math.max(lastVar, 1e-12);
  }

  return {
    omega,
    alpha: bestA,
    beta: bestB,
    unconditionalVar: omega / Math.max(1 - bestA - bestB, 1e-6),
    lastResidual: residuals[n - 1],
    lastVariance: lastVar,
  };
}

/**
 * Step GARCH(1,1) forward one period: returns next σ² given previous state.
 */
export function garchStep(params: GarchParams, prevEpsilon: number, prevSigma2: number): number {
  return Math.max(
    1e-12,
    params.omega + params.alpha * prevEpsilon * prevEpsilon + params.beta * prevSigma2
  );
}

// ─── Bayesian Drift Updater ─────────────────────────────────────────────────
//
// When Quilam actuals are available, we use Bayesian conjugate updating to
// refine the drift parameter.  Prior = training-data drift; likelihood =
// Quilam observed log-returns.  Posterior drift is a precision-weighted
// blend of the two, with narrower uncertainty.

export interface BayesianDrift {
  /** Posterior mean of daily log-return drift */
  muPosterior: number;
  /** Posterior precision (1/variance of the mean estimate) */
  precisionPosterior: number;
  /** Number of Quilam actuals that contributed to the update */
  actualsUsed: number;
}

/**
 * Compute Bayesian posterior drift given a prior (from training) and
 * observed Quilam log-returns.
 */
export function bayesianDriftUpdate(
  priorMu: number,
  priorPrecision: number,
  observedLogReturns: number[]
): BayesianDrift {
  const n = observedLogReturns.length;
  if (n === 0) {
    return { muPosterior: priorMu, precisionPosterior: priorPrecision, actualsUsed: 0 };
  }

  // Sample mean and variance of observed log-returns
  const obsMean = observedLogReturns.reduce((a, b) => a + b, 0) / n;
  const obsVar = n > 1
    ? observedLogReturns.reduce((s, r) => s + (r - obsMean) ** 2, 0) / (n - 1)
    : 1e-6;
  const obsPrecision = n / Math.max(obsVar, 1e-12);

  // Conjugate normal-normal update
  const posteriorPrecision = priorPrecision + obsPrecision;
  const posteriorMu = (priorPrecision * priorMu + obsPrecision * obsMean) / posteriorPrecision;

  return {
    muPosterior: posteriorMu,
    precisionPosterior: posteriorPrecision,
    actualsUsed: n,
  };
}

// ─── Correlated MC: Driver Correlation Matrix + Cholesky ────────────────────

/**
 * Compute the correlation matrix from driver residuals.
 * Returns the Cholesky lower-triangular factor L such that L·L' = Σ.
 * Correlated draws: Z_corr = L × Z_independent.
 */
export function computeDriverCorrelationCholesky(
  driverResiduals: number[][],
  numDrivers: number
): number[][] {
  // Minimum residuals across all drivers
  const n = Math.min(...driverResiduals.map((r) => r.length));
  if (n < 3 || numDrivers < 2) {
    // Return identity → independent drivers
    return Array.from({ length: numDrivers }, (_, i) =>
      Array.from({ length: numDrivers }, (_, j) => (i === j ? 1 : 0))
    );
  }

  // Compute means
  const means = driverResiduals.map((r) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += r[i];
    return s / n;
  });

  // Compute standard deviations
  const stds = driverResiduals.map((r, di) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += (r[i] - means[di]) ** 2;
    return Math.sqrt(s / n);
  });

  // Compute correlation matrix
  const corr: number[][] = Array.from({ length: numDrivers }, () =>
    new Array(numDrivers).fill(0)
  );
  for (let i = 0; i < numDrivers; i++) {
    corr[i][i] = 1.0;
    if (stds[i] < 1e-12) continue;
    for (let j = i + 1; j < numDrivers; j++) {
      if (stds[j] < 1e-12) continue;
      let cov = 0;
      for (let k = 0; k < n; k++) {
        cov += (driverResiduals[i][k] - means[i]) * (driverResiduals[j][k] - means[j]);
      }
      cov /= n;
      const rho = Math.max(-0.99, Math.min(0.99, cov / (stds[i] * stds[j])));
      corr[i][j] = rho;
      corr[j][i] = rho;
    }
  }

  // Ensure positive-definite by adding small ridge to diagonal
  for (let i = 0; i < numDrivers; i++) corr[i][i] += 1e-6;

  return choleskyDecompose(corr);
}

// ─── Jump-Diffusion (Merton Model) ────────────────────────────────────────

export interface JumpParams {
  /** Jump intensity: expected jumps per day */
  lambda: number;
  /** Mean of log-jump size */
  muJ: number;
  /** Std of log-jump size */
  sigmaJ: number;
  /** Number of outliers detected */
  outlierCount: number;
}

/**
 * Estimate jump parameters from BBL log-return residuals.
 * Outliers (>3σ) are classified as jumps.
 */
export function estimateJumpParams(residuals: number[]): JumpParams {
  const n = residuals.length;
  if (n < 10) return { lambda: 0, muJ: 0, sigmaJ: 0, outlierCount: 0 };

  const mean = residuals.reduce((a, b) => a + b, 0) / n;
  const std = Math.sqrt(residuals.reduce((s, r) => s + (r - mean) ** 2, 0) / n);

  if (std < 1e-12) return { lambda: 0, muJ: 0, sigmaJ: 0, outlierCount: 0 };

  // Identify outliers (|z| > 3)
  const outliers: number[] = [];
  for (const r of residuals) {
    if (Math.abs((r - mean) / std) > 3) {
      outliers.push(r);
    }
  }

  if (outliers.length < 2) return { lambda: 0, muJ: 0, sigmaJ: 0, outlierCount: outliers.length };

  const lambda = outliers.length / n;
  const muJ = outliers.reduce((a, b) => a + b, 0) / outliers.length;
  const sigmaJ = Math.sqrt(
    outliers.reduce((s, r) => s + (r - muJ) ** 2, 0) / outliers.length
  );

  return { lambda, muJ, sigmaJ, outlierCount: outliers.length };
}

/**
 * Sample a jump component for one MC step.
 * Returns the additive log-return contribution from jumps.
 */
export function sampleJump(params: JumpParams, rand: () => number): number {
  if (params.lambda <= 0) return 0;

  // Poisson draw: probability of at least one jump in dt=1 day
  const numJumps = rand() < params.lambda ? 1 : 0;
  if (numJumps === 0) return 0;

  // Jump size ~ Normal(muJ, sigmaJ)
  const z = boxMullerNormal(rand);
  return params.muJ + params.sigmaJ * z;
}

// ─── Regime-Switching (2-State Hidden Markov Model) ──────────────────────

export interface RegimeParams {
  /** Transition matrix: P[i][j] = P(state j | state i) */
  transitionMatrix: [number, number][];
  /** Per-state drift (log-return mean) */
  drifts: [number, number];
  /** Per-state volatility */
  vols: [number, number];
  /** Current regime probability: P(growth) */
  currentRegimeProb: number;
}

/**
 * Fit a 2-state HMM to daily log-returns using simplified EM.
 * State 0 = Growth (higher drift, lower vol)
 * State 1 = Contraction (lower drift, higher vol)
 */
export function fitRegimeModel(logReturns: number[]): RegimeParams {
  const n = logReturns.length;
  const defaultParams: RegimeParams = {
    transitionMatrix: [[0.95, 0.05], [0.10, 0.90]],
    drifts: [0, 0],
    vols: [0.001, 0.001],
    currentRegimeProb: 0.8,
  };

  if (n < 20) return defaultParams;

  const mean = logReturns.reduce((a, b) => a + b, 0) / n;
  const globalStd = Math.sqrt(logReturns.reduce((s, r) => s + (r - mean) ** 2, 0) / n);
  if (globalStd < 1e-12) return defaultParams;

  // Initialize with k-means-style split: above-mean → growth, below-mean → contraction
  let mu0 = 0, mu1 = 0, count0 = 0, count1 = 0;
  for (const r of logReturns) {
    if (r >= mean) { mu0 += r; count0++; }
    else { mu1 += r; count1++; }
  }
  mu0 = count0 > 0 ? mu0 / count0 : mean + globalStd * 0.5;
  mu1 = count1 > 0 ? mu1 / count1 : mean - globalStd * 0.5;

  let sig0 = globalStd * 0.7;
  let sig1 = globalStd * 1.3;

  // Transition probs
  let p00 = 0.95, p11 = 0.90;

  // EM iterations (Baum-Welch simplified)
  const gamma: number[][] = Array.from({ length: n }, () => [0.5, 0.5]);

  for (let iter = 0; iter < 20; iter++) {
    // E-step: compute responsibilities
    for (let t = 0; t < n; t++) {
      const r = logReturns[t];
      const prior0 = t === 0 ? 0.5 : gamma[t - 1][0] * p00 + gamma[t - 1][1] * (1 - p11);
      const prior1 = 1 - prior0;

      const ll0 = gaussianLogPdf(r, mu0, sig0);
      const ll1 = gaussianLogPdf(r, mu1, sig1);

      // Numerically stable softmax
      const maxLL = Math.max(ll0 + Math.log(Math.max(prior0, 1e-15)),
                             ll1 + Math.log(Math.max(prior1, 1e-15)));
      const w0 = Math.exp(ll0 + Math.log(Math.max(prior0, 1e-15)) - maxLL);
      const w1 = Math.exp(ll1 + Math.log(Math.max(prior1, 1e-15)) - maxLL);
      const total = w0 + w1;

      gamma[t][0] = total > 0 ? w0 / total : 0.5;
      gamma[t][1] = 1 - gamma[t][0];
    }

    // M-step: update parameters
    let s0 = 0, s1 = 0, wSum0 = 0, wSum1 = 0;
    for (let t = 0; t < n; t++) {
      s0 += gamma[t][0] * logReturns[t]; wSum0 += gamma[t][0];
      s1 += gamma[t][1] * logReturns[t]; wSum1 += gamma[t][1];
    }
    mu0 = wSum0 > 0 ? s0 / wSum0 : mu0;
    mu1 = wSum1 > 0 ? s1 / wSum1 : mu1;

    let var0 = 0, var1 = 0;
    for (let t = 0; t < n; t++) {
      var0 += gamma[t][0] * (logReturns[t] - mu0) ** 2;
      var1 += gamma[t][1] * (logReturns[t] - mu1) ** 2;
    }
    sig0 = Math.sqrt(Math.max(1e-12, wSum0 > 0 ? var0 / wSum0 : sig0 ** 2));
    sig1 = Math.sqrt(Math.max(1e-12, wSum1 > 0 ? var1 / wSum1 : sig1 ** 2));

    // Update transition probs
    let trans00 = 0, trans00Total = 0, trans11 = 0, trans11Total = 0;
    for (let t = 1; t < n; t++) {
      trans00 += gamma[t - 1][0] * gamma[t][0]; trans00Total += gamma[t - 1][0];
      trans11 += gamma[t - 1][1] * gamma[t][1]; trans11Total += gamma[t - 1][1];
    }
    p00 = trans00Total > 0 ? Math.max(0.5, Math.min(0.99, trans00 / trans00Total)) : p00;
    p11 = trans11Total > 0 ? Math.max(0.5, Math.min(0.99, trans11 / trans11Total)) : p11;
  }

  // Ensure state 0 is growth (higher drift), state 1 is contraction
  if (mu0 < mu1) {
    [mu0, mu1] = [mu1, mu0];
    [sig0, sig1] = [sig1, sig0];
    [p00, p11] = [p11, p00];
    // Swap gamma for current regime calculation
    for (let t = 0; t < n; t++) {
      [gamma[t][0], gamma[t][1]] = [gamma[t][1], gamma[t][0]];
    }
  }

  return {
    transitionMatrix: [[p00, 1 - p00], [1 - p11, p11]],
    drifts: [mu0, mu1],
    vols: [sig0, sig1],
    currentRegimeProb: gamma[n - 1][0],
  };
}

/** Log-PDF of a Gaussian distribution. */
function gaussianLogPdf(x: number, mu: number, sigma: number): number {
  const z = (x - mu) / sigma;
  return -0.5 * Math.log(2 * Math.PI) - Math.log(sigma) - 0.5 * z * z;
}

// ─── GBM + GARCH Monte Carlo ────────────────────────────────────────────────

/** Per-DOW count means for all movement types by term bucket. */
export interface CountsByDow {
  // Origination counts per term
  origination_12m: Record<number, number>;
  origination_24m: Record<number, number>;
  origination_36m: Record<number, number>;
  origination_monthly_rolling: Record<number, number>;
  origination_monitor: Record<number, number>;
  // Origination AOV per term
  origination_aov_12m: Record<number, number>;
  origination_aov_24m: Record<number, number>;
  origination_aov_36m: Record<number, number>;
  origination_aov_monthly_rolling: Record<number, number>;
  origination_aov_monitor: Record<number, number>;
  // Cancellation counts per term
  cancellation_12m: Record<number, number>;
  cancellation_24m: Record<number, number>;
  cancellation_36m: Record<number, number>;
  cancellation_monthly_rolling: Record<number, number>;
  cancellation_monitor: Record<number, number>;
  // Default counts per term
  default_12m: Record<number, number>;
  default_24m: Record<number, number>;
  default_36m: Record<number, number>;
  default_monthly_rolling: Record<number, number>;
  default_monitor: Record<number, number>;
  // Per-DOW term metrics for originations
  term_metrics_by_dow: Record<string, Record<number, TermMetrics>>;
}

export function runMonteCarlo(
  fittedDrivers: FittedDriver[],
  lastBBL: number,
  horizon: number,
  numPaths: number,
  phase: ModelPhase,
  startDate: string,
  trainingLength: number = 365,
  observedNetByDow: Record<number, number> = {},
  monthlySeasonality: Record<number, number> = {},
  countsByDow: CountsByDow = {
    origination_12m: {}, origination_24m: {}, origination_36m: {},
    origination_monthly_rolling: {}, origination_monitor: {},
    origination_aov_12m: {}, origination_aov_24m: {}, origination_aov_36m: {},
    origination_aov_monthly_rolling: {}, origination_aov_monitor: {},
    cancellation_12m: {}, cancellation_24m: {}, cancellation_36m: {},
    cancellation_monthly_rolling: {}, cancellation_monitor: {},
    default_12m: {}, default_24m: {}, default_36m: {},
    default_monthly_rolling: {}, default_monitor: {},
    term_metrics_by_dow: {},
  },
  biasCorrections: BiasCorrection[] = [],
  observedOrigByDow: Record<number, number> = {},
  observedAmortByDow: Record<number, number> = {},
  observedCancByDow: Record<number, number> = {},
  observedDefByDow: Record<number, number> = {},
  monthlyGrowthRate: number = 0,
  origToNetRatio: number = 1,
  componentRatios: ComponentRatioCorrection[] = [],
  /** Month (0-indexed) from which Quilam per-DOW averages are derived.
   *  Used to normalize monthly seasonality — the per-DOW averages already
   *  reflect this month's level, so we only apply RELATIVE seasonal shape. */
  quilamDataMonth: number = -1,
  /** Number of Quilam BBL actuals available.  When < 90, the model uses
   *  per-DOW averages instead of ridge regression calibration, disables
   *  bookGrowth positive feedback, and skips growth amplification. */
  quilamDataLength: number = 0,
  componentCV: { orig: Record<number, number>; amort: Record<number, number>; canc: Record<number, number>; defStd: Record<number, number> } = { orig: {}, amort: {}, canc: {}, defStd: {} }
): { percentiles: ForecastPoint[]; deterministicBBL: number[]; dailyDriverPredictions: DailyDriverPrediction[]; regimeParams: ReturnType<typeof fitRegimeModel>; jumpParams: JumpParams; choleskyL: number[][]; garch: GarchParams } {
  const blockLength = phase === 0 ? 3 : phase === 1 ? 5 : 7;
  const rand = mulberry32(42);
  const componentRand = mulberry32(7); // separate PRNG for component noise
  const numDrivers = fittedDrivers.length;

  // ── Seasonality normalization ──────────────────────────────────────────
  // When using Quilam per-DOW averages (quilamDataMonth ≥ 0), the per-DOW
  // values already reflect the Quilam data month's absolute level.
  // Applying raw Honeybear seasonality would double-count the peak (e.g.,
  // February's high multiplier already baked into Quilam's per-DOW averages).
  //
  // Normalize: express each month RELATIVE to the data month, then dampen
  // toward 1.0 based on how much Quilam data we have.  With only 1 month
  // of Quilam data, we mostly trust the flat projection and apply only a
  // mild seasonal shape from Honeybear.
  const baseMonthMult = quilamDataMonth >= 0
    ? (monthlySeasonality[quilamDataMonth] ?? 1.0)
    : 1.0;
  function getSeasonalityMult(month: number): number {
    if (quilamDataMonth < 0) {
      // No Quilam normalization — use raw Honeybear seasonality
      return monthlySeasonality[month] ?? 1.0;
    }
    // Relative seasonal shape: this month vs data month
    const rawMult = baseMonthMult > 0.01
      ? (monthlySeasonality[month] ?? 1.0) / baseMonthMult
      : 1.0;
    // Apply Honeybear's seasonal shape relative to the Quilam data month.
    // Quilam per-DOW averages already reflect the data month's absolute level
    // (growth + seasonality baked in), so we apply the relative seasonal
    // adjustment at high weight to avoid over-projecting strong months into
    // weak ones.  A 20% flat buffer accounts for Quilam vs Honeybear
    // portfolio differences.
    const quilamWeight = 0.80;
    return (1 - quilamWeight) + quilamWeight * rawMult;
  }

  // Named driver index lookups (robust to driver order changes)
  const origIndices = fittedDrivers
    .map((fd, i) => ({ fd, i }))
    .filter(({ fd }) => fd.driver.name.startsWith("originations_"))
    .map(({ i }) => i);
  const amortIndices = fittedDrivers
    .map((fd, i) => ({ fd, i }))
    .filter(({ fd }) => fd.driver.name.startsWith("amortisation_"))
    .map(({ i }) => i);
  const cancIndices = fittedDrivers
    .map((fd, i) => ({ fd, i }))
    .filter(({ fd }) => fd.driver.name.startsWith("cancellations_"))
    .map(({ i }) => i);
  const defIndices = fittedDrivers
    .map((fd, i) => ({ fd, i }))
    .filter(({ fd }) => fd.driver.name.startsWith("defaults_"))
    .map(({ i }) => i);

  // Collect residuals
  const driverResiduals = fittedDrivers.map((fd) => fd.residuals);
  const numResiduals = Math.max(
    1,
    Math.min(...driverResiduals.map((r) => r.length))
  );

  // Generate forecast dates (UTC arithmetic to avoid DST duplicate-date bugs)
  const forecastDates: string[] = [];
  {
    const [sy, sm, sd] = startDate.split("-").map(Number);
    for (let t = 1; t <= horizon; t++) {
      const utc = new Date(Date.UTC(sy, sm - 1, sd + t));
      forecastDates.push(utc.toISOString().slice(0, 10));
    }
  }

  // ── Pass 1: Compute raw component predictions with dynamic lags ──
  const detHistories: number[][] = fittedDrivers.map((fd) => [...fd.trailingValues]);
  const detByDriver: number[][] = Array.from({ length: numDrivers }, () => []);
  const rawComponentNet: number[] = [];
  let pass1BBL = lastBBL;

  for (let t = 0; t < horizon; t++) {
    const dateStr = forecastDates[t];
    const trendIdx = trainingLength + t;
    const trendMax = trainingLength;

    // Compute activity-day DOW for bias correction lookup (T-1 convention)
    const [_fy, _fmo, _fdy] = dateStr.split("-").map(Number);
    const _fAct = new Date(Date.UTC(_fy, _fmo - 1, _fdy - 1));
    const _fDow = _fAct.getUTCDay();

    for (let di = 0; di < numDrivers; di++) {
      const fd = fittedDrivers[di];
      const correction = getCorrectionForDriverDow(biasCorrections, fd.driver.name, _fDow);
      const pred = predictDriver(fd, dateStr, phase, detHistories[di], pass1BBL, trendIdx, trendMax, t, correction);
      detByDriver[di].push(pred);

      const rawVal = invertTransform(pred, fd);
      // Prevent autoregressive lag explosion: clamp history values to a
      // plausible range (mean ± 5σ). Stops exponential feedback when
      // regression lag coefficients > 1 amplify small deviations.
      const histBound = Math.abs(fd.meanPrediction) + 5 * fd.residualStd;
      const clampedVal = Math.max(-histBound, Math.min(histBound, rawVal));
      detHistories[di].push(clampedVal);
      if (detHistories[di].length > 28) detHistories[di].shift();
    }

    // Sum all per-term drivers (rate drivers → multiply by BBL)
    let totalOrig = 0;
    for (const oi of origIndices) {
      const rawOrig = Math.max(0, invertTransform(detByDriver[oi][t], fittedDrivers[oi]));
      totalOrig += fittedDrivers[oi].driver.modelType === "rate" ? rawOrig * pass1BBL : rawOrig;
    }
    let totalAmort = 0;
    for (const ai of amortIndices) {
      const rawAmort = Math.max(0, invertTransform(detByDriver[ai][t], fittedDrivers[ai]));
      totalAmort += fittedDrivers[ai].driver.modelType === "rate" ? rawAmort * pass1BBL : rawAmort;
    }
    let totalCanc = 0;
    for (const ci of cancIndices) {
      const rawCanc = Math.max(0, invertTransform(detByDriver[ci][t], fittedDrivers[ci]));
      totalCanc += fittedDrivers[ci].driver.modelType === "rate" ? rawCanc * pass1BBL : rawCanc;
    }
    // Defaults can be negative (net cures) — no clamping
    let totalDef = 0;
    for (const di2 of defIndices) {
      const rawDef = invertTransform(detByDriver[di2][t], fittedDrivers[di2]);
      totalDef += fittedDrivers[di2].driver.modelType === "rate" ? rawDef * pass1BBL : rawDef;
    }

    const compNet = totalOrig - totalAmort - totalCanc - totalDef;
    rawComponentNet.push(compNet);
    pass1BBL = Math.max(0, pass1BBL + compNet);
  }

  // ── Pass 2: Calibrated deterministic trajectory ──
  // Quant-style calibration: the component model captures day-to-day SHAPE
  // (which weeks are stronger, lag dynamics, month-of-year effects) but its
  // LEVEL can drift from reality because the decomposition doesn't capture
  // all BBL movements.
  //
  // For each rolling 7-day window we compute:
  //   observedTarget = sum of (observedNetByDow[dow] × fMonthMult) for those 7 days
  //   componentTotal = sum of rawComponentNet for those 7 days
  //   scaleFactor = observedTarget / componentTotal
  //
  // Each day's net movement = rawComponentNet[t] × scaleFactor × bookGrowthFactor.
  //
  // Book growth factor: as the portfolio grows, absolute £ movements scale
  // proportionally (more agreements → more originations AND more amortisation).
  // bookGrowthFactor = currentBBL / startingBBL.  This compounds naturally —
  // a 10% bigger book produces 10% larger daily movements in £ terms.
  const deterministicBBL: number[] = [];
  const dailyDriverPredictions: DailyDriverPrediction[] = [];
  const calibratedNet: number[] = [];
  let detBBL = lastBBL;

  for (let t = 0; t < horizon; t++) {
    const dateStr = forecastDates[t];

    // Book growth factor: scale daily movements proportionally as BBL grows.
    // In limited-data mode (quilamDataLength < 90), disable bookGrowth: the
    // per-DOW averages already reflect the current growth level, and the
    // positive feedback loop (bigger book → bigger movements → even bigger
    // book) produces exponential growth that isn't warranted without more data.
    // The user's model shows ~linear growth, consistent with flat per-DOW
    // averages and seasonal adjustment only.
    const bookGrowth = (quilamDataLength >= 90 && lastBBL > 0) ? detBBL / lastBBL : 1.0;

    // Define a centred 7-day window around day t (clamped to horizon bounds)
    const winStart = Math.max(0, t - 3);
    const winEnd = Math.min(horizon - 1, t + 3);

    // Sum of observed-net targets for this window
    // T-1: forecast dates are snapshot-convention, activity day = date - 1
    let observedTarget = 0;
    let componentTotal = 0;
    for (let w = winStart; w <= winEnd; w++) {
      const [wy, wm, wd] = forecastDates[w].split("-").map(Number);
      const wActivity = new Date(Date.UTC(wy, wm - 1, wd - 1));
      const wDow = wActivity.getUTCDay();
      const wMonth = wActivity.getUTCMonth();
      const wMonthMult = getSeasonalityMult(wMonth);
      observedTarget += (observedNetByDow[wDow] ?? 0) * wMonthMult;
      componentTotal += rawComponentNet[w];
    }

    // T-1: activity day = forecast date - 1
    const [fy, fmo, fdy] = dateStr.split("-").map(Number);
    const fActivity = new Date(Date.UTC(fy, fmo - 1, fdy - 1));
    const fDow = fActivity.getUTCDay();
    const fMonth = fActivity.getUTCMonth();
    const fMonthMult = getSeasonalityMult(fMonth);

    // Deterministic trajectory: use observed per-DOW net BBL change from
    // Quilam actuals, scaled by monthly seasonality and book growth.
    //
    // Previous approach used ridge regression calibration (scale factor =
    // observedTarget / componentTotal), but with limited training data (<90 days)
    // the autoregressive lags in the component model compound forward, inflating
    // componentTotal while observedTarget stays fixed, causing the scale factor
    // to shrink and the trajectory to degrade over time.
    //
    // The per-DOW averages from Quilam BBL actuals are more reliable and
    // produce growth consistent with historical data.  The ridge regression
    // still drives the stochastic fan chart via MC path noise.
    let dayNet: number;
    const observedFallback = (observedNetByDow[fDow] ?? 0) * fMonthMult * bookGrowth;
    if (quilamDataLength >= 90 && Math.abs(componentTotal) > 1e-3) {
      // With sufficient Quilam data, use ridge regression calibration
      const scale = observedTarget / componentTotal;
      if (!Number.isFinite(scale) || Math.abs(scale) < 1e-4 || Math.abs(scale) > 100) {
        dayNet = observedFallback;
      } else {
        dayNet = rawComponentNet[t] * scale * bookGrowth;
      }
    } else {
      // Limited Quilam data: per-DOW averages are more stable than ridge
      // regression calibration (which degrades as autoregressive lags compound)
      dayNet = observedFallback;
    }

    // Compounding growth: originations grow at monthlyGrowthRate, but
    // because originations are much larger than the net (orig / net ≈
    // origToNetRatio), the NET grows faster than originations.  We use an
    // amplified multiplier: netGrowthMult = 1 + origToNetRatio × (origGrowth − 1).
    // bookGrowth already provides mild positive feedback (detBBL rises →
    // dayNet scales up), so we subtract that effect to avoid double-counting.
    // Applied only on positive-net days (origination-dominated); negative
    // days (weekends, outflow spikes) are left unchanged.
    //
    // When in limited-data mode (using Quilam per-DOW averages), the growth
    // amplification is disabled: the per-DOW averages already reflect the
    // current growth rate.  Applying Honeybear's growth rate on top would
    // over-predict because the per-DOW averages already capture the current
    // trajectory without assuming compounding.
    if (quilamDataLength >= 90) {
      const tOrigGrowth = Math.pow(1 + monthlyGrowthRate, t / 30);
      const rawNetGrowth = 1 + origToNetRatio * (tOrigGrowth - 1);
      // bookGrowth already amplifies dayNet; net out its contribution
      const netGrowthMult = bookGrowth > 0 ? rawNetGrowth / bookGrowth : rawNetGrowth;
      if (dayNet > 0 && netGrowthMult > 1) {
        dayNet *= netGrowthMult;
      }
    }

    calibratedNet.push(dayNet);
    detBBL = Math.max(0, detBBL + dayNet);
    deterministicBBL.push(detBBL);

    // Store per-day driver predictions (in GBP) for the decomposition UI.
    // Use per-DOW GBP averages from Quilam data instead of scaling
    // Honeybear model predictions (which can produce negative originations
    // or positive defaults when the scaling factor flips signs).

    // Component decomposition: deterministic breakdown calibrated to reconcile
    // with the BBL trajectory.  Stochastic noise belongs in the MC fan chart,
    // not in the display-layer decomposition.
    const growthMult = Math.pow(1 + monthlyGrowthRate, t / 30);

    // Self-correction ratios from previous forecast vs actual comparisons.
    const origRatio = getComponentRatio(componentRatios, "originations", fDow);
    const amortRatio = getComponentRatio(componentRatios, "amortisation", fDow);
    const cancRatio = getComponentRatio(componentRatios, "cancellations", fDow);
    const defRatio = getComponentRatio(componentRatios, "defaults", fDow);

    // Consume 4 PRNG draws to keep componentRand sequence aligned with MC paths.
    boxMullerNormal(componentRand);
    boxMullerNormal(componentRand);
    boxMullerNormal(componentRand);
    boxMullerNormal(componentRand);

    // --- Raw (uncalibrated) component GBP from per-DOW averages ---
    const rawOrigGbp = Math.max(0, (observedOrigByDow[fDow] ?? 0) * fMonthMult * bookGrowth * growthMult * origRatio);
    // Amortisation: contractual repayment, scales with book size only (not seasonal).
    const rawAmortGbp = Math.abs((observedAmortByDow[fDow] ?? 0) * bookGrowth) * amortRatio;
    const rawCancGbp = Math.abs((observedCancByDow[fDow] ?? 0) * fMonthMult * bookGrowth) * cancRatio;
    // Defaults: delinquency-driven, scales with book size only (not seasonal).
    const rawDefGbp = Math.abs((observedDefByDow[fDow] ?? 0) * bookGrowth) * defRatio;

    // Use raw per-DOW values for now; post-hoc monthly calibration (after MC)
    // will adjust absolute levels and component mix to reconcile with P50.
    const totalOrigGbp = rawOrigGbp;
    const totalAmortGbp = rawAmortGbp;
    const totalCancGbp = rawCancGbp;
    const totalDefGbp = rawDefGbp;

    // --- Counts: deterministic (no Poisson noise) ---
    // Raw counts from Honeybear per-DOW averages (post-hoc will scale these)
    const origCnt12m = Math.round((countsByDow.origination_12m[fDow] ?? 0) * fMonthMult * growthMult);
    const origCnt24m = Math.round((countsByDow.origination_24m[fDow] ?? 0) * fMonthMult * growthMult);
    const origCnt36m = Math.round((countsByDow.origination_36m[fDow] ?? 0) * fMonthMult * growthMult);
    const origCntMr = Math.round((countsByDow.origination_monthly_rolling[fDow] ?? 0) * fMonthMult * growthMult);
    const origCntMon = Math.round((countsByDow.origination_monitor[fDow] ?? 0) * fMonthMult * growthMult);
    const totalOrigCount = origCnt12m + origCnt24m + origCnt36m + origCntMr + origCntMon;

    // Cancellation counts: seasonal
    const cancCnt12m = Math.round((countsByDow.cancellation_12m[fDow] ?? 0) * fMonthMult);
    const cancCnt24m = Math.round((countsByDow.cancellation_24m[fDow] ?? 0) * fMonthMult);
    const cancCnt36m = Math.round((countsByDow.cancellation_36m[fDow] ?? 0) * fMonthMult);
    const cancCntMr = Math.round((countsByDow.cancellation_monthly_rolling[fDow] ?? 0) * fMonthMult);
    const cancCntMon = Math.round((countsByDow.cancellation_monitor[fDow] ?? 0) * fMonthMult);
    const totalCancCount = cancCnt12m + cancCnt24m + cancCnt36m + cancCntMr + cancCntMon;

    // Default counts: delinquency-driven, book-growth only (not seasonal)
    const defCnt12m = Math.round((countsByDow.default_12m[fDow] ?? 0) * bookGrowth);
    const defCnt24m = Math.round((countsByDow.default_24m[fDow] ?? 0) * bookGrowth);
    const defCnt36m = Math.round((countsByDow.default_36m[fDow] ?? 0) * bookGrowth);
    const defCntMr = Math.round((countsByDow.default_monthly_rolling[fDow] ?? 0) * bookGrowth);
    const defCntMon = Math.round((countsByDow.default_monitor[fDow] ?? 0) * bookGrowth);
    const totalDefCount = defCnt12m + defCnt24m + defCnt36m + defCntMr + defCntMon;

    const origAov = totalOrigCount > 0 ? totalOrigGbp / totalOrigCount : 0;

    // Distribute component totals across term buckets proportionally by count
    const origGbp12m = totalOrigCount > 0 ? totalOrigGbp * origCnt12m / totalOrigCount : 0;
    const origGbp24m = totalOrigCount > 0 ? totalOrigGbp * origCnt24m / totalOrigCount : 0;
    const origGbp36m = totalOrigCount > 0 ? totalOrigGbp * origCnt36m / totalOrigCount : 0;
    const origGbpMr = totalOrigCount > 0 ? totalOrigGbp * origCntMr / totalOrigCount : 0;
    const origGbpMon = totalOrigCount > 0 ? totalOrigGbp * origCntMon / totalOrigCount : 0;

    // Amortisation: distribute evenly across terms (no count basis)
    const amortGbp12m = totalAmortGbp * 0.2;
    const amortGbp24m = totalAmortGbp * 0.2;
    const amortGbp36m = totalAmortGbp * 0.2;
    const amortGbpMr = totalAmortGbp * 0.2;
    const amortGbpMon = totalAmortGbp * 0.2;

    const cancGbp12m = totalCancCount > 0 ? totalCancGbp * cancCnt12m / totalCancCount : 0;
    const cancGbp24m = totalCancCount > 0 ? totalCancGbp * cancCnt24m / totalCancCount : 0;
    const cancGbp36m = totalCancCount > 0 ? totalCancGbp * cancCnt36m / totalCancCount : 0;
    const cancGbpMr = totalCancCount > 0 ? totalCancGbp * cancCntMr / totalCancCount : 0;
    const cancGbpMon = totalCancCount > 0 ? totalCancGbp * cancCntMon / totalCancCount : 0;

    // Distribute defaults GBP across terms: proportionally by absolute count,
    // or evenly if total count is zero (avoids division by zero).
    const absDefTotal = Math.abs(defCnt12m) + Math.abs(defCnt24m) + Math.abs(defCnt36m) + Math.abs(defCntMr) + Math.abs(defCntMon);
    const defGbp12m = absDefTotal > 0 ? totalDefGbp * Math.abs(defCnt12m) / absDefTotal : totalDefGbp * 0.2;
    const defGbp24m = absDefTotal > 0 ? totalDefGbp * Math.abs(defCnt24m) / absDefTotal : totalDefGbp * 0.2;
    const defGbp36m = absDefTotal > 0 ? totalDefGbp * Math.abs(defCnt36m) / absDefTotal : totalDefGbp * 0.2;
    const defGbpMr = absDefTotal > 0 ? totalDefGbp * Math.abs(defCntMr) / absDefTotal : totalDefGbp * 0.2;
    const defGbpMon = absDefTotal > 0 ? totalDefGbp * Math.abs(defCntMon) / absDefTotal : totalDefGbp * 0.2;

    // Per-term origination metrics from DOW averages
    const tmByDow = countsByDow.term_metrics_by_dow;
    const tm12m = tmByDow["12m"]?.[fDow] ?? ZERO_TERM_METRICS;
    const tm24m = tmByDow["24m"]?.[fDow] ?? ZERO_TERM_METRICS;
    const tm36m = tmByDow["36m"]?.[fDow] ?? ZERO_TERM_METRICS;
    const tmMr = tmByDow["monthly_rolling"]?.[fDow] ?? ZERO_TERM_METRICS;
    const tmMon = tmByDow["monitor"]?.[fDow] ?? ZERO_TERM_METRICS;

    dailyDriverPredictions.push({
      date: dateStr,

      // Originations (positive)
      originations: totalOrigGbp,
      originations_12m: origGbp12m,
      originations_24m: origGbp24m,
      originations_36m: origGbp36m,
      originations_monthly_rolling: origGbpMr,
      originations_monitor: origGbpMon,
      originations_standard: origGbp12m + origGbp24m + origGbp36m,
      originations_secondary: 0,

      // Amortisation (positive = absolute amount leaving)
      amortisation: totalAmortGbp,
      amortisation_12m: amortGbp12m,
      amortisation_24m: amortGbp24m,
      amortisation_36m: amortGbp36m,
      amortisation_monthly_rolling: amortGbpMr,
      amortisation_monitor: amortGbpMon,

      // Cancellations (positive = absolute amount leaving)
      cancellations: totalCancGbp,
      cancellations_12m: cancGbp12m,
      cancellations_24m: cancGbp24m,
      cancellations_36m: cancGbp36m,
      cancellations_monthly_rolling: cancGbpMr,
      cancellations_monitor: cancGbpMon,

      // Defaults (positive = absolute amount leaving)
      defaults: totalDefGbp,
      defaults_12m: defGbp12m,
      defaults_24m: defGbp24m,
      defaults_36m: defGbp36m,
      defaults_monthly_rolling: defGbpMr,
      defaults_monitor: defGbpMon,

      bbl: detBBL,

      // Origination counts
      origination_count: totalOrigCount,
      origination_count_12m: origCnt12m,
      origination_count_24m: origCnt24m,
      origination_count_36m: origCnt36m,
      origination_count_monthly_rolling: origCntMr,
      origination_count_monitor: origCntMon,
      origination_count_standard: origCnt12m + origCnt24m + origCnt36m,
      origination_count_secondary: 0,

      // Cancellation counts
      cancellation_count: totalCancCount,
      cancellation_count_12m: cancCnt12m,
      cancellation_count_24m: cancCnt24m,
      cancellation_count_36m: cancCnt36m,
      cancellation_count_monthly_rolling: cancCntMr,
      cancellation_count_monitor: cancCntMon,

      // Default counts
      default_count: totalDefCount,
      default_count_12m: defCnt12m,
      default_count_24m: defCnt24m,
      default_count_36m: defCnt36m,
      default_count_monthly_rolling: defCntMr,
      default_count_monitor: defCntMon,

      origination_aov: Math.round(origAov),

      // Per-term origination metrics
      term_metrics_12m: tm12m,
      term_metrics_24m: tm24m,
      term_metrics_36m: tm36m,
      term_metrics_monthly_rolling: tmMr,
      term_metrics_monitor: tmMon,
    });
  }

  // ── GBM + GARCH Monte Carlo ──
  //
  // The MC simulation now uses Geometric Brownian Motion with GARCH
  // time-varying volatility:
  //
  //   log(S[t]/S[t-1]) = μ[t] - σ²[t]/2 + σ[t]·Z[t]
  //   σ²[t] = ω + α·ε²[t-1] + β·σ²[t-1]       (GARCH(1,1))
  //
  // Where μ[t] is the calibrated daily log-return (from Pass 2), and
  // σ[t] evolves based on recent shock magnitude.  This gives:
  //   - Multiplicative scaling (BBL can never go negative)
  //   - Volatility clustering (wide bands after volatile days)
  //   - Correct book-size proportionality (already in GBM framework)

  // Compute daily log-returns for the deterministic trajectory
  const detLogReturns: number[] = [];
  {
    let prevBBL_ = lastBBL;
    for (let t = 0; t < horizon; t++) {
      const nextBBL_ = deterministicBBL[t];
      detLogReturns.push(prevBBL_ > 0 ? Math.log(nextBBL_ / prevBBL_) : 0);
      prevBBL_ = nextBBL_;
    }
  }

  // Fit GARCH to the aggregate BBL log-return residuals.
  // These residuals measure how much daily BBL log-returns deviate from
  // the calibrated deterministic log-returns — the unexplained variation.
  //
  // We combine ALL driver residuals (weighted by their BBL impact) to get
  // a single aggregate residual series for GARCH fitting.
  const bblLogReturnResiduals: number[] = [];
  {
    // Approach: combine driver residuals into a single BBL-level residual.
    // For level drivers: residual is already in £ → scale to log-return by dividing by BBL.
    // For rate drivers: residual is already a rate → it IS a log-return-scale quantity.
    for (let i = 0; i < numResiduals; i++) {
      let aggregateResidual = 0;
      for (let di = 0; di < numDrivers; di++) {
        const fd = fittedDrivers[di];
        const r = driverResiduals[di][i] ?? 0;
        if (fd.driver.modelType === "rate") {
          // Rate residual is already proportional to BBL
          aggregateResidual += r;
        } else {
          // Level residual (£) → convert to BBL-proportional
          aggregateResidual += lastBBL > 0 ? r / lastBBL : 0;
        }
      }
      bblLogReturnResiduals.push(aggregateResidual);
    }
  }

  const garch = fitGarch(bblLogReturnResiduals);

  // ── Correlated MC: Cholesky factor from driver residual correlations ──
  // This ensures that when one driver has a large innovation (e.g. 12m originations
  // drop), correlated drivers (24m, 36m originations) also move in the same direction.
  const choleskyL = computeDriverCorrelationCholesky(driverResiduals, numDrivers);

  // ── Jump-Diffusion (Merton): estimate jump parameters from outliers ──
  const jumpParams = estimateJumpParams(bblLogReturnResiduals);

  // ── Regime-Switching (2-state HMM): growth vs contraction ──
  const regimeParams = fitRegimeModel(bblLogReturnResiduals);

  // Merton drift compensation: λ · E[e^J - 1] per step.
  // This ensures jumps add tail risk without biasing p50 away from the
  // calibrated deterministic trajectory.
  const jumpDriftCompensation = jumpParams.lambda > 0
    ? jumpParams.lambda * (Math.exp(jumpParams.muJ + 0.5 * jumpParams.sigmaJ * jumpParams.sigmaJ) - 1)
    : 0;

  // ── Vol dampening half-life: derived from residual autocorrelation ──
  // For a mean-reverting process, the lag-1 autocorrelation ρ relates to the
  // mean-reversion speed κ via ρ = exp(-κ). The half-life = ln(2)/κ.
  // This determines how fast uncertainty saturates instead of growing as √t.
  // Floor at 20 days (strong mean-reversion) and cap at 120 (weak).
  let volHalfLife = 45; // default
  if (bblLogReturnResiduals.length >= 10) {
    const n = bblLogReturnResiduals.length;
    const mean = bblLogReturnResiduals.reduce((a, b) => a + b, 0) / n;
    let autoNumer = 0, autoDenom = 0;
    for (let i = 1; i < n; i++) {
      autoNumer += (bblLogReturnResiduals[i] - mean) * (bblLogReturnResiduals[i - 1] - mean);
      autoDenom += (bblLogReturnResiduals[i - 1] - mean) ** 2;
    }
    const rho = autoDenom > 0 ? autoNumer / autoDenom : 0;
    if (rho > 0.01 && rho < 0.99) {
      const kappa = -Math.log(rho);
      volHalfLife = Math.max(20, Math.min(120, Math.log(2) / kappa));
    }
  }

  // ── Regime vol weight: derived from regime model quality ──
  // Weight is based on two factors:
  //   1. Vol separation: |log(σ₀/σ₁)| — how different the two regime vols are
  //   2. Transition stability: max(p00,p11) - 0.5 — how persistent regimes are
  // Product of both must be high for regime to get meaningful weight.
  // Caps at 0.30 (regime can never dominate GARCH).
  const volSep = Math.abs(Math.log(
    Math.max(regimeParams.vols[0], 1e-6) / Math.max(regimeParams.vols[1], 1e-6)
  ));
  const transStab = Math.max(
    regimeParams.transitionMatrix[0][0],
    regimeParams.transitionMatrix[1][1]
  ) - 0.5;
  const regimeWeight = Math.min(0.30, volSep * transStab * 0.15);
  const garchWeight = 1 - regimeWeight;

  const allPaths: Float64Array[] = Array.from(
    { length: horizon },
    () => new Float64Array(numPaths)
  );

  for (let p = 0; p < numPaths; p++) {
    let bbl = lastBBL;
    // Each path has its own GARCH state
    let prevEpsilon = garch.lastResidual;
    let prevSigma2 = garch.lastVariance;
    // Regime state: probability of being in growth (state 0)
    let regimeGrowthProb = regimeParams.currentRegimeProb;

    for (let t = 0; t < horizon; t++) {
      // GARCH(1,1) step: evolve volatility
      const sigma2 = garchStep(garch, prevEpsilon, prevSigma2);

      // Regime-dependent volatility: blend by regime probability
      const regimeVol = regimeGrowthProb * regimeParams.vols[0]
                      + (1 - regimeGrowthProb) * regimeParams.vols[1];

      // Blend regime vol with GARCH vol (GARCH captures short-term clustering,
      // regime captures structural shifts). Weights are derived from regime
      // model quality — clear, stable regimes get more weight.
      const blendedSigma = Math.sqrt(garchWeight * sigma2 + regimeWeight * regimeVol * regimeVol);

      // BBL-level GBM noise: single standard normal variate scaled by blended vol.
      // Note: Cholesky factor (choleskyL) is computed and returned for diagnostics
      // and potential future per-driver MC, but BBL-level GBM uses aggregate vol.
      //
      // Volatility dampening: for a lending book, BBL is mean-reverting (contractual
      // amortisation, pipeline-driven originations), so uncertainty grows slower than
      // √t. Apply a per-step dampening factor that reduces vol contribution at longer
      // horizons, reflecting the structural stability of the portfolio.
      const volDampen = 1 / Math.sqrt(1 + t / volHalfLife);
      const z = boxMullerNormal(rand);
      const epsilon = blendedSigma * volDampen * z;

      // Jump-diffusion: add Poisson jump component with drift compensation.
      // Merton correction: subtract E[e^J - 1]·λ so jumps add tail risk
      // without biasing the expected path away from the deterministic trajectory.
      const jumpComponent = sampleJump(jumpParams, rand);

      const logReturn = detLogReturns[t] + epsilon + jumpComponent - jumpDriftCompensation;

      // Multiplicative step: BBL can never go negative
      bbl = bbl * Math.exp(logReturn);
      allPaths[t][p] = bbl;

      // Update GARCH state for next step
      prevEpsilon = epsilon;
      prevSigma2 = sigma2;

      // Regime transition: update growth probability
      const stayGrowth = regimeGrowthProb * regimeParams.transitionMatrix[0][0];
      const switchToGrowth = (1 - regimeGrowthProb) * regimeParams.transitionMatrix[1][0];
      regimeGrowthProb = stayGrowth + switchToGrowth;
    }
  }

  // Extract percentiles
  const percentiles: ForecastPoint[] = forecastDates.map((date, t) => {
    const sorted = Array.from(allPaths[t]).sort((a, b) => a - b);
    return {
      date,
      p10: sorted[Math.floor(numPaths * 0.1)],
      p25: sorted[Math.floor(numPaths * 0.25)],
      p50: sorted[Math.floor(numPaths * 0.5)],
      p75: sorted[Math.floor(numPaths * 0.75)],
      p90: sorted[Math.floor(numPaths * 0.9)],
    };
  });

  // ── Post-hoc calibration: reconcile component decomposition with P50 ──
  // The raw per-DOW component averages from limited Quilam data (26 days)
  // produce incorrect absolute levels and component mix.  Calibrate at the
  // monthly level using:
  //   1. Origination target: ~7.5% of BBL per month (annual orig rate ~90%)
  //   2. Outflow proportions: ~52% amort, ~32% canc, ~16% defaults
  //   3. Net reconciliation: orig - amort - canc - def = monthly P50 change
  // DOW patterns within each month are preserved (uniform per-component scale).

  // Origination rate: annual originations as fraction of BBL.
  // Derived from portfolio turnover: originations ≈ 90% of BBL annually.
  const ANNUAL_ORIG_RATE = 0.90;
  // Gross outflow composition (amort + canc + def = 100%).
  // Reflects book structure: contractual amortisation ~52%, borrower-initiated
  // cancellations ~32%, 4+ PiA defaults/ineligibles ~16%.
  const TARGET_AMORT_SHARE = 0.52;
  const TARGET_CANC_SHARE = 0.32;
  const TARGET_DEF_SHARE = 0.16;

  // Group prediction indices by calendar month
  const monthBuckets: Record<string, number[]> = {};
  for (let t = 0; t < dailyDriverPredictions.length; t++) {
    const ym = dailyDriverPredictions[t].date.slice(0, 7);
    if (!monthBuckets[ym]) monthBuckets[ym] = [];
    monthBuckets[ym].push(t);
  }

  for (const indices of Object.values(monthBuckets)) {
    const firstT = indices[0];
    const lastT = indices[indices.length - 1];
    const p50Start = firstT === 0 ? lastBBL : percentiles[firstT - 1].p50;
    const p50End = percentiles[lastT].p50;
    const monthlyP50Change = p50End - p50Start;
    const avgBBL = (p50Start + p50End) / 2;
    const numDays = indices.length;

    // Target monthly originations based on BBL size and annual origination rate
    const targetMonthlyOrig = avgBBL * ANNUAL_ORIG_RATE * (numDays / 365);
    // Required gross outflows to reconcile: orig - outflows = P50 change
    const requiredGrossOut = targetMonthlyOrig - monthlyP50Change;

    if (requiredGrossOut <= 0) continue; // unusual: skip if P50 grows faster than originations

    // Target outflows by component
    const targetAmort = requiredGrossOut * TARGET_AMORT_SHARE;
    const targetCanc = requiredGrossOut * TARGET_CANC_SHARE;
    const targetDef = requiredGrossOut * TARGET_DEF_SHARE;

    // Sum raw monthly component totals to compute per-component scale factors
    let rawMonthlyOrig = 0, rawMonthlyAmort = 0, rawMonthlyCanc = 0, rawMonthlyDef = 0;
    let rawMonthlyOrigCount = 0, rawMonthlyCancCount = 0, rawMonthlyDefCount = 0;
    for (const t of indices) {
      const pred = dailyDriverPredictions[t];
      rawMonthlyOrig += pred.originations;
      rawMonthlyAmort += pred.amortisation;
      rawMonthlyCanc += pred.cancellations;
      rawMonthlyDef += pred.defaults;
      rawMonthlyOrigCount += pred.origination_count;
      rawMonthlyCancCount += pred.cancellation_count;
      rawMonthlyDefCount += pred.default_count;
    }

    // Per-component scale factors (preserves DOW pattern within each component)
    const origScale = rawMonthlyOrig > 0 ? targetMonthlyOrig / rawMonthlyOrig : 1;
    const amortScale = rawMonthlyAmort > 0 ? targetAmort / rawMonthlyAmort : 1;
    const cancScale = rawMonthlyCanc > 0 ? targetCanc / rawMonthlyCanc : 1;
    const defScale = rawMonthlyDef > 0 ? targetDef / rawMonthlyDef : 1;

    // Apply per-component scales to all days in this month
    for (const t of indices) {
      const pred = dailyDriverPredictions[t];

      // Scale origination GBP + per-term breakdowns
      pred.originations *= origScale;
      pred.originations_12m *= origScale;
      pred.originations_24m *= origScale;
      pred.originations_36m *= origScale;
      pred.originations_monthly_rolling *= origScale;
      pred.originations_monitor *= origScale;
      pred.originations_standard *= origScale;
      pred.originations_secondary *= origScale;

      // Scale origination counts (preserves AOV)
      pred.origination_count = Math.round(pred.origination_count * origScale);
      pred.origination_count_12m = Math.round(pred.origination_count_12m * origScale);
      pred.origination_count_24m = Math.round(pred.origination_count_24m * origScale);
      pred.origination_count_36m = Math.round(pred.origination_count_36m * origScale);
      pred.origination_count_monthly_rolling = Math.round(pred.origination_count_monthly_rolling * origScale);
      pred.origination_count_monitor = Math.round(pred.origination_count_monitor * origScale);
      pred.origination_count_standard = Math.round(pred.origination_count_standard * origScale);
      pred.origination_count_secondary = Math.round(pred.origination_count_secondary * origScale);
      pred.origination_aov = pred.origination_count > 0 ? pred.originations / pred.origination_count : 0;

      // Scale amortisation GBP
      pred.amortisation *= amortScale;
      pred.amortisation_12m *= amortScale;
      pred.amortisation_24m *= amortScale;
      pred.amortisation_36m *= amortScale;
      pred.amortisation_monthly_rolling *= amortScale;
      pred.amortisation_monitor *= amortScale;

      // Scale cancellation GBP + counts
      pred.cancellations *= cancScale;
      pred.cancellations_12m *= cancScale;
      pred.cancellations_24m *= cancScale;
      pred.cancellations_36m *= cancScale;
      pred.cancellations_monthly_rolling *= cancScale;
      pred.cancellations_monitor *= cancScale;
      pred.cancellation_count = Math.round(pred.cancellation_count * cancScale);
      pred.cancellation_count_12m = Math.round(pred.cancellation_count_12m * cancScale);
      pred.cancellation_count_24m = Math.round(pred.cancellation_count_24m * cancScale);
      pred.cancellation_count_36m = Math.round(pred.cancellation_count_36m * cancScale);
      pred.cancellation_count_monthly_rolling = Math.round(pred.cancellation_count_monthly_rolling * cancScale);
      pred.cancellation_count_monitor = Math.round(pred.cancellation_count_monitor * cancScale);

      // Scale default GBP + counts
      pred.defaults *= defScale;
      pred.defaults_12m *= defScale;
      pred.defaults_24m *= defScale;
      pred.defaults_36m *= defScale;
      pred.defaults_monthly_rolling *= defScale;
      pred.defaults_monitor *= defScale;
      pred.default_count = Math.round(pred.default_count * defScale);
      pred.default_count_12m = Math.round(pred.default_count_12m * defScale);
      pred.default_count_24m = Math.round(pred.default_count_24m * defScale);
      pred.default_count_36m = Math.round(pred.default_count_36m * defScale);
      pred.default_count_monthly_rolling = Math.round(pred.default_count_monthly_rolling * defScale);
      pred.default_count_monitor = Math.round(pred.default_count_monitor * defScale);
    }
  }

  return { percentiles, deterministicBBL, dailyDriverPredictions, regimeParams, jumpParams, choleskyL, garch };
}

// ─── Main Orchestrator ───────────────────────────────────────────────────────

/**
 * Generate a BBL forecast.
 *
 * @param trainingData — Component decomposition rows (from Honeybear or combined).
 *   Used to train driver models (originations, amortisation, etc.).
 * @param quilamActuals — Optional Quilam PPR BBL actuals. When provided, these
 *   override the `actual` series in the result AND set the Monte Carlo starting
 *   point to the last Quilam BBL. This separates "train on Honeybear components"
 *   from "forecast Quilam's BBL".
 */
export function generateForecast(
  trainingData: DailyDecompositionRow[],
  horizon: number = 210,
  numPaths: number = 10000,
  alpha: number = 0.02,
  quilamActuals?: { date: string; bbl: number }[],
  quilamDecomp?: DailyDecompositionRow[]
): ForecastResult {
  const sorted = [...trainingData].sort((a, b) =>
    a.snapshot_date.localeCompare(b.snapshot_date)
  );

  const phase = detectPhase(sorted.length);
  const blockLength = phase === 0 ? 3 : phase === 1 ? 5 : 7;

  // ── Self-correction: learn from previous forecast errors ──────────────
  // Runs EWMA bias corrections from previous forecast snapshot vs actuals.
  // Cold-start safe: returns empty corrections if no previous snapshot exists.
  let selfCorrectionResult: {
    corrections: BiasCorrection[];
    componentRatios: ComponentRatioCorrection[];
    forecastAccuracy: ForecastAccuracyRow[];
    correctionsApplied: number;
    totalObservations: number;
  };
  try {
    selfCorrectionResult = runSelfCorrection(sorted, quilamActuals);
  } catch {
    selfCorrectionResult = {
      corrections: [],
      componentRatios: [],
      forecastAccuracy: [],
      correctionsApplied: 0,
      totalObservations: 0,
    };
  }
  const biasCorrections = selfCorrectionResult.corrections;
  const componentRatios = selfCorrectionResult.componentRatios;

  // ── Observed net daily BBL change per day-of-week (recency-weighted) ────
  // The decomposition (orig - amort - canc - def) doesn't capture ALL BBL
  // movements. Instead of modelling a residual, we compute the actual
  // recency-weighted net BBL change per day-of-week (7 buckets, not just
  // weekday/weekend).  This preserves real patterns: e.g. Tue/Wed are
  // high-origination days, Mon/Fri are quieter, Sat/Sun are near-zero.
  //
  // ── Outlier exclusion bounds for daily BBL changes ───────────────────────
  // Month-end amortisation spikes (e.g. Feb 28 payments landing on the next
  // business day), data quality blips, and other anomalies produce extreme
  // daily changes that distort per-DOW averages and monthly seasonality.
  // Use IQR × 3 (conservative Tukey fence) to detect and skip outlier days
  // in all downstream training stat computations.
  let hbOutlierLo = -Infinity, hbOutlierHi = Infinity;
  {
    const changes: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      changes.push((sorted[i].bbl_total - sorted[i - 1].bbl_total) - sorted[i].defaults);
    }
    const s = [...changes].sort((a, b) => a - b);
    const q1 = s[Math.floor(s.length * 0.25)] ?? 0;
    const q3 = s[Math.floor(s.length * 0.75)] ?? 0;
    const iqr = q3 - q1;
    hbOutlierLo = q1 - 3 * iqr;
    hbOutlierHi = q3 + 3 * iqr;
  }

  // IMPORTANT: snapshot_date reflects the PREVIOUS day's state.  A row with
  // snapshot_date=Saturday captures Friday's activity.  So the BBL change
  // between snapshot[i-1] and snapshot[i] happened on the day BEFORE
  // snapshot[i].  We attribute it to (snapshot_date - 1 day)'s DOW.
  const observedNetByDow: Record<number, number> = {};
  {
    const dowWSums: Record<number, number> = {};
    const dowWTotals: Record<number, number> = {};
    for (let i = 1; i < sorted.length; i++) {
      // Honeybear's bbl_total is outstanding_principal_net, which does NOT decrease
      // when agreements default (the OP is still owed).  But Quilam's BBL DOES
      // decrease when agreements default (they become ineligible as collateral).
      // Subtract defaults from the daily change to simulate BBL-like behaviour.
      const rawChange = sorted[i].bbl_total - sorted[i - 1].bbl_total;
      const actualChange = rawChange - sorted[i].defaults;
      if (actualChange < hbOutlierLo || actualChange > hbOutlierHi) continue;
      const w = Math.exp(-alpha * (sorted.length - 1 - i));
      const [y_, m_, d_] = sorted[i].snapshot_date.split("-").map(Number);
      // Activity day = snapshot_date - 1 day
      const activityDate = new Date(Date.UTC(y_, m_ - 1, d_ - 1));
      const dow = activityDate.getUTCDay();
      dowWSums[dow] = (dowWSums[dow] ?? 0) + actualChange * w;
      dowWTotals[dow] = (dowWTotals[dow] ?? 0) + w;
    }
    // Fill all 7 days; fall back to overall mean if a DOW has no observations
    let totalWSum = 0, totalWTotal = 0;
    for (const d of Object.keys(dowWSums)) {
      totalWSum += dowWSums[Number(d)];
      totalWTotal += dowWTotals[Number(d)];
    }
    const overallMean = totalWTotal > 0 ? totalWSum / totalWTotal : 0;
    for (let dow = 0; dow < 7; dow++) {
      observedNetByDow[dow] = (dowWTotals[dow] ?? 0) > 0
        ? dowWSums[dow] / dowWTotals[dow]
        : overallMean;
    }
  }

  // ── Per-DOW component GBP averages (recency-weighted) ──────────────────
  // Used for forecast decomposition: instead of scaling Honeybear model
  // predictions (which can flip signs), use actual Quilam per-DOW averages
  // for originations, amortisation, cancellations, and defaults.
  const observedOrigByDow: Record<number, number> = {};
  const observedAmortByDow: Record<number, number> = {};
  const observedCancByDow: Record<number, number> = {};
  const observedDefByDow: Record<number, number> = {};
  {
    const compNames = ["originations", "amortisation", "cancellations", "defaults"] as const;
    const compDowWSums: Record<string, Record<number, number>> = {};
    const compDowWTotals: Record<string, Record<number, number>> = {};
    for (const c of compNames) { compDowWSums[c] = {}; compDowWTotals[c] = {}; }

    for (let i = 1; i < sorted.length; i++) {
      const row = sorted[i];
      const netChange = (row.bbl_total - sorted[i - 1].bbl_total) - row.defaults;
      if (netChange < hbOutlierLo || netChange > hbOutlierHi) continue;
      const w = Math.exp(-alpha * (sorted.length - 1 - i));
      const [y_, m_, d_] = row.snapshot_date.split("-").map(Number);
      const activityDate = new Date(Date.UTC(y_, m_ - 1, d_ - 1));
      const dow = activityDate.getUTCDay();

      for (const c of compNames) {
        const val = row[c] as number;
        compDowWSums[c][dow] = (compDowWSums[c][dow] ?? 0) + val * w;
        compDowWTotals[c][dow] = (compDowWTotals[c][dow] ?? 0) + w;
      }
    }

    for (const c of compNames) {
      let totalS = 0, totalW = 0;
      for (const d of Object.keys(compDowWSums[c])) {
        totalS += compDowWSums[c][Number(d)];
        totalW += compDowWTotals[c][Number(d)];
      }
      const overall = totalW > 0 ? totalS / totalW : 0;
      const target = c === "originations" ? observedOrigByDow
        : c === "amortisation" ? observedAmortByDow
        : c === "cancellations" ? observedCancByDow
        : observedDefByDow;
      for (let dow = 0; dow < 7; dow++) {
        target[dow] = (compDowWTotals[c][dow] ?? 0) > 0
          ? compDowWSums[c][dow] / compDowWTotals[c][dow]
          : overall;
      }
    }
  }

  // ── Blend Honeybear + Quilam per-DOW component patterns ──────────────────
  // Honeybear provides longer history (90+ days, recency-weighted) for robust
  // DOW patterns; Quilam provides recent BBL-level actuals (26 days) that
  // capture current structural shifts.  Blend both, normalised to the same
  // scale, weighted by sample size.  Post-hoc calibration sets absolute
  // levels, so only the relative DOW shape matters here.
  if (quilamDecomp && quilamDecomp.length > 2) {
    const compNames = ["originations", "amortisation", "cancellations", "defaults"] as const;
    const qdDowSums: Record<string, Record<number, number>> = {};
    const qdDowCounts: Record<string, Record<number, number>> = {};
    for (const c of compNames) { qdDowSums[c] = {}; qdDowCounts[c] = {}; }

    for (const row of quilamDecomp) {
      const [y_, m_, d_] = row.snapshot_date.split("-").map(Number);
      const actDate = new Date(Date.UTC(y_, m_ - 1, d_ - 1));
      const dow = actDate.getUTCDay();
      for (const c of compNames) {
        const val = row[c] as number;
        qdDowSums[c][dow] = (qdDowSums[c][dow] ?? 0) + val;
        qdDowCounts[c][dow] = (qdDowCounts[c][dow] ?? 0) + 1;
      }
    }

    // Blend weight: proportional to sample size, capped at 0.80
    const hbDays = sorted.length - 1; // Honeybear observation count
    const qdDays = quilamDecomp.length;
    const quilamBlendW = Math.min(qdDays / (qdDays + hbDays), 0.80);

    const targets: Record<string, Record<number, number>> = {
      originations: observedOrigByDow,
      amortisation: observedAmortByDow,
      cancellations: observedCancByDow,
      defaults: observedDefByDow,
    };

    for (const c of compNames) {
      const target = targets[c];

      // Honeybear overall mean (already set in target from previous block)
      let hbSum = 0, hbCount = 0;
      for (let dow = 0; dow < 7; dow++) {
        hbSum += Math.abs(target[dow] ?? 0);
        hbCount++;
      }
      const hbMean = hbCount > 0 ? hbSum / hbCount : 1;

      // Quilam overall mean (for normalisation to same scale)
      let qdSum = 0, qdCount = 0;
      for (let dow = 0; dow < 7; dow++) {
        if ((qdDowCounts[c][dow] ?? 0) >= 2) {
          qdSum += Math.abs(qdDowSums[c][dow] / qdDowCounts[c][dow]);
          qdCount++;
        }
      }
      const qdMean = qdCount > 0 ? qdSum / qdCount : hbMean;

      // Scale factor to bring Honeybear values to Quilam level
      const hbToQdScale = hbMean > 0 ? qdMean / hbMean : 1;

      for (let dow = 0; dow < 7; dow++) {
        if ((qdDowCounts[c][dow] ?? 0) >= 2) {
          const qdAvg = qdDowSums[c][dow] / qdDowCounts[c][dow];
          const hbScaled = (target[dow] ?? 0) * hbToQdScale;
          // Weighted blend: Quilam × w + Honeybear(scaled) × (1-w)
          target[dow] = quilamBlendW * qdAvg + (1 - quilamBlendW) * hbScaled;
        }
        // DOWs without Quilam data: keep Honeybear value (already set), scaled to Quilam level
        else {
          target[dow] = (target[dow] ?? 0) * hbToQdScale;
        }
      }
    }
  }

  // ── Per-DOW component CV for stochastic decomposition ─────────────────
  // Computes coefficient of variation (std / |mean|) per DOW for each
  // component.  Used in Pass 2 to add realistic day-to-day noise so the
  // component chart doesn't repeat identically every week.
  const componentCV = {
    orig: {} as Record<number, number>,
    amort: {} as Record<number, number>,
    canc: {} as Record<number, number>,
    defStd: {} as Record<number, number>, // additive std, not CV
  };
  {
    const dowVals = {
      o: Array.from({ length: 7 }, () => [] as number[]),
      a: Array.from({ length: 7 }, () => [] as number[]),
      c: Array.from({ length: 7 }, () => [] as number[]),
      d: Array.from({ length: 7 }, () => [] as number[]),
    };
    if (quilamDecomp && quilamDecomp.length > 2) {
      for (const row of quilamDecomp) {
        const [y_, m_, d_] = row.snapshot_date.split("-").map(Number);
        const dow = new Date(Date.UTC(y_, m_ - 1, d_ - 1)).getUTCDay();
        dowVals.o[dow].push(row.originations as number);
        dowVals.a[dow].push(Math.abs(row.amortisation as number));
        dowVals.c[dow].push(Math.abs(row.cancellations as number));
        dowVals.d[dow].push(row.defaults as number);
      }
    }
    const cvFromArr = (arr: number[], fallback: number) => {
      if (arr.length < 2) return fallback;
      const m = arr.reduce((a, b) => a + b, 0) / arr.length;
      const v = arr.reduce((s, x) => s + (x - m) ** 2, 0) / arr.length;
      return Math.abs(m) > 1e-6 ? Math.min(1.5, Math.sqrt(v) / Math.abs(m)) : fallback;
    };
    const stdFromArr = (arr: number[], fallback: number) => {
      if (arr.length < 2) return fallback;
      const m = arr.reduce((a, b) => a + b, 0) / arr.length;
      return Math.sqrt(arr.reduce((s, x) => s + (x - m) ** 2, 0) / arr.length);
    };
    for (let dow = 0; dow < 7; dow++) {
      componentCV.orig[dow] = cvFromArr(dowVals.o[dow], 0.3);
      componentCV.amort[dow] = cvFromArr(dowVals.a[dow], 0.15);
      componentCV.canc[dow] = cvFromArr(dowVals.c[dow], 0.4);
      componentCV.defStd[dow] = stdFromArr(dowVals.d[dow], Math.abs(observedDefByDow[dow] ?? 0) * 0.5);
    }
  }

  // ── Monthly seasonality multipliers (recency-weighted) ───────────────────
  // Compute per-month average daily BBL change, then express each month as a
  // multiplier relative to the overall weighted average.  This captures
  // commercial patterns: e.g. Q4 (Nov/Dec) is peak device sales, Apr is slow.
  // Multiplier = monthAvg / overallAvg.  Months with no data get 1.0.
  // Same T-1 adjustment: activity month = snapshot_date - 1 day.
  const monthlySeasonality: Record<number, number> = {};
  {
    const monthWSums: Record<number, number> = {};
    const monthWTotals: Record<number, number> = {};
    const monthRawCounts: Record<number, number> = {};
    let globalWSum = 0, globalWTotal = 0;
    for (let i = 1; i < sorted.length; i++) {
      // Same default adjustment as observedNetByDow
      const rawChange = sorted[i].bbl_total - sorted[i - 1].bbl_total;
      const actualChange = rawChange - sorted[i].defaults;
      if (actualChange < hbOutlierLo || actualChange > hbOutlierHi) continue;
      const w = Math.exp(-alpha * (sorted.length - 1 - i));
      const [y_, m_, d_] = sorted[i].snapshot_date.split("-").map(Number);
      // Activity day = snapshot_date - 1
      const activityDate = new Date(Date.UTC(y_, m_ - 1, d_ - 1));
      const month = activityDate.getUTCMonth(); // 0-indexed
      monthWSums[month] = (monthWSums[month] ?? 0) + actualChange * w;
      monthWTotals[month] = (monthWTotals[month] ?? 0) + w;
      monthRawCounts[month] = (monthRawCounts[month] ?? 0) + 1;
      globalWSum += actualChange * w;
      globalWTotal += w;
    }
    const globalMean = globalWTotal > 0 ? globalWSum / globalWTotal : 1;
    // Require ≥14 days of observations before fully trusting a month's multiplier.
    // Months with fewer observations are blended toward 1.0 to avoid letting a
    // handful of anomalous days (e.g. month-end amortisation spikes) distort
    // the seasonal shape.
    const MIN_SEASON_OBS = 14;
    for (let m = 0; m < 12; m++) {
      if ((monthWTotals[m] ?? 0) > 0 && Math.abs(globalMean) > 1e-6) {
        const monthMean = monthWSums[m] / monthWTotals[m];
        const rawMult = Math.max(0.3, Math.min(3.0, monthMean / globalMean));
        const obsCount = monthRawCounts[m] ?? 0;
        const blendW = Math.min(1.0, obsCount / MIN_SEASON_OBS);
        monthlySeasonality[m] = 1.0 + (rawMult - 1.0) * blendW;
      } else {
        monthlySeasonality[m] = 1.0;
      }
    }
  }

  // ── Origination growth rate (compounding monthly) ──────────────────────
  // Split training data into older / recent halves, compute recency-weighted
  // average daily origination GBP for each half, then derive the implied
  // monthly growth rate.  This lets the forecast compound growth forward
  // so that April/May can exceed Feb/March when growth outweighs seasonality.
  let monthlyGrowthRate = 0;
  {
    const midpoint = Math.floor(sorted.length / 2);
    const daySpan = sorted.length - 1;
    let olderOrigW = 0, olderOrigTotal = 0;
    let recentOrigW = 0, recentOrigTotal = 0;

    for (let i = 1; i < sorted.length; i++) {
      const w = Math.exp(-alpha * (sorted.length - 1 - i));
      const orig = sorted[i].originations;
      if (i < midpoint) {
        olderOrigW += orig * w;
        olderOrigTotal += w;
      } else {
        recentOrigW += orig * w;
        recentOrigTotal += w;
      }
    }

    const olderMean = olderOrigTotal > 0 ? olderOrigW / olderOrigTotal : 0;
    const recentMean = recentOrigTotal > 0 ? recentOrigW / recentOrigTotal : 0;

    if (olderMean > 0 && recentMean > 0) {
      // Half-period in months
      const halfMonths = (daySpan / 2) / 30;
      if (halfMonths > 0) {
        // Growth rate per month: (recent/older)^(1/halfMonths) - 1
        monthlyGrowthRate = Math.pow(recentMean / olderMean, 1 / halfMonths) - 1;
        // Clamp to [-5%, +15%] per month to prevent extreme extrapolation
        monthlyGrowthRate = Math.max(-0.05, Math.min(0.15, monthlyGrowthRate));
      }
    }
  }

  // ── Origination-to-net ratio ──────────────────────────────────────────
  // Originations (inflows) are much larger than the net BBL change
  // (originations − amort − canc − def).  When originations grow at g%/month,
  // the NET grows at roughly (origToNetRatio × g)% because outflows are
  // relatively stable.  We compute this ratio from the Honeybear training data
  // (same scale for both orig and net) so we can amplify the growth multiplier
  // correctly when applied to the calibrated net trajectory.
  let origToNetRatio = 1;
  {
    const weekdayOrigSum = [1, 2, 3, 4, 5].reduce((s, d) => s + (observedOrigByDow[d] ?? 0), 0);
    const weekdayNetSum = [1, 2, 3, 4, 5].reduce((s, d) => s + (observedNetByDow[d] ?? 0), 0);
    // Only amplify when the net is a meaningful fraction of originations.
    // For very small nets (mature/flat books), the ratio would be extreme
    // and produce unrealistic growth amplification.
    const netIsSignificant = weekdayNetSum > 0 && weekdayNetSum > weekdayOrigSum * 0.05;
    if (netIsSignificant && weekdayOrigSum > 0) {
      origToNetRatio = Math.min(6, weekdayOrigSum / weekdayNetSum);
    }
  }

  // ── Per-DOW agreement counts, AOV and term metrics (recency-weighted, per term) ─
  const countsByDow: CountsByDow = {
    origination_12m: {}, origination_24m: {}, origination_36m: {},
    origination_monthly_rolling: {}, origination_monitor: {},
    origination_aov_12m: {}, origination_aov_24m: {}, origination_aov_36m: {},
    origination_aov_monthly_rolling: {}, origination_aov_monitor: {},
    cancellation_12m: {}, cancellation_24m: {}, cancellation_36m: {},
    cancellation_monthly_rolling: {}, cancellation_monitor: {},
    default_12m: {}, default_24m: {}, default_36m: {},
    default_monthly_rolling: {}, default_monitor: {},
    term_metrics_by_dow: {},
  };
  {
    const termBuckets = TERM_BUCKETS;

    // Accumulators for origination counts and AOV per term
    const origCntWSums: Record<string, Record<number, number>> = {};
    const origCntWTotals: Record<string, Record<number, number>> = {};
    const origAovWSums: Record<string, Record<number, number>> = {};
    const origAovWTotals: Record<string, Record<number, number>> = {};
    // Accumulators for cancellation counts per term
    const cancCntWSums: Record<string, Record<number, number>> = {};
    const cancCntWTotals: Record<string, Record<number, number>> = {};
    // Accumulators for default counts per term
    const defCntWSums: Record<string, Record<number, number>> = {};
    const defCntWTotals: Record<string, Record<number, number>> = {};
    // Accumulators for per-term origination metrics (aov, monthly_payment, device_rv, yield_pct)
    const tmWSums: Record<string, Record<number, { aov: number; mp: number; rv: number; yld: number }>> = {};
    const tmWTotals: Record<string, Record<number, number>> = {};

    for (const tb of termBuckets) {
      origCntWSums[tb] = {}; origCntWTotals[tb] = {};
      origAovWSums[tb] = {}; origAovWTotals[tb] = {};
      cancCntWSums[tb] = {}; cancCntWTotals[tb] = {};
      defCntWSums[tb] = {}; defCntWTotals[tb] = {};
      tmWSums[tb] = {}; tmWTotals[tb] = {};
    }

    for (let i = 1; i < sorted.length; i++) {
      const row = sorted[i];
      const w = Math.exp(-alpha * (sorted.length - 1 - i));
      const [y_, m_, d_] = row.snapshot_date.split("-").map(Number);
      const activityDate = new Date(Date.UTC(y_, m_ - 1, d_ - 1));
      const dow = activityDate.getUTCDay();

      for (const tb of termBuckets) {
        // Origination counts
        const origCntField = `origination_count_${tb}` as keyof DailyDecompositionRow;
        const origCnt = row[origCntField] as number;
        origCntWSums[tb][dow] = (origCntWSums[tb][dow] ?? 0) + origCnt * w;
        origCntWTotals[tb][dow] = (origCntWTotals[tb][dow] ?? 0) + w;

        // Origination AOV — accumulate weighted GBP and weighted counts separately
        if (origCnt > 0) {
          const origValField = `originations_${tb}` as keyof DailyDecompositionRow;
          const origVal = row[origValField] as number;
          origAovWSums[tb][dow] = (origAovWSums[tb][dow] ?? 0) + origVal * w;
          origAovWTotals[tb][dow] = (origAovWTotals[tb][dow] ?? 0) + origCnt * w;
        }

        // Cancellation counts
        const cancCntField = `cancellation_count_${tb}` as keyof DailyDecompositionRow;
        const cancCnt = row[cancCntField] as number;
        cancCntWSums[tb][dow] = (cancCntWSums[tb][dow] ?? 0) + cancCnt * w;
        cancCntWTotals[tb][dow] = (cancCntWTotals[tb][dow] ?? 0) + w;

        // Default counts
        const defCntField = `default_count_${tb}` as keyof DailyDecompositionRow;
        const defCnt = row[defCntField] as number;
        defCntWSums[tb][dow] = (defCntWSums[tb][dow] ?? 0) + defCnt * w;
        defCntWTotals[tb][dow] = (defCntWTotals[tb][dow] ?? 0) + w;

        // Per-term origination metrics
        const tmField = `term_metrics_${tb}` as keyof DailyDecompositionRow;
        const tm = row[tmField] as TermMetrics;
        if (origCnt > 0 && tm) {
          const prev = tmWSums[tb][dow] ?? { aov: 0, mp: 0, rv: 0, yld: 0 };
          tmWSums[tb][dow] = {
            aov: prev.aov + tm.aov * w,
            mp: prev.mp + tm.monthly_payment * w,
            rv: prev.rv + tm.device_rv * w,
            yld: prev.yld + tm.yield_pct * w,
          };
          tmWTotals[tb][dow] = (tmWTotals[tb][dow] ?? 0) + w;
        }
      }
    }

    // Compute per-term, per-DOW means with overall fallbacks
    for (const tb of termBuckets) {
      // Origination counts
      let totalCnt = 0, totalW = 0;
      for (const d of Object.keys(origCntWSums[tb])) {
        totalCnt += origCntWSums[tb][Number(d)]; totalW += origCntWTotals[tb][Number(d)];
      }
      const overallOrigCnt = totalW > 0 ? totalCnt / totalW : 0;

      // Origination AOV (weighted GBP / weighted count)
      let totalOrigGbpW = 0, totalOrigCntW = 0;
      for (const d of Object.keys(origAovWSums[tb])) {
        totalOrigGbpW += origAovWSums[tb][Number(d)]; totalOrigCntW += origAovWTotals[tb][Number(d)];
      }
      const overallAov = totalOrigCntW > 0 ? totalOrigGbpW / totalOrigCntW : 0;

      // Cancellation counts
      let totalCancCnt = 0, totalCancW = 0;
      for (const d of Object.keys(cancCntWSums[tb])) {
        totalCancCnt += cancCntWSums[tb][Number(d)]; totalCancW += cancCntWTotals[tb][Number(d)];
      }
      const overallCancCnt = totalCancW > 0 ? totalCancCnt / totalCancW : 0;

      // Default counts
      let totalDefCnt = 0, totalDefW = 0;
      for (const d of Object.keys(defCntWSums[tb])) {
        totalDefCnt += defCntWSums[tb][Number(d)]; totalDefW += defCntWTotals[tb][Number(d)];
      }
      const overallDefCnt = totalDefW > 0 ? totalDefCnt / totalDefW : 0;

      // Term metrics overall fallback
      let tmOverall = { aov: 0, mp: 0, rv: 0, yld: 0 };
      let tmOverallW = 0;
      for (const d of Object.keys(tmWSums[tb])) {
        const v = tmWSums[tb][Number(d)];
        tmOverall.aov += v.aov; tmOverall.mp += v.mp;
        tmOverall.rv += v.rv; tmOverall.yld += v.yld;
        tmOverallW += tmWTotals[tb][Number(d)];
      }

      const origCntKey = `origination_${tb}` as keyof CountsByDow;
      const origAovKey = `origination_aov_${tb}` as keyof CountsByDow;
      const cancCntKey = `cancellation_${tb}` as keyof CountsByDow;
      const defCntKey = `default_${tb}` as keyof CountsByDow;

      if (!countsByDow.term_metrics_by_dow[tb]) {
        countsByDow.term_metrics_by_dow[tb] = {};
      }

      for (let dow = 0; dow < 7; dow++) {
        (countsByDow[origCntKey] as Record<number, number>)[dow] =
          (origCntWTotals[tb][dow] ?? 0) > 0 ? origCntWSums[tb][dow] / origCntWTotals[tb][dow] : overallOrigCnt;
        (countsByDow[origAovKey] as Record<number, number>)[dow] =
          (origAovWTotals[tb][dow] ?? 0) > 0 ? origAovWSums[tb][dow] / origAovWTotals[tb][dow] : overallAov;
        (countsByDow[cancCntKey] as Record<number, number>)[dow] =
          (cancCntWTotals[tb][dow] ?? 0) > 0 ? cancCntWSums[tb][dow] / cancCntWTotals[tb][dow] : overallCancCnt;
        (countsByDow[defCntKey] as Record<number, number>)[dow] =
          (defCntWTotals[tb][dow] ?? 0) > 0 ? defCntWSums[tb][dow] / defCntWTotals[tb][dow] : overallDefCnt;

        // Term metrics per DOW
        const tmW = tmWTotals[tb][dow] ?? 0;
        if (tmW > 0) {
          const s = tmWSums[tb][dow];
          countsByDow.term_metrics_by_dow[tb][dow] = {
            aov: s.aov / tmW,
            monthly_payment: s.mp / tmW,
            device_rv: s.rv / tmW,
            yield_pct: s.yld / tmW,
          };
        } else if (tmOverallW > 0) {
          countsByDow.term_metrics_by_dow[tb][dow] = {
            aov: tmOverall.aov / tmOverallW,
            monthly_payment: tmOverall.mp / tmOverallW,
            device_rv: tmOverall.rv / tmOverallW,
            yield_pct: tmOverall.yld / tmOverallW,
          };
        } else {
          countsByDow.term_metrics_by_dow[tb][dow] = { ...ZERO_TERM_METRICS };
        }
      }
    }
  }

  // ── Override per-DOW counts with Quilam decomposition ───────────────────
  // Same pattern as the GBP override above: Honeybear per-term counts may be
  // very different from Quilam's.  E.g. Honeybear default counts per DOW are
  // tiny fractions (round to 0) while Quilam has real default activity.
  // This ensures counts and GBP values are consistent in the decomposition.
  if (quilamDecomp && quilamDecomp.length > 2) {
    const termBucketsQ = TERM_BUCKETS;
    const countFields = ["origination_count", "cancellation_count", "default_count"] as const;
    const countKeyPrefixes = ["origination", "cancellation", "default"] as const;

    // Accumulate per-term, per-DOW count sums and observation counts from Quilam
    const qdCntSums: Record<string, Record<string, Record<number, number>>> = {};
    const qdCntObs: Record<string, Record<string, Record<number, number>>> = {};
    for (const prefix of countKeyPrefixes) {
      qdCntSums[prefix] = {};
      qdCntObs[prefix] = {};
      for (const tb of termBucketsQ) {
        qdCntSums[prefix][tb] = {};
        qdCntObs[prefix][tb] = {};
      }
    }

    for (const row of quilamDecomp) {
      const [y_, m_, d_] = row.snapshot_date.split("-").map(Number);
      const actDate = new Date(Date.UTC(y_, m_ - 1, d_ - 1));
      const dow = actDate.getUTCDay();
      for (let ci = 0; ci < countFields.length; ci++) {
        const prefix = countKeyPrefixes[ci];
        const fieldBase = countFields[ci];
        for (const tb of termBucketsQ) {
          const field = `${fieldBase}_${tb}` as keyof DailyDecompositionRow;
          const val = (row[field] as number) ?? 0;
          qdCntSums[prefix][tb][dow] = (qdCntSums[prefix][tb][dow] ?? 0) + val;
          qdCntObs[prefix][tb][dow] = (qdCntObs[prefix][tb][dow] ?? 0) + 1;
        }
      }
    }

    // Override per-term, per-DOW counts where Quilam has ≥ 2 observations
    for (let ci = 0; ci < countKeyPrefixes.length; ci++) {
      const prefix = countKeyPrefixes[ci];
      for (const tb of termBucketsQ) {
        const cKey = `${prefix}_${tb}` as keyof CountsByDow;
        for (let dow = 0; dow < 7; dow++) {
          const obs = qdCntObs[prefix][tb][dow] ?? 0;
          if (obs >= 2) {
            (countsByDow[cKey] as Record<number, number>)[dow] =
              qdCntSums[prefix][tb][dow] / obs;
          }
        }
      }
    }
  }

  // Fit each driver — also pass rawValues so trailingValues can seed forecast lags
  const fittedDrivers: FittedDriver[] = DRIVER_CONFIGS.map((driverConfig) => {
    const featureRows = buildFeatures(sorted, driverConfig);
    // Compute raw values for trailing buffer (same logic as buildFeatures)
    const rawVals: number[] = sorted.map((row, i) => {
      if (driverConfig.modelType === "rate") {
        const prevBBL = i > 0 ? sorted[i - 1].bbl_total : sorted[i].bbl_total;
        if (prevBBL <= 0) return 0;
        return row[driverConfig.name] / prevBBL;
      }
      return row[driverConfig.name] as number;
    });
    return fitDriver(featureRows, driverConfig, phase, alpha, rawVals, sorted);
  });

  // Determine starting BBL and start date for Monte Carlo.
  // If quilamActuals are provided, use the last Quilam BBL value.
  // Otherwise fall back to the last training data row (same-portfolio mode).
  const lastTrainingRow = sorted[sorted.length - 1];
  const sortedQuilam = quilamActuals
    ? [...quilamActuals].sort((a, b) => a.date.localeCompare(b.date))
    : null;
  const lastBBL = sortedQuilam && sortedQuilam.length > 0
    ? sortedQuilam[sortedQuilam.length - 1].bbl
    : lastTrainingRow.bbl_total;
  const startDate = sortedQuilam && sortedQuilam.length > 0
    ? sortedQuilam[sortedQuilam.length - 1].date
    : lastTrainingRow.snapshot_date;

  // ── Bayesian drift update ─────────────────────────────────────────────────
  // Prior: daily log-return drift from Honeybear training data (recency-weighted)
  // Likelihood: observed Quilam daily log-returns (if actuals available)
  // Posterior: precision-weighted blend → tighter, more accurate drift estimate
  //
  // This means: if Quilam is growing faster/slower than Honeybear, the drift
  // automatically shifts toward Quilam's observed rate.  As more Quilam days
  // accumulate, the posterior narrows and relies less on the Honeybear prior.
  let bayesianDriftAdjustment = 1.0; // multiplier on per-DOW observed net
  {
    // Compute prior drift from training (Honeybear) log-returns.
    // Use default-adjusted balance: Honeybear's OP doesn't drop when agreements
    // default, but BBL does. Subtract cumulative defaults for BBL-like log-returns.
    const trainingLogReturns: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const prevBBL = sorted[i - 1].bbl_total;
      // BBL-like balance for current day = OP balance minus defaults
      const currBBLAdjusted = sorted[i].bbl_total - sorted[i].defaults;
      if (prevBBL > 0 && currBBLAdjusted > 0) {
        trainingLogReturns.push(Math.log(currBBLAdjusted / prevBBL));
      }
    }
    if (trainingLogReturns.length > 1 && sortedQuilam && sortedQuilam.length > 2) {
      // Recency-weighted mean of training log-returns
      let priorWSum = 0, priorWTotal = 0;
      trainingLogReturns.forEach((lr, i) => {
        const w = Math.exp(-alpha * (trainingLogReturns.length - 1 - i));
        priorWSum += lr * w;
        priorWTotal += w;
      });
      const priorMu = priorWTotal > 0 ? priorWSum / priorWTotal : 0;
      const priorVar = trainingLogReturns.reduce(
        (s, r) => s + (r - priorMu) ** 2, 0
      ) / trainingLogReturns.length;
      const priorPrecision = trainingLogReturns.length / Math.max(priorVar, 1e-12);

      // Quilam observed log-returns
      const quilamLogReturns: number[] = [];
      for (let i = 1; i < sortedQuilam.length; i++) {
        if (sortedQuilam[i - 1].bbl > 0 && sortedQuilam[i].bbl > 0) {
          quilamLogReturns.push(Math.log(sortedQuilam[i].bbl / sortedQuilam[i - 1].bbl));
        }
      }

      if (quilamLogReturns.length > 0 && Math.abs(priorMu) > 1e-10) {
        const posterior = bayesianDriftUpdate(priorMu, priorPrecision, quilamLogReturns);
        // Only compute ratio when both drifts have the same sign and posterior is non-zero.
        // When signs differ (e.g. training shows contraction but Quilam grows), the
        // multiplicative ratio is meaningless — leave adjustment at 1.0.
        if (Math.sign(posterior.muPosterior) === Math.sign(priorMu) && Math.abs(posterior.muPosterior) > 1e-10) {
          bayesianDriftAdjustment = posterior.muPosterior / priorMu;
          // Symmetric clamp in log-space: [1/3, 3] → [0.33, 3.0]
          const logAdj = Math.log(bayesianDriftAdjustment);
          const logCap = Math.log(3.0);
          bayesianDriftAdjustment = Math.exp(Math.max(-logCap, Math.min(logCap, logAdj)));
        }
      }
    }
  }

  // ── Per-DOW calibration using Quilam BBL actuals ───────────────────────
  // When we have Quilam BBL data, compute per-DOW average daily changes
  // directly from Quilam.  This gives us the ACTUAL Saturday/Sunday patterns
  // For DOWs with Quilam observations: use Quilam directly.
  // For DOWs without Quilam observations: fall back to Honeybear × drift.
  const adjustedNetByDow: Record<number, number> = {};
  if (sortedQuilam && sortedQuilam.length > 2) {
    const quilamDowChanges: Record<number, number[]> = {};
    for (let i = 1; i < sortedQuilam.length; i++) {
      const change = sortedQuilam[i].bbl - sortedQuilam[i - 1].bbl;
      const [y_, m_, d_] = sortedQuilam[i].date.split("-").map(Number);
      const actDate = new Date(Date.UTC(y_, m_ - 1, d_ - 1));
      const dow = actDate.getUTCDay();
      if (!quilamDowChanges[dow]) quilamDowChanges[dow] = [];
      quilamDowChanges[dow].push(change);
    }

    for (let dow = 0; dow < 7; dow++) {
      const changes = quilamDowChanges[dow] ?? [];
      if (changes.length >= 2) {
        // Use trimmed mean: drop the min and max when ≥4 observations to exclude
        // outliers such as month-end amortisation spikes deferred from weekends.
        const sortedChanges = [...changes].sort((a, b) => a - b);
        const trimmed = sortedChanges.length >= 4
          ? sortedChanges.slice(1, sortedChanges.length - 1)
          : sortedChanges;
        adjustedNetByDow[dow] = trimmed.reduce((s, v) => s + v, 0) / trimmed.length;
      } else {
        adjustedNetByDow[dow] = (observedNetByDow[dow] ?? 0) * bayesianDriftAdjustment;
      }
    }
  } else {
    for (let dow = 0; dow < 7; dow++) {
      adjustedNetByDow[dow] = (observedNetByDow[dow] ?? 0) * bayesianDriftAdjustment;
    }
  }

  // Determine the dominant month of Quilam per-DOW data (for seasonality normalization).
  // When Quilam overrides all 7 DOWs, the per-DOW averages already reflect this month's level.
  let quilamDataMonth = -1;
  if (sortedQuilam && sortedQuilam.length > 2) {
    // Find the most common activity month in the Quilam data
    const monthCounts: Record<number, number> = {};
    for (let i = 1; i < sortedQuilam.length; i++) {
      const [y_, m_, d_] = sortedQuilam[i].date.split("-").map(Number);
      const actDate = new Date(Date.UTC(y_, m_ - 1, d_ - 1));
      const month = actDate.getUTCMonth();
      monthCounts[month] = (monthCounts[month] ?? 0) + 1;
    }
    let maxCount = 0;
    for (const [m, c] of Object.entries(monthCounts)) {
      if (c > maxCount) {
        maxCount = c;
        quilamDataMonth = Number(m);
      }
    }
  }

  // Run Monte Carlo
  const { percentiles, dailyDriverPredictions, regimeParams, jumpParams, choleskyL, garch } = runMonteCarlo(
    fittedDrivers,
    lastBBL,
    horizon,
    numPaths,
    phase,
    startDate,
    sorted.length,
    adjustedNetByDow,
    monthlySeasonality,
    countsByDow,
    biasCorrections,
    observedOrigByDow,
    observedAmortByDow,
    observedCancByDow,
    observedDefByDow,
    monthlyGrowthRate,
    origToNetRatio,
    componentRatios,
    quilamDataMonth,
    sortedQuilam ? sortedQuilam.length : 0,
    componentCV
  );

  // Build actuals — prefer Quilam BBL when available
  const actual = sortedQuilam && sortedQuilam.length > 0
    ? sortedQuilam
    : sorted.map((r) => ({
        date: r.snapshot_date,
        bbl: r.bbl_total,
      }));

  // Build component summaries (all drivers now use transform: "none",
  // so values are already in real-world units)
  const components: ComponentForecast[] = fittedDrivers.map((fd) => ({
    driver: fd.driver.name,
    meanDaily: fd.meanPrediction,
    weekdayMean: fd.weekdayMean,
    weekendMean: fd.weekendMean,
    modelType: fd.driver.modelType,
  }));

  // Build diagnostics
  const coefficients = {} as Record<DriverName, Record<string, number>>;
  const rSquared = {} as Record<DriverName, number>;
  const residualStats = {} as Record<
    DriverName,
    { mean: number; stddev: number; skewness: number }
  >;

  for (const fd of fittedDrivers) {
    coefficients[fd.driver.name] = fd.coefficients;
    rSquared[fd.driver.name] = fd.rSquared;
    const n = fd.residuals.length;
    const skewness =
      n > 0 && fd.residualStd > 0
        ? fd.residuals.reduce(
            (s, r) => s + ((r - fd.residualMean) / fd.residualStd) ** 3,
            0
          ) / n
        : 0;
    residualStats[fd.driver.name] = {
      mean: fd.residualMean,
      stddev: fd.residualStd,
      skewness,
    };
  }

  // Report Quilam BBL days when available — that's the true maturity indicator
  const reportedTrainingDays = sortedQuilam && sortedQuilam.length > 0
    ? sortedQuilam.length
    : sorted.length;
  const honeybearTrainingDays = sorted.length;

  // Build top-N correlation pairs for diagnostics (top 10 strongest)
  const numDrivers = fittedDrivers.length;
  const driverNames = fittedDrivers.map((fd) => fd.driver.name);
  const correlationSample: { driver1: string; driver2: string; corr: number }[] = [];
  if (choleskyL && choleskyL.length === numDrivers) {
    // Reconstruct correlation matrix from Cholesky: Σ = L·L^T
    for (let i = 0; i < numDrivers; i++) {
      for (let j = i + 1; j < numDrivers; j++) {
        let cij = 0;
        for (let k = 0; k <= Math.min(i, j); k++) {
          cij += choleskyL[i][k] * choleskyL[j][k];
        }
        correlationSample.push({ driver1: driverNames[i], driver2: driverNames[j], corr: cij });
      }
    }
    correlationSample.sort((a, b) => Math.abs(b.corr) - Math.abs(a.corr));
    correlationSample.splice(10); // Keep top 10
  }

  const diagnostics: ForecastDiagnostics = {
    phase,
    trainingDays: reportedTrainingDays,
    honeybearTrainingDays,
    monthlySeasonality,
    monthlyGrowthRate,
    origToNetRatio,
    adjustedNetByDow,
    lastRetrained: new Date().toISOString(),
    blockLength,
    paths: numPaths,
    coefficients,
    rSquared,
    residualStats,
    regime: regimeParams ? {
      currentRegimeProb: regimeParams.currentRegimeProb,
      transitionMatrix: regimeParams.transitionMatrix,
      drifts: regimeParams.drifts,
      vols: regimeParams.vols,
    } : undefined,
    jump: jumpParams ? {
      lambda: jumpParams.lambda,
      muJ: jumpParams.muJ,
      sigmaJ: jumpParams.sigmaJ,
      outlierCount: jumpParams.outlierCount,
    } : undefined,
    correlationSample: correlationSample.length > 0 ? correlationSample : undefined,
    garch: {
      alpha: garch.alpha,
      beta: garch.beta,
      omega: garch.omega,
      unconditionalVol: Math.sqrt(garch.unconditionalVar),
      lastVol: Math.sqrt(garch.lastVariance),
    },
  };

  const forecastVersion = new Date().toISOString();

  // Save forecast snapshot for self-correction on next reforecast
  try {
    const snapshot = buildForecastSnapshot(forecastVersion, dailyDriverPredictions);
    saveForecastSnapshot(snapshot);
  } catch {
    // Non-critical — continue without persistence
  }

  // Build self-correction metadata
  const selfCorrection = selfCorrectionResult.correctionsApplied > 0
    ? {
        correctionsApplied: selfCorrectionResult.correctionsApplied,
        totalObservations: selfCorrectionResult.totalObservations,
        avgCorrectionMagnitude: biasCorrections.length > 0
          ? biasCorrections.reduce((s, c) => s + Math.abs(c.ewmaError), 0) / biasCorrections.length
          : 0,
        lastCorrectionDate: biasCorrections.length > 0
          ? biasCorrections.reduce((latest, c) => c.lastUpdated > latest ? c.lastUpdated : latest, "")
          : "",
      }
    : undefined;

  return {
    actual,
    forecast: percentiles,
    components,
    dailyDriverPredictions,
    diagnostics,
    forecastVersion,
    forecastAccuracy: selfCorrectionResult.forecastAccuracy.length > 0
      ? selfCorrectionResult.forecastAccuracy
      : undefined,
    selfCorrection,
  };
}

// ─── Forecast Versioning & Auto-Retrain ──────────────────────────────────────

interface ForecastStore {
  latestVersion: string | null;
  latestTrainingDate: string | null;
  forecasts: Map<string, ForecastResult>;
  /** In-flight promise for deduplication of concurrent requests. */
  pending: Promise<ForecastResult> | null;
  pendingDate: string | null;
}

const forecastStore: ForecastStore = {
  latestVersion: null,
  latestTrainingDate: null,
  forecasts: new Map(),
  pending: null,
  pendingDate: null,
};

export async function getOrRunForecast(
  trainingData: DailyDecompositionRow[],
  horizon: number = 90,
  quilamActuals?: { date: string; bbl: number }[],
  quilamDecomp?: DailyDecompositionRow[]
): Promise<ForecastResult> {
  const maxTrainingDate = trainingData.reduce(
    (max, r) => (r.snapshot_date > max ? r.snapshot_date : max),
    ""
  );

  // Include the latest Quilam actual date in the cache key so the model
  // automatically retrains when new actuals arrive (e.g. Feb 20 data drops).
  const maxActualsDate = quilamActuals && quilamActuals.length > 0
    ? quilamActuals.reduce((max, a) => (a.date > max ? a.date : max), "")
    : "";
  const maxDecompDate = quilamDecomp && quilamDecomp.length > 0
    ? quilamDecomp.reduce((max, r) => (r.snapshot_date > max ? r.snapshot_date : max), "")
    : "";
  const cacheKey = `${maxTrainingDate}|${maxActualsDate}|${maxDecompDate}|${horizon}`;

  // Cache hit — return existing result (with safe fallback if evicted)
  if (
    forecastStore.latestTrainingDate === cacheKey &&
    forecastStore.latestVersion
  ) {
    const cached = forecastStore.forecasts.get(forecastStore.latestVersion);
    if (cached) return cached;
    // Evicted — fall through to regenerate
  }

  // Deduplicate: if another request is already generating for this key, await it
  if (forecastStore.pending && forecastStore.pendingDate === cacheKey) {
    return forecastStore.pending;
  }

  // Run forecast (wrapped in a promise for deduplication)
  const promise = Promise.resolve().then(() =>
    generateForecast(trainingData, horizon, 10000, 0.02, quilamActuals, quilamDecomp)
  );
  forecastStore.pending = promise;
  forecastStore.pendingDate = cacheKey;

  const result = await promise;

  forecastStore.forecasts.set(result.forecastVersion, result);
  forecastStore.latestVersion = result.forecastVersion;
  forecastStore.latestTrainingDate = cacheKey;
  forecastStore.pending = null;
  forecastStore.pendingDate = null;

  // Keep max 5 versions
  if (forecastStore.forecasts.size > 5) {
    const oldest = forecastStore.forecasts.keys().next().value;
    if (oldest !== undefined) forecastStore.forecasts.delete(oldest);
  }

  return result;
}

// ─── Backtesting ─────────────────────────────────────────────────────────────

export function computeBacktest(
  actual: { date: string; bbl: number }[],
  forecast: ForecastPoint[]
): BacktestResult {
  const forecastMap = new Map(forecast.map((f) => [f.date, f]));
  const overlap: { date: string; actual: number; fc: ForecastPoint }[] = [];

  for (const a of actual) {
    const fc = forecastMap.get(a.date);
    if (fc) overlap.push({ date: a.date, actual: a.bbl, fc });
  }

  const variance: VarianceRow[] = overlap.map((o) => ({
    date: o.date,
    actual: o.actual,
    p50: o.fc.p50,
    varianceGbp: o.actual - o.fc.p50,
    variancePct:
      o.fc.p50 !== 0 ? ((o.actual - o.fc.p50) / o.fc.p50) * 100 : 0,
    withinP10P90: o.actual >= o.fc.p10 && o.actual <= o.fc.p90,
    withinP25P75: o.actual >= o.fc.p25 && o.actual <= o.fc.p75,
  }));

  if (overlap.length < 14) {
    return { metrics: null, variance };
  }

  const errors = overlap.map((o) => Math.abs(o.actual - o.fc.p50));
  const mae = errors.reduce((a, b) => a + b, 0) / errors.length;
  const mape =
    (overlap.reduce(
      (s, o) =>
        s +
        (o.actual !== 0
          ? Math.abs(o.actual - o.fc.p50) / Math.abs(o.actual)
          : 0),
      0
    ) /
      overlap.length) *
    100;

  let dirCorrect = 0;
  for (let i = 1; i < overlap.length; i++) {
    const actualDir = overlap[i].actual - overlap[i - 1].actual;
    const fcDir = overlap[i].fc.p50 - overlap[i - 1].fc.p50;
    if ((actualDir >= 0 && fcDir >= 0) || (actualDir < 0 && fcDir < 0))
      dirCorrect++;
  }
  const directionalAccuracy =
    overlap.length > 1 ? dirCorrect / (overlap.length - 1) : 0;

  const coverageP10P90 =
    variance.filter((v) => v.withinP10P90).length / variance.length;
  const coverageP25P75 =
    variance.filter((v) => v.withinP25P75).length / variance.length;

  const biggest = variance.reduce(
    (max, v) => (Math.abs(v.varianceGbp) > Math.abs(max.varianceGbp) ? v : max),
    variance[0]
  );

  const metrics: BacktestMetrics = {
    mae,
    mape,
    directionalAccuracy,
    coverageP10P90,
    coverageP25P75,
    biggestMiss: biggest
      ? { date: biggest.date, amount: biggest.varianceGbp }
      : null,
    overlapDays: overlap.length,
  };

  return { metrics, variance };
}

// ─── Threshold Analysis ──────────────────────────────────────────────────────

/** Fast normal CDF approximation (Abramowitz & Stegun) */
export function normalCDF(x: number): number {
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;

  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1.0 / (1.0 + p * absX);
  const y =
    1.0 -
    ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);
  return 0.5 * (1.0 + sign * y);
}

export function computeThresholdProbabilities(
  forecast: ForecastPoint[],
  threshold: number,
  horizons: number[] = [30, 60, 90, 120]
): ThresholdBreachProbability[] {
  return horizons.map((h) => {
    const dayIdx = Math.min(h - 1, forecast.length - 1);
    if (dayIdx < 0) return { horizon: h, probability: 0 };
    const point = forecast[dayIdx];

    // Estimate sigma from P10/P90 spread
    const sigma = (point.p90 - point.p10) / (2 * 1.2816);
    if (sigma <= 0) return { horizon: h, probability: 0 };

    const mu = point.p50;
    const z = (threshold - mu) / sigma;
    const probability = normalCDF(z);

    return { horizon: h, probability };
  });
}
