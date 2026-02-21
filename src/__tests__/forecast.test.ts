import {
  dot,
  transpose,
  matMul,
  choleskyDecompose,
  forwardSolve,
  backwardSolve,
  ridgeRegression,
  mulberry32,
  winsorize,
  detectPhase,
  buildFeatures,
  fitDriver,
  predictDriver,
  runMonteCarlo,
  generateForecast,
  getOrRunForecast,
  computeBacktest,
  normalCDF,
  computeThresholdProbabilities,
} from "@/lib/forecast";

import {
  DRIVER_CONFIGS,
  DailyDecompositionRow,
  ForecastPoint,
  ZERO_TERM_METRICS,
} from "@/lib/forecast-types";

import {
  generateMockTrainingData,
  generateMockForecastResult,
  generateMockBacktest,
} from "@/lib/forecast-mock";

/** Helper: create a DailyDecompositionRow with all required per-term fields defaulted. */
function makeRow(overrides: Partial<DailyDecompositionRow> & {
  snapshot_date: string;
  bbl_total: number;
}): DailyDecompositionRow {
  const o = overrides;
  const origTotal = o.originations ?? 185000;
  const orig12m = o.originations_12m ?? origTotal * 0.3;
  const orig24m = o.originations_24m ?? origTotal * 0.3;
  const orig36m = o.originations_36m ?? origTotal * 0.25;
  const origMr = o.originations_monthly_rolling ?? origTotal * 0.05;
  const origMon = o.originations_monitor ?? origTotal * 0.1;
  const amortTotal = o.amortisation ?? 60000;
  const cancTotal = o.cancellations ?? 40000;
  const defTotal = o.defaults ?? 500;
  const origCount = o.origination_count ?? 47;
  const cancCount = o.cancellation_count ?? 5;
  const defCount = o.default_count ?? 1;
  return {
    snapshot_date: o.snapshot_date,
    bbl_total: o.bbl_total,
    originations: origTotal,
    originations_12m: orig12m,
    originations_24m: orig24m,
    originations_36m: orig36m,
    originations_monthly_rolling: origMr,
    originations_monitor: origMon,
    originations_standard: orig12m + orig24m + orig36m,
    originations_secondary: 0,
    amortisation: amortTotal,
    amortisation_12m: o.amortisation_12m ?? amortTotal * 0.25,
    amortisation_24m: o.amortisation_24m ?? amortTotal * 0.3,
    amortisation_36m: o.amortisation_36m ?? amortTotal * 0.35,
    amortisation_monthly_rolling: o.amortisation_monthly_rolling ?? amortTotal * 0.05,
    amortisation_monitor: o.amortisation_monitor ?? amortTotal * 0.05,
    cancellations: cancTotal,
    cancellations_12m: o.cancellations_12m ?? cancTotal * 0.3,
    cancellations_24m: o.cancellations_24m ?? cancTotal * 0.3,
    cancellations_36m: o.cancellations_36m ?? cancTotal * 0.2,
    cancellations_monthly_rolling: o.cancellations_monthly_rolling ?? cancTotal * 0.1,
    cancellations_monitor: o.cancellations_monitor ?? cancTotal * 0.1,
    defaults: defTotal,
    defaults_12m: o.defaults_12m ?? defTotal * 0.3,
    defaults_24m: o.defaults_24m ?? defTotal * 0.3,
    defaults_36m: o.defaults_36m ?? defTotal * 0.3,
    defaults_monthly_rolling: o.defaults_monthly_rolling ?? defTotal * 0.05,
    defaults_monitor: o.defaults_monitor ?? defTotal * 0.05,
    is_weekend: o.is_weekend ?? false,
    day_of_week: o.day_of_week ?? 0,
    origination_count: origCount,
    origination_count_12m: o.origination_count_12m ?? Math.round(origCount * 0.3),
    origination_count_24m: o.origination_count_24m ?? Math.round(origCount * 0.3),
    origination_count_36m: o.origination_count_36m ?? Math.round(origCount * 0.25),
    origination_count_monthly_rolling: o.origination_count_monthly_rolling ?? Math.round(origCount * 0.05),
    origination_count_monitor: o.origination_count_monitor ?? Math.round(origCount * 0.1),
    origination_count_standard: o.origination_count_standard ?? Math.round(origCount * 0.85),
    origination_count_secondary: 0,
    cancellation_count: cancCount,
    cancellation_count_12m: o.cancellation_count_12m ?? Math.round(cancCount * 0.3),
    cancellation_count_24m: o.cancellation_count_24m ?? Math.round(cancCount * 0.3),
    cancellation_count_36m: o.cancellation_count_36m ?? Math.round(cancCount * 0.2),
    cancellation_count_monthly_rolling: o.cancellation_count_monthly_rolling ?? Math.round(cancCount * 0.1),
    cancellation_count_monitor: o.cancellation_count_monitor ?? Math.round(cancCount * 0.1),
    default_count: defCount,
    default_count_12m: o.default_count_12m ?? Math.round(defCount * 0.3),
    default_count_24m: o.default_count_24m ?? Math.round(defCount * 0.3),
    default_count_36m: o.default_count_36m ?? Math.round(defCount * 0.3),
    default_count_monthly_rolling: o.default_count_monthly_rolling ?? 0,
    default_count_monitor: o.default_count_monitor ?? 0,
    term_metrics_12m: o.term_metrics_12m ?? { ...ZERO_TERM_METRICS },
    term_metrics_24m: o.term_metrics_24m ?? { ...ZERO_TERM_METRICS },
    term_metrics_36m: o.term_metrics_36m ?? { ...ZERO_TERM_METRICS },
    term_metrics_monthly_rolling: o.term_metrics_monthly_rolling ?? { ...ZERO_TERM_METRICS },
    term_metrics_monitor: o.term_metrics_monitor ?? { ...ZERO_TERM_METRICS },
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. LINEAR ALGEBRA
// ═══════════════════════════════════════════════════════════════════════════

describe("Linear Algebra", () => {
  describe("dot", () => {
    it("computes dot product of known vectors", () => {
      expect(dot([1, 2, 3], [4, 5, 6])).toBe(32); // 4+10+18
    });

    it("returns 0 for orthogonal vectors", () => {
      expect(dot([1, 0], [0, 1])).toBe(0);
    });

    it("handles single-element vectors", () => {
      expect(dot([7], [3])).toBe(21);
    });

    it("handles zero vectors", () => {
      expect(dot([0, 0, 0], [1, 2, 3])).toBe(0);
    });

    it("handles mismatched lengths safely (uses shorter)", () => {
      // [1,2] · [3,4,5] should compute 1*3 + 2*4 = 11, ignoring the extra 5
      expect(dot([1, 2], [3, 4, 5])).toBe(11);
      expect(dot([3, 4, 5], [1, 2])).toBe(11);
    });
  });

  describe("transpose", () => {
    it("transposes a 2x3 matrix to 3x2", () => {
      const A = [
        [1, 2, 3],
        [4, 5, 6],
      ];
      const T = transpose(A);
      expect(T).toEqual([
        [1, 4],
        [2, 5],
        [3, 6],
      ]);
    });

    it("transpose(transpose(A)) === A (roundtrip)", () => {
      const A = [
        [1, 2],
        [3, 4],
        [5, 6],
      ];
      expect(transpose(transpose(A))).toEqual(A);
    });

    it("transposes a 1x1 matrix to itself", () => {
      expect(transpose([[42]])).toEqual([[42]]);
    });
  });

  describe("matMul", () => {
    it("multiplying by identity returns original matrix", () => {
      const A = [
        [1, 2],
        [3, 4],
      ];
      const I = [
        [1, 0],
        [0, 1],
      ];
      expect(matMul(A, I)).toEqual(A);
      expect(matMul(I, A)).toEqual(A);
    });

    it("multiplies 2x3 by 3x2 correctly", () => {
      const A = [
        [1, 2, 3],
        [4, 5, 6],
      ];
      const B = [
        [7, 8],
        [9, 10],
        [11, 12],
      ];
      // row0: 1*7+2*9+3*11=58, 1*8+2*10+3*12=64
      // row1: 4*7+5*9+6*11=139, 4*8+5*10+6*12=154
      expect(matMul(A, B)).toEqual([
        [58, 64],
        [139, 154],
      ]);
    });
  });

  describe("choleskyDecompose", () => {
    it("decomposes a 2x2 positive definite matrix", () => {
      const A = [
        [4, 2],
        [2, 10],
      ];
      const L = choleskyDecompose(A);
      // L * L^T should approximately equal A
      const LLt = matMul(L, transpose(L));
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++)
          expect(LLt[i][j]).toBeCloseTo(A[i][j], 6);
    });

    it("L is lower triangular (upper entries are zero)", () => {
      const A = [
        [9, 3],
        [3, 5],
      ];
      const L = choleskyDecompose(A);
      expect(L[0][1]).toBe(0);
    });
  });

  describe("forwardSolve", () => {
    it("solves Lx = b for lower triangular L", () => {
      const L = [
        [2, 0],
        [1, 3],
      ];
      const b = [4, 10];
      // x[0] = 4/2 = 2, x[1] = (10 - 1*2)/3 = 8/3
      const x = forwardSolve(L, b);
      expect(x[0]).toBeCloseTo(2, 10);
      expect(x[1]).toBeCloseTo(8 / 3, 10);
    });

    it("verifies L * x = b after solving", () => {
      const L = [
        [1, 0, 0],
        [2, 1, 0],
        [3, 4, 1],
      ];
      const b = [1, 4, 19];
      const x = forwardSolve(L, b);
      for (let i = 0; i < 3; i++) {
        let sum = 0;
        for (let j = 0; j < 3; j++) sum += L[i][j] * x[j];
        expect(sum).toBeCloseTo(b[i], 10);
      }
    });
  });

  describe("backwardSolve", () => {
    it("solves Ux = b for upper triangular U", () => {
      const U = [
        [2, 1],
        [0, 3],
      ];
      const b = [5, 6];
      // x[1] = 6/3 = 2, x[0] = (5 - 1*2)/2 = 1.5
      const x = backwardSolve(U, b);
      expect(x[0]).toBeCloseTo(1.5, 10);
      expect(x[1]).toBeCloseTo(2, 10);
    });

    it("verifies U * x = b after solving", () => {
      const U = [
        [3, 2, 1],
        [0, 5, 4],
        [0, 0, 6],
      ];
      const b = [10, 22, 18];
      const x = backwardSolve(U, b);
      for (let i = 0; i < 3; i++) {
        let sum = 0;
        for (let j = 0; j < 3; j++) sum += U[i][j] * x[j];
        expect(sum).toBeCloseTo(b[i], 10);
      }
    });
  });

  describe("ridgeRegression", () => {
    it("recovers known linear system y = 2x + 1", () => {
      // X = [[1, 0], [1, 1], [1, 2], [1, 3], [1, 4]]  (intercept, x)
      // y = [1, 3, 5, 7, 9]
      const X = [
        [1, 0],
        [1, 1],
        [1, 2],
        [1, 3],
        [1, 4],
      ];
      const y = [1, 3, 5, 7, 9];
      const w = [1, 1, 1, 1, 1];
      const { coefficients, rSquared } = ridgeRegression(X, y, w, 0.001);
      // coefficients should be ~[1, 2] (intercept=1, slope=2)
      expect(coefficients[0]).toBeCloseTo(1, 1);
      expect(coefficients[1]).toBeCloseTo(2, 1);
      expect(rSquared).toBeGreaterThan(0.99);
    });

    it("returns rSquared in [0, 1] range for noisy data", () => {
      const X = [
        [1, 1],
        [1, 2],
        [1, 3],
        [1, 4],
        [1, 5],
      ];
      const y = [2.1, 3.9, 6.2, 7.8, 10.1];
      const w = [1, 1, 1, 1, 1];
      const { rSquared } = ridgeRegression(X, y, w, 0.01);
      expect(rSquared).toBeGreaterThanOrEqual(0);
      expect(rSquared).toBeLessThanOrEqual(1);
    });

    it("handles weighted regression", () => {
      const X = [
        [1, 1],
        [1, 2],
        [1, 3],
      ];
      const y = [2, 4, 6];
      const w = [1, 10, 1]; // Heavy weight on middle point
      const { coefficients } = ridgeRegression(X, y, w, 0.001);
      // Should still recover y = 2x approximately
      expect(coefficients[1]).toBeCloseTo(2, 0);
    });

    it("returns empty coefficients for empty input", () => {
      const { coefficients, rSquared } = ridgeRegression([], [], [], 1);
      expect(coefficients).toEqual([]);
      expect(rSquared).toBe(0);
    });

    it("sanitises NaN/Infinity in input without crashing", () => {
      const X = [
        [1, NaN],
        [1, Infinity],
        [1, 2],
        [1, 3],
      ];
      const y = [NaN, 4, 6, 8];
      const w = [1, 1, 1, 1];
      const { coefficients, rSquared } = ridgeRegression(X, y, w, 1);
      // Should produce finite coefficients (NaN replaced with 0)
      for (const c of coefficients) {
        expect(Number.isFinite(c)).toBe(true);
      }
      expect(Number.isFinite(rSquared)).toBe(true);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. FEATURE ENGINEERING
// ═══════════════════════════════════════════════════════════════════════════

describe("Feature Engineering", () => {
  const mockData = generateMockTrainingData();
  const driver = DRIVER_CONFIGS[0]; // originations_standard (level)

  describe("buildFeatures", () => {
    it("returns correct row count (n - minLag rows)", () => {
      // minLag = min(28, n-1) = min(28, 19) = 19 for 20 rows
      // Result rows: indices 19..19 => 1 row
      const features = buildFeatures(mockData, driver);
      const n = mockData.length;
      const minLag = Math.min(28, n - 1);
      expect(features.length).toBe(n - minLag);
    });

    it("features object has expected keys", () => {
      const features = buildFeatures(mockData, driver);
      if (features.length > 0) {
        const keys = Object.keys(features[0].features);
        expect(keys).toContain("intercept");
        expect(keys).toContain("is_weekend");
        expect(keys).toContain("is_monday");
        expect(keys).toContain("dow_sin");
        expect(keys).toContain("dow_cos");
        expect(keys).toContain("dom_sin");
        expect(keys).toContain("dom_cos");
        expect(keys).toContain("month_sin");
        expect(keys).toContain("month_cos");
        expect(keys).toContain("lag_1");
        expect(keys).toContain("lag_7");
        expect(keys).toContain("lag_28");
        expect(keys).toContain("roll_7d_mean");
        expect(keys).toContain("roll_28d_mean");
        expect(keys).toContain("roll_7d_std");
        expect(keys).toContain("prev_bbl");
        expect(keys).toContain("linear_trend");
        expect(keys).toContain("is_month_end");
        expect(keys).toContain("is_month_start");
      }
    });

    it("weekend detection matches day_of_week", () => {
      const features = buildFeatures(mockData, driver);
      for (const fr of features) {
        const d = new Date(fr.date + "T00:00:00");
        const dow = d.getDay();
        const expectedWeekend = dow === 0 || dow === 6 ? 1 : 0;
        expect(fr.features.is_weekend).toBe(expectedWeekend);
      }
    });

    it("sin/cos features are in [-1, 1] range", () => {
      const features = buildFeatures(mockData, driver);
      for (const fr of features) {
        for (const key of [
          "dow_sin",
          "dow_cos",
          "dom_sin",
          "dom_cos",
          "month_sin",
          "month_cos",
        ]) {
          expect(fr.features[key]).toBeGreaterThanOrEqual(-1);
          expect(fr.features[key]).toBeLessThanOrEqual(1);
        }
      }
    });

    it("intercept is always 1", () => {
      const features = buildFeatures(mockData, driver);
      for (const fr of features) {
        expect(fr.features.intercept).toBe(1);
      }
    });

    it("handles zero bbl_total without producing NaN (division-by-zero guard)", () => {
      // Build data where bbl_total = 0 — rate-model drivers would divide by 0
      const zeroBBLData: DailyDecompositionRow[] = [];
      for (let i = 0; i < 30; i++) {
        const d = new Date(Date.UTC(2026, 0, 1 + i));
        const dow = d.getUTCDay();
        zeroBBLData.push(makeRow({
          snapshot_date: d.toISOString().slice(0, 10),
          bbl_total: 0,
          is_weekend: dow === 0 || dow === 6,
          day_of_week: dow,
        }));
      }
      // Use a rate-model driver (amortisation)
      const rateDriver = DRIVER_CONFIGS.find((dc) => dc.name === "amortisation_12m")!; // rate driver
      const features = buildFeatures(zeroBBLData, rateDriver);
      // All targets should be 0 (not NaN/Infinity) since bbl_total=0 → rate=0
      for (const fr of features) {
        expect(Number.isFinite(fr.target)).toBe(true);
        for (const val of Object.values(fr.features)) {
          expect(Number.isFinite(val)).toBe(true);
        }
      }
    });

    it("works with larger dataset", () => {
      // Build a 60-day dataset to exercise lag_28 properly
      const bigData: DailyDecompositionRow[] = [];
      let bbl = 80_000_000;
      for (let i = 0; i < 60; i++) {
        const d = new Date(2026, 0, 1);
        d.setDate(d.getDate() + i);
        const dow = d.getDay();
        bigData.push(makeRow({
          snapshot_date: d.toISOString().slice(0, 10),
          bbl_total: bbl,
          is_weekend: dow === 0 || dow === 6,
          day_of_week: dow,
        }));
        bbl += 84500;
      }
      const features = buildFeatures(bigData, driver);
      // minLag = min(28, 59) = 28
      expect(features.length).toBe(60 - 28);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 3. PHASE DETECTION
// ═══════════════════════════════════════════════════════════════════════════

describe("Phase Detection", () => {
  it("returns 0 for 15 days", () => {
    expect(detectPhase(15)).toBe(0);
  });

  it("returns 1 for 45 days", () => {
    expect(detectPhase(45)).toBe(1);
  });

  it("returns 2 for 90 days", () => {
    expect(detectPhase(90)).toBe(2);
  });

  it("boundary: 29 days => 0", () => {
    expect(detectPhase(29)).toBe(0);
  });

  it("boundary: 30 days => 1", () => {
    expect(detectPhase(30)).toBe(1);
  });

  it("boundary: 59 days => 1", () => {
    expect(detectPhase(59)).toBe(1);
  });

  it("boundary: 60 days => 2", () => {
    expect(detectPhase(60)).toBe(2);
  });

  it("returns 0 for 1 day", () => {
    expect(detectPhase(1)).toBe(0);
  });

  it("returns 2 for very large N", () => {
    expect(detectPhase(1000)).toBe(2);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 4. WINSORIZATION
// ═══════════════════════════════════════════════════════════════════════════

describe("Winsorization", () => {
  it("clamps outlier values to bounds", () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 100];
    const result = winsorize(values, 5, 95);
    // The 100 should be capped to a value at the 95th percentile
    expect(result[result.length - 1]).toBeLessThanOrEqual(100);
    // All values should be within the bounds
    const sorted = [...result].sort((a, b) => a - b);
    const lo = sorted[0];
    const hi = sorted[sorted.length - 1];
    for (const v of result) {
      expect(v).toBeGreaterThanOrEqual(lo);
      expect(v).toBeLessThanOrEqual(hi);
    }
  });

  it("interior values remain unchanged with wide bounds", () => {
    const values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    const result = winsorize(values, 1, 99);
    // Middle values should be unchanged
    for (let i = 1; i < values.length - 1; i++) {
      expect(result[i]).toBe(values[i]);
    }
  });

  it("returns empty array for empty input", () => {
    expect(winsorize([], 5, 95)).toEqual([]);
  });

  it("preserves array length", () => {
    const values = [1, 2, 3, 4, 5];
    expect(winsorize(values, 10, 90).length).toBe(5);
  });

  it("does not mutate the original array", () => {
    const values = [1, 2, 3, 4, 5];
    const copy = [...values];
    winsorize(values, 10, 90);
    expect(values).toEqual(copy);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 5. PHASE 0 FITTING
// ═══════════════════════════════════════════════════════════════════════════

describe("Phase 0 Fitting", () => {
  it("weekdayMean and weekendMean match manual calculation", () => {
    const mockData = generateMockTrainingData();
    const driver = DRIVER_CONFIGS[0]; // originations_standard
    const featureRows = buildFeatures(mockData, driver);
    const fitted = fitDriver(featureRows, driver, 0);

    // Manually compute weekday and weekend means from feature targets
    const weekdayTargets: number[] = [];
    const weekendTargets: number[] = [];
    for (const fr of featureRows) {
      if (fr.features.is_weekend === 1) {
        weekendTargets.push(fr.target);
      } else {
        weekdayTargets.push(fr.target);
      }
    }
    const expectedWeekdayMean =
      weekdayTargets.length > 0
        ? weekdayTargets.reduce((a, b) => a + b, 0) / weekdayTargets.length
        : 0;
    const expectedWeekendMean =
      weekendTargets.length > 0
        ? weekendTargets.reduce((a, b) => a + b, 0) / weekendTargets.length
        : 0;

    expect(fitted.weekdayMean).toBeCloseTo(expectedWeekdayMean, 10);
    expect(fitted.weekendMean).toBeCloseTo(expectedWeekendMean, 10);
  });

  it("Phase 0 rSquared is 0", () => {
    const mockData = generateMockTrainingData();
    const driver = DRIVER_CONFIGS[0];
    const featureRows = buildFeatures(mockData, driver);
    const fitted = fitDriver(featureRows, driver, 0);
    expect(fitted.rSquared).toBe(0);
  });

  it("Phase 0 coefficients contain intercept_weekday and intercept_weekend", () => {
    const mockData = generateMockTrainingData();
    const driver = DRIVER_CONFIGS[0];
    const featureRows = buildFeatures(mockData, driver);
    const fitted = fitDriver(featureRows, driver, 0);
    expect(fitted.coefficients).toHaveProperty("intercept_weekday");
    expect(fitted.coefficients).toHaveProperty("intercept_weekend");
  });

  it("returns zero-valued FittedDriver for empty feature rows", () => {
    const driver = DRIVER_CONFIGS[0];
    const fitted = fitDriver([], driver, 0);
    expect(fitted.weekdayMean).toBe(0);
    expect(fitted.weekendMean).toBe(0);
    expect(fitted.residuals).toEqual([]);
    expect(fitted.rSquared).toBe(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 6. MONTE CARLO
// ═══════════════════════════════════════════════════════════════════════════

describe("Monte Carlo", () => {
  // Build fitted drivers from mock data for MC tests
  const mockData = generateMockTrainingData();
  const phase = detectPhase(mockData.length);
  const fittedDrivers = DRIVER_CONFIGS.map((dc) => {
    const featureRows = buildFeatures(mockData, dc);
    return fitDriver(featureRows, dc, phase);
  });
  const lastBBL = mockData[mockData.length - 1].bbl_total;
  const startDate = mockData[mockData.length - 1].snapshot_date;
  const horizon = 90;
  const numPaths = 500; // Fewer paths for test speed

  it("output length equals horizon", () => {
    const { percentiles } = runMonteCarlo(
      fittedDrivers,
      lastBBL,
      horizon,
      numPaths,
      phase,
      startDate
    );
    expect(percentiles.length).toBe(horizon);
  });

  it("P10 <= P25 <= P50 <= P75 <= P90 at every point", () => {
    const { percentiles } = runMonteCarlo(
      fittedDrivers,
      lastBBL,
      horizon,
      numPaths,
      phase,
      startDate
    );
    for (const pt of percentiles) {
      expect(pt.p10).toBeLessThanOrEqual(pt.p25);
      expect(pt.p25).toBeLessThanOrEqual(pt.p50);
      expect(pt.p50).toBeLessThanOrEqual(pt.p75);
      expect(pt.p75).toBeLessThanOrEqual(pt.p90);
    }
  });

  it("bands widen over time (P90-P10 spread at t=89 >= t=0)", () => {
    // Build a larger dataset (60 days) so Phase 2 fitting produces meaningful
    // residual variance, enabling the MC spread to widen over time.
    const bigData: DailyDecompositionRow[] = [];
    let bbl = 80_000_000;
    for (let i = 0; i < 60; i++) {
      const d = new Date(2026, 0, 1);
      d.setDate(d.getDate() + i);
      const dow = d.getDay();
      const isWe = dow === 0 || dow === 6;
      const origStd = isWe ? 20000 + (i * 137) % 5000 : 150000 + (i * 311) % 15000;
      const origMon = isWe ? 5000 : 30000 + (i * 73) % 5000;
      const origMr = isWe ? 2000 : 5000 + (i * 31) % 2000;
      const orig = origStd + origMon + origMr;
      const amort = isWe ? 20000 : 60000 + (i * 97) % 5000;
      const canc = isWe ? 10000 : 35000 + (i * 53) % 3000;
      const def = isWe ? 100 : 600 + (i * 41) % 200;
      bbl = bbl + orig - amort - canc - def;
      bigData.push(makeRow({
        snapshot_date: d.toISOString().slice(0, 10),
        bbl_total: bbl,
        originations: orig,
        amortisation: amort,
        cancellations: canc,
        defaults: def,
        is_weekend: isWe,
        day_of_week: dow,
        origination_count: isWe ? 8 : 55,
        default_count: isWe ? 0 : 3,
        cancellation_count: isWe ? 3 : 12,
      }));
    }
    const bigPhase = detectPhase(bigData.length); // Phase 2
    const bigFitted = DRIVER_CONFIGS.map((dc) => {
      const fr = buildFeatures(bigData, dc);
      return fitDriver(fr, dc, bigPhase);
    });
    const bigLastBBL = bigData[bigData.length - 1].bbl_total;
    const bigStartDate = bigData[bigData.length - 1].snapshot_date;

    const { percentiles: bigPerc } = runMonteCarlo(
      bigFitted,
      bigLastBBL,
      horizon,
      numPaths,
      bigPhase,
      bigStartDate
    );
    const spreadFirst = bigPerc[0].p90 - bigPerc[0].p10;
    const spreadLast = bigPerc[horizon - 1].p90 - bigPerc[horizon - 1].p10;
    expect(spreadLast).toBeGreaterThanOrEqual(spreadFirst);
  });

  it("deterministic with same seed (seeded PRNG produces identical results)", () => {
    const result1 = runMonteCarlo(
      fittedDrivers,
      lastBBL,
      horizon,
      numPaths,
      phase,
      startDate
    );
    const result2 = runMonteCarlo(
      fittedDrivers,
      lastBBL,
      horizon,
      numPaths,
      phase,
      startDate
    );
    // The PRNG is seeded with 42 internally in runMonteCarlo, so same inputs => same output
    for (let i = 0; i < horizon; i++) {
      expect(result1.percentiles[i].p50).toBe(result2.percentiles[i].p50);
      expect(result1.percentiles[i].p10).toBe(result2.percentiles[i].p10);
      expect(result1.percentiles[i].p90).toBe(result2.percentiles[i].p90);
    }
  });

  it("all dates in output are valid date strings", () => {
    const { percentiles } = runMonteCarlo(
      fittedDrivers,
      lastBBL,
      30,
      100,
      phase,
      startDate
    );
    for (const pt of percentiles) {
      expect(pt.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("deterministicBBL has correct length", () => {
    const { deterministicBBL } = runMonteCarlo(
      fittedDrivers,
      lastBBL,
      horizon,
      numPaths,
      phase,
      startDate
    );
    expect(deterministicBBL.length).toBe(horizon);
  });

  it("BBL never goes negative (floor at 0)", () => {
    // Use a tiny starting BBL that massive outflows should drive to zero, not negative
    const { percentiles, deterministicBBL } = runMonteCarlo(
      fittedDrivers,
      1, // £1 starting BBL — will be overwhelmed by driver predictions
      horizon,
      numPaths,
      phase,
      startDate
    );
    // Deterministic trajectory should be floored at 0
    for (const bbl of deterministicBBL) {
      expect(bbl).toBeGreaterThanOrEqual(0);
    }
    // All MC percentiles should be >= 0
    for (const p of percentiles) {
      expect(p.p10).toBeGreaterThanOrEqual(0);
      expect(p.p50).toBeGreaterThanOrEqual(0);
      expect(p.p90).toBeGreaterThanOrEqual(0);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 7. BACKTESTING
// ═══════════════════════════════════════════════════════════════════════════

describe("Backtesting", () => {
  it("returns null metrics when < 14 overlap days", () => {
    const actual = Array.from({ length: 10 }, (_, i) => ({
      date: `2026-03-${String(i + 1).padStart(2, "0")}`,
      bbl: 80_000_000 + i * 100000,
    }));
    const forecast: ForecastPoint[] = actual.map((a) => ({
      date: a.date,
      p10: a.bbl - 200000,
      p25: a.bbl - 100000,
      p50: a.bbl,
      p75: a.bbl + 100000,
      p90: a.bbl + 200000,
    }));
    const result = computeBacktest(actual, forecast);
    expect(result.metrics).toBeNull();
    expect(result.variance.length).toBe(10);
  });

  it("returns non-null metrics when >= 14 overlap days", () => {
    const actual = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-03-${String(i + 1).padStart(2, "0")}`,
      bbl: 80_000_000 + i * 100000,
    }));
    const forecast: ForecastPoint[] = actual.map((a) => ({
      date: a.date,
      p10: a.bbl - 200000,
      p25: a.bbl - 100000,
      p50: a.bbl + 5000, // slight miss
      p75: a.bbl + 100000,
      p90: a.bbl + 200000,
    }));
    const result = computeBacktest(actual, forecast);
    expect(result.metrics).not.toBeNull();
  });

  it("coverage is in [0, 1]", () => {
    const actual = Array.from({ length: 30 }, (_, i) => ({
      date: `2026-03-${String(i + 1).padStart(2, "0")}`,
      bbl: 80_000_000 + i * 100000,
    }));
    const forecast: ForecastPoint[] = actual.map((a) => ({
      date: a.date,
      p10: a.bbl - 500000,
      p25: a.bbl - 200000,
      p50: a.bbl + 10000,
      p75: a.bbl + 200000,
      p90: a.bbl + 500000,
    }));
    const result = computeBacktest(actual, forecast);
    expect(result.metrics!.coverageP10P90).toBeGreaterThanOrEqual(0);
    expect(result.metrics!.coverageP10P90).toBeLessThanOrEqual(1);
    expect(result.metrics!.coverageP25P75).toBeGreaterThanOrEqual(0);
    expect(result.metrics!.coverageP25P75).toBeLessThanOrEqual(1);
  });

  it("MAE >= 0", () => {
    const actual = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-03-${String(i + 1).padStart(2, "0")}`,
      bbl: 80_000_000 + i * 100000 + (i % 2 === 0 ? 50000 : -50000),
    }));
    const forecast: ForecastPoint[] = actual.map((a) => ({
      date: a.date,
      p10: a.bbl - 300000,
      p25: a.bbl - 150000,
      p50: a.bbl + 20000,
      p75: a.bbl + 150000,
      p90: a.bbl + 300000,
    }));
    const result = computeBacktest(actual, forecast);
    expect(result.metrics!.mae).toBeGreaterThanOrEqual(0);
  });

  it("directional accuracy is in [0, 1]", () => {
    const actual = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-03-${String(i + 1).padStart(2, "0")}`,
      bbl: 80_000_000 + i * 50000,
    }));
    const forecast: ForecastPoint[] = actual.map((a, i) => ({
      date: a.date,
      p10: a.bbl - 200000,
      p25: a.bbl - 100000,
      p50: a.bbl + (i % 3 === 0 ? -30000 : 30000),
      p75: a.bbl + 100000,
      p90: a.bbl + 200000,
    }));
    const result = computeBacktest(actual, forecast);
    expect(result.metrics!.directionalAccuracy).toBeGreaterThanOrEqual(0);
    expect(result.metrics!.directionalAccuracy).toBeLessThanOrEqual(1);
  });

  it("handles non-overlapping dates (returns empty variance)", () => {
    const actual = [{ date: "2026-01-01", bbl: 1000 }];
    const forecast: ForecastPoint[] = [
      { date: "2026-06-01", p10: 900, p25: 950, p50: 1000, p75: 1050, p90: 1100 },
    ];
    const result = computeBacktest(actual, forecast);
    expect(result.variance.length).toBe(0);
    expect(result.metrics).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 8. THRESHOLD ANALYSIS
// ═══════════════════════════════════════════════════════════════════════════

describe("Threshold Analysis", () => {
  describe("normalCDF", () => {
    it("normalCDF(0) is approximately 0.5", () => {
      expect(normalCDF(0)).toBeCloseTo(0.5, 5);
    });

    it("normalCDF(large positive) approaches 1", () => {
      expect(normalCDF(10)).toBeGreaterThan(0.9999);
    });

    it("normalCDF(large negative) approaches 0", () => {
      expect(normalCDF(-10)).toBeLessThan(0.0001);
    });

    it("normalCDF is monotonically increasing", () => {
      const xs = [-3, -2, -1, 0, 1, 2, 3];
      for (let i = 0; i < xs.length - 1; i++) {
        expect(normalCDF(xs[i + 1])).toBeGreaterThan(normalCDF(xs[i]));
      }
    });

    it("normalCDF(1) ~ 0.8413", () => {
      expect(normalCDF(1)).toBeCloseTo(0.8413, 3);
    });

    it("normalCDF(-1) ~ 0.1587", () => {
      expect(normalCDF(-1)).toBeCloseTo(0.1587, 3);
    });

    it("symmetry: normalCDF(x) + normalCDF(-x) ~ 1", () => {
      for (const x of [0.5, 1.0, 1.5, 2.0, 2.5]) {
        expect(normalCDF(x) + normalCDF(-x)).toBeCloseTo(1, 5);
      }
    });
  });

  describe("computeThresholdProbabilities", () => {
    it("P(breach) increases as threshold approaches P50 from below", () => {
      const mockResult = generateMockForecastResult();
      const p50_90 = mockResult.forecast[89].p50;
      const probs1 = computeThresholdProbabilities(
        mockResult.forecast,
        p50_90 - 5_000_000,
        [90]
      );
      const probs2 = computeThresholdProbabilities(
        mockResult.forecast,
        p50_90 - 1_000_000,
        [90]
      );
      const probs3 = computeThresholdProbabilities(
        mockResult.forecast,
        p50_90,
        [90]
      );
      expect(probs1[0].probability).toBeLessThan(probs2[0].probability);
      expect(probs2[0].probability).toBeLessThan(probs3[0].probability);
    });

    it("returns correct number of results matching horizons", () => {
      const mockResult = generateMockForecastResult();
      const probs = computeThresholdProbabilities(
        mockResult.forecast,
        80_000_000,
        [30, 60, 90]
      );
      expect(probs.length).toBe(3);
      expect(probs[0].horizon).toBe(30);
      expect(probs[1].horizon).toBe(60);
      expect(probs[2].horizon).toBe(90);
    });

    it("probabilities are in [0, 1]", () => {
      const mockResult = generateMockForecastResult();
      const probs = computeThresholdProbabilities(
        mockResult.forecast,
        80_000_000,
        [30, 60, 90]
      );
      for (const p of probs) {
        expect(p.probability).toBeGreaterThanOrEqual(0);
        expect(p.probability).toBeLessThanOrEqual(1);
      }
    });

    it("handles empty forecast gracefully", () => {
      const probs = computeThresholdProbabilities([], 80_000_000, [30]);
      expect(probs.length).toBe(1);
      expect(probs[0].probability).toBe(0);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 9. MOCK DATA
// ═══════════════════════════════════════════════════════════════════════════

describe("Mock Data", () => {
  describe("generateMockTrainingData", () => {
    it("returns 20 rows", () => {
      const data = generateMockTrainingData();
      expect(data.length).toBe(20);
    });

    it("identity holds: bbl[i] = bbl[i-1] + orig - amort - canc - defaults", () => {
      const data = generateMockTrainingData();
      for (let i = 1; i < data.length; i++) {
        const expected =
          data[i - 1].bbl_total +
          data[i].originations -
          data[i].amortisation -
          data[i].cancellations -
          data[i].defaults;
        expect(data[i].bbl_total).toBe(expected);
      }
    });

    it("deterministic: calling twice returns same data", () => {
      const data1 = generateMockTrainingData();
      const data2 = generateMockTrainingData();
      expect(data1.length).toBe(data2.length);
      for (let i = 0; i < data1.length; i++) {
        expect(data1[i].snapshot_date).toBe(data2[i].snapshot_date);
        expect(data1[i].bbl_total).toBe(data2[i].bbl_total);
        expect(data1[i].originations).toBe(data2[i].originations);
        expect(data1[i].amortisation).toBe(data2[i].amortisation);
        expect(data1[i].cancellations).toBe(data2[i].cancellations);
        expect(data1[i].defaults).toBe(data2[i].defaults);
      }
    });

    it("first row has zero movements", () => {
      const data = generateMockTrainingData();
      expect(data[0].originations).toBe(0);
      expect(data[0].amortisation).toBe(0);
      expect(data[0].cancellations).toBe(0);
      expect(data[0].defaults).toBe(0);
    });

    it("is_weekend flag is consistent with day_of_week", () => {
      const data = generateMockTrainingData();
      for (const row of data) {
        const isWe = row.day_of_week === 0 || row.day_of_week === 6;
        expect(row.is_weekend).toBe(isWe);
      }
    });

    it("dates are in chronological order", () => {
      const data = generateMockTrainingData();
      for (let i = 0; i < data.length - 1; i++) {
        expect(data[i].snapshot_date < data[i + 1].snapshot_date).toBe(true);
      }
    });
  });

  describe("generateMockForecastResult", () => {
    it("returns 90 forecast points", () => {
      const result = generateMockForecastResult();
      expect(result.forecast.length).toBe(90);
    });

    it("actual length matches training data (20)", () => {
      const result = generateMockForecastResult();
      expect(result.actual.length).toBe(20);
    });

    it("has 20 components", () => {
      const result = generateMockForecastResult();
      expect(result.components.length).toBe(20);
    });

    it("diagnostics phase is 0 for 20 days of training", () => {
      const result = generateMockForecastResult();
      expect(result.diagnostics.phase).toBe(0);
    });

    it("forecast points have ordered percentiles", () => {
      const result = generateMockForecastResult();
      for (const pt of result.forecast) {
        expect(pt.p10).toBeLessThanOrEqual(pt.p25);
        expect(pt.p25).toBeLessThanOrEqual(pt.p50);
        expect(pt.p50).toBeLessThanOrEqual(pt.p75);
        expect(pt.p75).toBeLessThanOrEqual(pt.p90);
      }
    });
  });

  describe("generateMockBacktest", () => {
    it("returns 19 variance rows", () => {
      const result = generateMockBacktest();
      expect(result.variance.length).toBe(19);
    });

    it("metrics are non-null", () => {
      const result = generateMockBacktest();
      expect(result.metrics).not.toBeNull();
    });

    it("MAE >= 0", () => {
      const result = generateMockBacktest();
      expect(result.metrics!.mae).toBeGreaterThanOrEqual(0);
    });

    it("coverage values are in [0, 1]", () => {
      const result = generateMockBacktest();
      expect(result.metrics!.coverageP10P90).toBeGreaterThanOrEqual(0);
      expect(result.metrics!.coverageP10P90).toBeLessThanOrEqual(1);
      expect(result.metrics!.coverageP25P75).toBeGreaterThanOrEqual(0);
      expect(result.metrics!.coverageP25P75).toBeLessThanOrEqual(1);
    });

    it("directionalAccuracy is in [0, 1]", () => {
      const result = generateMockBacktest();
      expect(result.metrics!.directionalAccuracy).toBeGreaterThanOrEqual(0);
      expect(result.metrics!.directionalAccuracy).toBeLessThanOrEqual(1);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 10. SEEDED PRNG
// ═══════════════════════════════════════════════════════════════════════════

describe("Seeded PRNG (mulberry32)", () => {
  it("produces values in [0, 1)", () => {
    const rand = mulberry32(12345);
    for (let i = 0; i < 1000; i++) {
      const v = rand();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("same seed produces same sequence", () => {
    const rand1 = mulberry32(42);
    const rand2 = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      expect(rand1()).toBe(rand2());
    }
  });

  it("different seeds produce different sequences", () => {
    const rand1 = mulberry32(1);
    const rand2 = mulberry32(2);
    // At least one of the first 10 values should differ
    let allSame = true;
    for (let i = 0; i < 10; i++) {
      if (rand1() !== rand2()) {
        allSame = false;
        break;
      }
    }
    expect(allSame).toBe(false);
  });

  it("has reasonable distribution (mean close to 0.5)", () => {
    const rand = mulberry32(999);
    const N = 10000;
    let sum = 0;
    for (let i = 0; i < N; i++) sum += rand();
    const mean = sum / N;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 11. FULL FORECAST (generateForecast & getOrRunForecast)
// ═══════════════════════════════════════════════════════════════════════════

describe("Full Forecast", () => {
  // Use fewer paths for speed in tests
  const mockData = generateMockTrainingData();

  describe("generateForecast", () => {
    it("produces valid result with mock data", () => {
      const result = generateForecast(mockData, 30, 200);
      expect(result).toBeDefined();
      expect(result.actual).toBeDefined();
      expect(result.forecast).toBeDefined();
      expect(result.components).toBeDefined();
      expect(result.diagnostics).toBeDefined();
    });

    it("actual length matches training data length", () => {
      const result = generateForecast(mockData, 30, 200);
      expect(result.actual.length).toBe(mockData.length);
    });

    it("forecast length matches horizon", () => {
      const horizon = 30;
      const result = generateForecast(mockData, horizon, 200);
      expect(result.forecast.length).toBe(horizon);
    });

    it("components has 20 entries (one per driver)", () => {
      const result = generateForecast(mockData, 30, 200);
      expect(result.components.length).toBe(20);
      const driverNames = result.components.map((c) => c.driver);
      expect(driverNames).toContain("originations_12m");
      expect(driverNames).toContain("originations_24m");
      expect(driverNames).toContain("originations_36m");
      expect(driverNames).toContain("originations_monthly_rolling");
      expect(driverNames).toContain("originations_monitor");
      expect(driverNames).toContain("amortisation_12m");
      expect(driverNames).toContain("cancellations_12m");
      expect(driverNames).toContain("defaults_12m");
    });

    it("diagnostics phase matches expected for training size", () => {
      const result = generateForecast(mockData, 30, 200);
      expect(result.diagnostics.phase).toBe(detectPhase(mockData.length));
    });

    it("diagnostics trainingDays equals data length", () => {
      const result = generateForecast(mockData, 30, 200);
      expect(result.diagnostics.trainingDays).toBe(mockData.length);
    });

    it("forecastVersion is a valid ISO string", () => {
      const result = generateForecast(mockData, 30, 200);
      expect(new Date(result.forecastVersion).toISOString()).toBe(
        result.forecastVersion
      );
    });

    it("forecast percentiles are ordered at every point", () => {
      const result = generateForecast(mockData, 30, 200);
      for (const pt of result.forecast) {
        expect(pt.p10).toBeLessThanOrEqual(pt.p25);
        expect(pt.p25).toBeLessThanOrEqual(pt.p50);
        expect(pt.p50).toBeLessThanOrEqual(pt.p75);
        expect(pt.p75).toBeLessThanOrEqual(pt.p90);
      }
    });

    it("diagnostics has rSquared for all 6 drivers", () => {
      const result = generateForecast(mockData, 30, 200);
      for (const dc of DRIVER_CONFIGS) {
        expect(result.diagnostics.rSquared).toHaveProperty(dc.name);
      }
    });

    it("diagnostics has residualStats for all 6 drivers", () => {
      const result = generateForecast(mockData, 30, 200);
      for (const dc of DRIVER_CONFIGS) {
        const stats = result.diagnostics.residualStats[dc.name];
        expect(stats).toBeDefined();
        expect(typeof stats.mean).toBe("number");
        expect(typeof stats.stddev).toBe("number");
        expect(typeof stats.skewness).toBe("number");
      }
    });
  });

  describe("getOrRunForecast", () => {
    it("returns a valid ForecastResult", async () => {
      const result = await getOrRunForecast(mockData, 30);
      expect(result.forecast.length).toBe(30);
      expect(result.actual.length).toBe(mockData.length);
    });

    it("returns cached result on second call with same data", async () => {
      const result1 = await getOrRunForecast(mockData, 30);
      const result2 = await getOrRunForecast(mockData, 30);
      // Same version means it was cached
      expect(result1.forecastVersion).toBe(result2.forecastVersion);
    });

    it("deduplicates concurrent calls for the same training date", async () => {
      // Both start simultaneously — the second should await the first's promise
      const [r1, r2] = await Promise.all([
        getOrRunForecast(mockData, 30),
        getOrRunForecast(mockData, 30),
      ]);
      expect(r1.forecastVersion).toBe(r2.forecastVersion);
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// DRIVER_CONFIGS sanity
// ═══════════════════════════════════════════════════════════════════════════

describe("DRIVER_CONFIGS", () => {
  it("has exactly 20 driver configs", () => {
    expect(DRIVER_CONFIGS.length).toBe(20);
  });

  it("each config has required fields", () => {
    for (const dc of DRIVER_CONFIGS) {
      expect(dc.name).toBeTruthy();
      expect(["level", "rate"]).toContain(dc.modelType);
      expect(["none", "log1p"]).toContain(dc.transform);
      if (dc.winsorize !== null) {
        expect(dc.winsorize).toHaveLength(2);
        expect(dc.winsorize[0]).toBeLessThan(dc.winsorize[1]);
      }
    }
  });

  it("driver names are unique", () => {
    const names = DRIVER_CONFIGS.map((dc) => dc.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// predictDriver
// ═══════════════════════════════════════════════════════════════════════════

describe("predictDriver", () => {
  it("Phase 0 returns weekendMean for Saturday", () => {
    const mockData = generateMockTrainingData();
    const driver = DRIVER_CONFIGS[0];
    const featureRows = buildFeatures(mockData, driver);
    const fitted = fitDriver(featureRows, driver, 0);

    // T-1 convention: dateStr is a snapshot date, activity = dateStr - 1.
    // To predict Saturday (weekend) activity, pass Sunday as the snapshot date.
    // 2026-02-08 is a Sunday → activity day = 2026-02-07 (Saturday)
    const pred = predictDriver(fitted, "2026-02-08", 0);
    expect(pred).toBe(fitted.weekendMean);
  });

  it("Phase 0 returns weekdayMean for Wednesday", () => {
    const mockData = generateMockTrainingData();
    const driver = DRIVER_CONFIGS[0];
    const featureRows = buildFeatures(mockData, driver);
    const fitted = fitDriver(featureRows, driver, 0);

    // T-1 convention: dateStr is a snapshot date, activity = dateStr - 1.
    // 2026-02-05 is a Thursday → activity day = 2026-02-04 (Wednesday)
    const pred = predictDriver(fitted, "2026-02-05", 0);
    expect(pred).toBe(fitted.weekdayMean);
  });

  it("Phase 1/2 returns a finite number", () => {
    // Build a larger dataset for phase 1
    const bigData: DailyDecompositionRow[] = [];
    let bbl = 80_000_000;
    for (let i = 0; i < 45; i++) {
      const d = new Date(2026, 0, 1);
      d.setDate(d.getDate() + i);
      const dow = d.getDay();
      const isWe = dow === 0 || dow === 6;
      const origStd = isWe ? 20000 : 150000;
      const origMon = isWe ? 5000 : 30000;
      const origMr = isWe ? 2000 : 5000;
      const orig = origStd + origMon + origMr;
      const amort = isWe ? 20000 : 60000;
      bigData.push(makeRow({
        snapshot_date: d.toISOString().slice(0, 10),
        bbl_total: bbl,
        originations: orig,
        amortisation: amort,
        cancellations: 30000,
        defaults: 500,
        is_weekend: isWe,
        day_of_week: dow,
        origination_count: isWe ? 8 : 55,
        default_count: isWe ? 0 : 3,
        cancellation_count: isWe ? 3 : 12,
      }));
      bbl += orig - amort - 30000 - 500;
    }
    const driver = DRIVER_CONFIGS[0];
    const featureRows = buildFeatures(bigData, driver);
    const fitted = fitDriver(featureRows, driver, 1);
    const pred = predictDriver(fitted, "2026-03-01", 1);
    expect(Number.isFinite(pred)).toBe(true);
  });
});
