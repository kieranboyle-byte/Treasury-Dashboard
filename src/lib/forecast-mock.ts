import {
  DailyDecompositionRow,
  DailyDriverPrediction,
  ForecastResult,
  ForecastPoint,
  BacktestResult,
  VarianceRow,
  DriverName,
  TermMetrics,
  ZERO_TERM_METRICS,
  DRIVER_CONFIGS,
} from "./forecast-types";

// ─── Seeded Random (matches pattern from mock-data.ts) ──────────────────────

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return hash;
}

function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807 + 0) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Add `days` to a YYYY-MM-DD string. Uses UTC arithmetic to avoid DST bugs. */
function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return utc.toISOString().slice(0, 10);
}

/** Get day-of-week (0=Sun … 6=Sat) for a YYYY-MM-DD string, in UTC. */
function utcDow(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// ─── Default per-term metrics ───────────────────────────────────────────────

const TM_12M: TermMetrics = { aov: 460, monthly_payment: 22, device_rv: 248, yield_pct: 17 };
const TM_24M: TermMetrics = { aov: 595, monthly_payment: 21, device_rv: 220, yield_pct: 15 };
const TM_36M: TermMetrics = { aov: 685, monthly_payment: 20, device_rv: 184, yield_pct: 16 };
const TM_MR: TermMetrics = { aov: 460, monthly_payment: 26, device_rv: 260, yield_pct: 14 };
const TM_MON: TermMetrics = { aov: 5500, monthly_payment: 0, device_rv: 0, yield_pct: 0 };

// ─── Helper: generate per-term mock values ──────────────────────────────────

interface TermSplit {
  orig_12m: number; orig_24m: number; orig_36m: number; orig_mr: number; orig_mon: number;
  orig_cnt_12m: number; orig_cnt_24m: number; orig_cnt_36m: number; orig_cnt_mr: number; orig_cnt_mon: number;
  amort_12m: number; amort_24m: number; amort_36m: number; amort_mr: number; amort_mon: number;
  canc_12m: number; canc_24m: number; canc_36m: number; canc_mr: number; canc_mon: number;
  canc_cnt_12m: number; canc_cnt_24m: number; canc_cnt_36m: number; canc_cnt_mr: number; canc_cnt_mon: number;
  def_12m: number; def_24m: number; def_36m: number; def_mr: number; def_mon: number;
  def_cnt_12m: number; def_cnt_24m: number; def_cnt_36m: number; def_cnt_mr: number; def_cnt_mon: number;
}

function zeroSplit(): TermSplit {
  return {
    orig_12m: 0, orig_24m: 0, orig_36m: 0, orig_mr: 0, orig_mon: 0,
    orig_cnt_12m: 0, orig_cnt_24m: 0, orig_cnt_36m: 0, orig_cnt_mr: 0, orig_cnt_mon: 0,
    amort_12m: 0, amort_24m: 0, amort_36m: 0, amort_mr: 0, amort_mon: 0,
    canc_12m: 0, canc_24m: 0, canc_36m: 0, canc_mr: 0, canc_mon: 0,
    canc_cnt_12m: 0, canc_cnt_24m: 0, canc_cnt_36m: 0, canc_cnt_mr: 0, canc_cnt_mon: 0,
    def_12m: 0, def_24m: 0, def_36m: 0, def_mr: 0, def_mon: 0,
    def_cnt_12m: 0, def_cnt_24m: 0, def_cnt_36m: 0, def_cnt_mr: 0, def_cnt_mon: 0,
  };
}

function genTermSplit(isWeekend: boolean, rand: () => number): TermSplit {
  const r = (base: number, jitter = 0.3) => Math.round(base * (1 - jitter / 2 + rand() * jitter));

  if (isWeekend) {
    // Originations — small weekend volumes
    const orig_cnt_12m = r(2); const orig_cnt_24m = r(1); const orig_cnt_36m = r(2);
    const orig_cnt_mr = 0; const orig_cnt_mon = Math.round(rand() * 0.5);
    return {
      orig_cnt_12m, orig_cnt_24m, orig_cnt_36m, orig_cnt_mr, orig_cnt_mon,
      orig_12m: r(orig_cnt_12m * 2600), orig_24m: r(orig_cnt_24m * 3800),
      orig_36m: r(orig_cnt_36m * 4200), orig_mr: 0, orig_mon: r(orig_cnt_mon * 5500),
      // Amort — weekend ~25% of weekday
      amort_12m: r(7500), amort_24m: r(9000), amort_36m: r(11000), amort_mr: r(1300), amort_mon: r(20),
      // Cancellations
      canc_cnt_12m: r(14), canc_cnt_24m: r(16), canc_cnt_36m: r(9), canc_cnt_mr: r(7), canc_cnt_mon: 0,
      canc_12m: r(2700), canc_24m: r(3200), canc_36m: r(2200), canc_mr: r(2500), canc_mon: 0,
      // Defaults
      def_cnt_12m: r(5), def_cnt_24m: r(4), def_cnt_36m: r(6), def_cnt_mr: r(1), def_cnt_mon: 0,
      def_12m: r(1400), def_24m: r(1500), def_36m: r(3800), def_mr: r(330), def_mon: 0,
    };
  }

  // Weekday
  const orig_cnt_12m = r(15); const orig_cnt_24m = r(14); const orig_cnt_36m = r(19);
  const orig_cnt_mr = r(3); const orig_cnt_mon = r(1);
  return {
    orig_cnt_12m, orig_cnt_24m, orig_cnt_36m, orig_cnt_mr, orig_cnt_mon,
    orig_12m: r(orig_cnt_12m * 2600), orig_24m: r(orig_cnt_24m * 3800),
    orig_36m: r(orig_cnt_36m * 4200), orig_mr: r(orig_cnt_mr * 3000), orig_mon: r(orig_cnt_mon * 5500),
    // Amort — weekday
    amort_12m: r(30000), amort_24m: r(36000), amort_36m: r(44000), amort_mr: r(5200), amort_mon: r(70),
    // Cancellations
    canc_cnt_12m: r(54), canc_cnt_24m: r(64), canc_cnt_36m: r(37), canc_cnt_mr: r(27), canc_cnt_mon: 0,
    canc_12m: r(10600), canc_24m: r(12600), canc_36m: r(8800), canc_mr: r(9800), canc_mon: 0,
    // Defaults
    def_cnt_12m: r(20), def_cnt_24m: r(15), def_cnt_36m: r(24), def_cnt_mr: r(4), def_cnt_mon: 0,
    def_12m: r(5600), def_24m: r(5800), def_36m: r(15100), def_mr: r(1300), def_mon: 0,
  };
}

function splitToRow(s: TermSplit, bbl: number, dateStr: string, isWeekend: boolean, dow: number): DailyDecompositionRow {
  const originations = s.orig_12m + s.orig_24m + s.orig_36m + s.orig_mr + s.orig_mon;
  const amortisation = s.amort_12m + s.amort_24m + s.amort_36m + s.amort_mr + s.amort_mon;
  const cancellations = s.canc_12m + s.canc_24m + s.canc_36m + s.canc_mr + s.canc_mon;
  const defaults = s.def_12m + s.def_24m + s.def_36m + s.def_mr + s.def_mon;
  const origStd = s.orig_12m + s.orig_24m + s.orig_36m;
  const origCntStd = s.orig_cnt_12m + s.orig_cnt_24m + s.orig_cnt_36m;
  const cancCount = s.canc_cnt_12m + s.canc_cnt_24m + s.canc_cnt_36m + s.canc_cnt_mr + s.canc_cnt_mon;
  const defCount = s.def_cnt_12m + s.def_cnt_24m + s.def_cnt_36m + s.def_cnt_mr + s.def_cnt_mon;

  return {
    snapshot_date: dateStr,
    bbl_total: bbl,
    originations, originations_standard: origStd, originations_secondary: 0,
    originations_12m: s.orig_12m, originations_24m: s.orig_24m, originations_36m: s.orig_36m,
    originations_monthly_rolling: s.orig_mr, originations_monitor: s.orig_mon,
    amortisation,
    amortisation_12m: s.amort_12m, amortisation_24m: s.amort_24m, amortisation_36m: s.amort_36m,
    amortisation_monthly_rolling: s.amort_mr, amortisation_monitor: s.amort_mon,
    cancellations,
    cancellations_12m: s.canc_12m, cancellations_24m: s.canc_24m, cancellations_36m: s.canc_36m,
    cancellations_monthly_rolling: s.canc_mr, cancellations_monitor: s.canc_mon,
    defaults,
    defaults_12m: s.def_12m, defaults_24m: s.def_24m, defaults_36m: s.def_36m,
    defaults_monthly_rolling: s.def_mr, defaults_monitor: s.def_mon,
    is_weekend: isWeekend, day_of_week: dow,
    origination_count: s.orig_cnt_12m + s.orig_cnt_24m + s.orig_cnt_36m + s.orig_cnt_mr + s.orig_cnt_mon,
    origination_count_12m: s.orig_cnt_12m, origination_count_24m: s.orig_cnt_24m,
    origination_count_36m: s.orig_cnt_36m, origination_count_monthly_rolling: s.orig_cnt_mr,
    origination_count_monitor: s.orig_cnt_mon,
    origination_count_standard: origCntStd, origination_count_secondary: 0,
    cancellation_count: cancCount,
    cancellation_count_12m: s.canc_cnt_12m, cancellation_count_24m: s.canc_cnt_24m,
    cancellation_count_36m: s.canc_cnt_36m, cancellation_count_monthly_rolling: s.canc_cnt_mr,
    cancellation_count_monitor: s.canc_cnt_mon,
    default_count: defCount,
    default_count_12m: s.def_cnt_12m, default_count_24m: s.def_cnt_24m,
    default_count_36m: s.def_cnt_36m, default_count_monthly_rolling: s.def_cnt_mr,
    default_count_monitor: s.def_cnt_mon,
    term_metrics_12m: TM_12M, term_metrics_24m: TM_24M, term_metrics_36m: TM_36M,
    term_metrics_monthly_rolling: TM_MR, term_metrics_monitor: TM_MON,
  };
}

// ─── Mock Training Data (20 days) ────────────────────────────────────────────

export function generateMockTrainingData(): DailyDecompositionRow[] {
  const rand = seededRandom(hashCode("forecast-training-v4"));
  const rows: DailyDecompositionRow[] = [];
  let bbl = 81_340_266;

  for (let i = 0; i < 20; i++) {
    const dateStr = addDays("2026-01-31", i);
    const activityDateStr = addDays(dateStr, -1);
    const dow = utcDow(activityDateStr);
    const isWeekend = dow === 0 || dow === 6;

    const s = i === 0 ? zeroSplit() : genTermSplit(isWeekend, rand);
    const orig = s.orig_12m + s.orig_24m + s.orig_36m + s.orig_mr + s.orig_mon;
    const amort = s.amort_12m + s.amort_24m + s.amort_36m + s.amort_mr + s.amort_mon;
    const canc = s.canc_12m + s.canc_24m + s.canc_36m + s.canc_mr + s.canc_mon;
    const def_ = s.def_12m + s.def_24m + s.def_36m + s.def_mr + s.def_mon;
    bbl = bbl + orig - amort - canc - def_;

    rows.push(splitToRow(s, bbl, dateStr, isWeekend, dow));
  }

  return rows;
}

// ─── Helper: TermSplit → DailyDriverPrediction ─────────────────────────────

function splitToPrediction(s: TermSplit, bbl: number, dateStr: string): DailyDriverPrediction {
  const originations = s.orig_12m + s.orig_24m + s.orig_36m + s.orig_mr + s.orig_mon;
  const origCnt = s.orig_cnt_12m + s.orig_cnt_24m + s.orig_cnt_36m + s.orig_cnt_mr + s.orig_cnt_mon;
  return {
    date: dateStr,
    originations, originations_standard: s.orig_12m + s.orig_24m + s.orig_36m, originations_secondary: 0,
    originations_12m: s.orig_12m, originations_24m: s.orig_24m, originations_36m: s.orig_36m,
    originations_monthly_rolling: s.orig_mr, originations_monitor: s.orig_mon,
    amortisation: s.amort_12m + s.amort_24m + s.amort_36m + s.amort_mr + s.amort_mon,
    amortisation_12m: s.amort_12m, amortisation_24m: s.amort_24m, amortisation_36m: s.amort_36m,
    amortisation_monthly_rolling: s.amort_mr, amortisation_monitor: s.amort_mon,
    cancellations: s.canc_12m + s.canc_24m + s.canc_36m + s.canc_mr + s.canc_mon,
    cancellations_12m: s.canc_12m, cancellations_24m: s.canc_24m, cancellations_36m: s.canc_36m,
    cancellations_monthly_rolling: s.canc_mr, cancellations_monitor: s.canc_mon,
    defaults: s.def_12m + s.def_24m + s.def_36m + s.def_mr + s.def_mon,
    defaults_12m: s.def_12m, defaults_24m: s.def_24m, defaults_36m: s.def_36m,
    defaults_monthly_rolling: s.def_mr, defaults_monitor: s.def_mon,
    bbl,
    origination_count: origCnt,
    origination_count_12m: s.orig_cnt_12m, origination_count_24m: s.orig_cnt_24m,
    origination_count_36m: s.orig_cnt_36m, origination_count_monthly_rolling: s.orig_cnt_mr,
    origination_count_monitor: s.orig_cnt_mon,
    origination_count_standard: s.orig_cnt_12m + s.orig_cnt_24m + s.orig_cnt_36m,
    origination_count_secondary: 0,
    cancellation_count: s.canc_cnt_12m + s.canc_cnt_24m + s.canc_cnt_36m + s.canc_cnt_mr + s.canc_cnt_mon,
    cancellation_count_12m: s.canc_cnt_12m, cancellation_count_24m: s.canc_cnt_24m,
    cancellation_count_36m: s.canc_cnt_36m, cancellation_count_monthly_rolling: s.canc_cnt_mr,
    cancellation_count_monitor: s.canc_cnt_mon,
    default_count: s.def_cnt_12m + s.def_cnt_24m + s.def_cnt_36m + s.def_cnt_mr + s.def_cnt_mon,
    default_count_12m: s.def_cnt_12m, default_count_24m: s.def_cnt_24m,
    default_count_36m: s.def_cnt_36m, default_count_monthly_rolling: s.def_cnt_mr,
    default_count_monitor: s.def_cnt_mon,
    origination_aov: origCnt > 0 ? Math.round(originations / origCnt) : 0,
    term_metrics_12m: TM_12M, term_metrics_24m: TM_24M, term_metrics_36m: TM_36M,
    term_metrics_monthly_rolling: TM_MR, term_metrics_monitor: TM_MON,
  };
}

// ─── Mock Forecast Result (90 days forward) ──────────────────────────────────

export function generateMockForecastResult(): ForecastResult {
  const training = generateMockTrainingData();
  const lastRow = training[training.length - 1];
  const lastBBL = lastRow.bbl_total;

  const actual = training.map((r) => ({
    date: r.snapshot_date,
    bbl: r.bbl_total,
  }));

  const forecast: ForecastPoint[] = [];
  const dailyDriverPredictions: DailyDriverPrediction[] = [];
  const rand = seededRandom(hashCode("forecast-output-v4"));
  let p50 = lastBBL;
  let mockBBL = lastBBL;

  for (let t = 1; t <= 90; t++) {
    const dateStr = addDays(lastRow.snapshot_date, t);
    const activityDateStr = addDays(dateStr, -1);
    const dow = utcDow(activityDateStr);
    const isWeekend = dow === 0 || dow === 6;

    p50 += isWeekend ? 10000 + rand() * 5000 : 100000 + (rand() - 0.5) * 20000;
    const spread = 200000 * Math.sqrt(t / 30);

    forecast.push({
      date: dateStr,
      p10: Math.round(p50 - 1.28 * spread),
      p25: Math.round(p50 - 0.67 * spread),
      p50: Math.round(p50),
      p75: Math.round(p50 + 0.67 * spread),
      p90: Math.round(p50 + 1.28 * spread),
    });

    const s = genTermSplit(isWeekend, rand);
    const orig = s.orig_12m + s.orig_24m + s.orig_36m + s.orig_mr + s.orig_mon;
    const amort = s.amort_12m + s.amort_24m + s.amort_36m + s.amort_mr + s.amort_mon;
    const canc = s.canc_12m + s.canc_24m + s.canc_36m + s.canc_mr + s.canc_mon;
    const def_ = s.def_12m + s.def_24m + s.def_36m + s.def_mr + s.def_mon;
    mockBBL = mockBBL + orig - amort - canc - def_;

    dailyDriverPredictions.push(splitToPrediction(s, Math.round(mockBBL), dateStr));
  }

  // Build 20-driver coefficients, rSquared, residualStats
  const coefficients = {} as Record<DriverName, Record<string, number>>;
  const rSquared = {} as Record<DriverName, number>;
  const residualStats = {} as Record<DriverName, { mean: number; stddev: number; skewness: number }>;

  for (const dc of DRIVER_CONFIGS) {
    const isOrig = dc.name.startsWith("originations_");
    const isDefault = dc.name.startsWith("defaults_");
    coefficients[dc.name] = {
      intercept_weekday: isDefault ? 5000 : isOrig ? 0.0008 : 0.0004,
      intercept_weekend: isDefault ? 500 : isOrig ? 0.0001 : 0.0001,
    };
    rSquared[dc.name] = 0;
    residualStats[dc.name] = {
      mean: 0,
      stddev: isDefault ? 3000 : 0.0001,
      skewness: isOrig ? 0.3 : -0.05,
    };
  }

  return {
    actual,
    forecast,
    dailyDriverPredictions,
    components: DRIVER_CONFIGS.map((dc) => {
      const isOrig = dc.name.startsWith("originations_");
      const isDefault = dc.name.startsWith("defaults_");
      return {
        driver: dc.name,
        meanDaily: isDefault ? 5000 : isOrig ? 0.0008 : 0.0004,
        weekdayMean: isDefault ? 7000 : isOrig ? 0.001 : 0.0005,
        weekendMean: isDefault ? 500 : isOrig ? 0.0001 : 0.0001,
        modelType: dc.modelType,
      };
    }),
    diagnostics: {
      phase: 0,
      trainingDays: 20,
      lastRetrained: "2026-02-19T12:00:00.000Z",
      blockLength: 3,
      paths: 10000,
      coefficients,
      rSquared,
      residualStats,
    },
    forecastVersion: "2026-02-19T12:00:00.000Z",
  };
}

// ─── Mock Backtest (19 variance rows) ────────────────────────────────────────

export function generateMockBacktest(): BacktestResult {
  const training = generateMockTrainingData();
  const rand = seededRandom(hashCode("backtest-v4"));
  const variance: VarianceRow[] = [];

  for (let i = 1; i < training.length; i++) {
    const actual = training[i].bbl_total;
    const miss = (rand() - 0.5) * 60000;
    const p50 = actual - miss;
    const daySpread = 200000 * Math.sqrt(i / 20);

    variance.push({
      date: training[i].snapshot_date,
      actual,
      p50: Math.round(p50),
      varianceGbp: Math.round(miss),
      variancePct: (miss / p50) * 100,
      withinP10P90: Math.abs(miss) < 1.28 * daySpread,
      withinP25P75: Math.abs(miss) < 0.67 * daySpread,
    });
  }

  let dirCorrect = 0;
  for (let i = 1; i < variance.length; i++) {
    const aDir = variance[i].actual - variance[i - 1].actual;
    const fDir = variance[i].p50 - variance[i - 1].p50;
    if ((aDir >= 0 && fDir >= 0) || (aDir < 0 && fDir < 0)) dirCorrect++;
  }

  const biggest = variance.reduce(
    (max, v) => (Math.abs(v.varianceGbp) > Math.abs(max.varianceGbp) ? v : max),
    variance[0]
  );

  return {
    metrics: {
      mae: Math.round(
        variance.reduce((s, v) => s + Math.abs(v.varianceGbp), 0) / variance.length
      ),
      mape:
        (variance.reduce(
          (s, v) =>
            s + (v.actual !== 0 ? Math.abs(v.varianceGbp) / Math.abs(v.actual) : 0),
          0
        ) /
          variance.length) *
        100,
      directionalAccuracy:
        variance.length > 1 ? dirCorrect / (variance.length - 1) : 0,
      coverageP10P90:
        variance.filter((v) => v.withinP10P90).length / variance.length,
      coverageP25P75:
        variance.filter((v) => v.withinP25P75).length / variance.length,
      biggestMiss: biggest
        ? { date: biggest.date, amount: biggest.varianceGbp }
        : null,
      overlapDays: variance.length,
    },
    variance,
  };
}
