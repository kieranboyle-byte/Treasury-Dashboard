import {
  computeForecastErrors,
  updateBiasCorrections,
  getCorrectionForDriverDow,
  buildForecastSnapshot,
  computeComponentRatios,
  updateComponentRatios,
  getComponentRatio,
} from "@/lib/self-correction";
import type {
  DailyDecompositionRow,
  DailyDriverPrediction,
  BiasCorrection,
  DriverName,
  ComponentRatioCorrection,
} from "@/lib/forecast-types";

// Helper to build a minimal DailyDecompositionRow
function makeRow(date: string, overrides: Partial<DailyDecompositionRow> = {}): DailyDecompositionRow {
  return {
    snapshot_date: date,
    bbl_total: 80_000_000,
    originations: 200_000,
    originations_12m: 80_000,
    originations_24m: 60_000,
    originations_36m: 40_000,
    originations_monthly_rolling: 15_000,
    originations_monitor: 5_000,
    amortisation: -150_000,
    amortisation_12m: -30_000,
    amortisation_24m: -40_000,
    amortisation_36m: -50_000,
    amortisation_monthly_rolling: -20_000,
    amortisation_monitor: -10_000,
    cancellations: -30_000,
    cancellations_12m: -10_000,
    cancellations_24m: -8_000,
    cancellations_36m: -6_000,
    cancellations_monthly_rolling: -4_000,
    cancellations_monitor: -2_000,
    defaults: -20_000,
    defaults_12m: -5_000,
    defaults_24m: -5_000,
    defaults_36m: -5_000,
    defaults_monthly_rolling: -3_000,
    defaults_monitor: -2_000,
    is_weekend: false,
    day_of_week: 1,
    origination_count: 10,
    origination_count_12m: 4,
    origination_count_24m: 3,
    origination_count_36m: 2,
    origination_count_monthly_rolling: 1,
    origination_count_monitor: 0,
    origination_count_standard: 9,
    origination_count_secondary: 0,
    originations_standard: 180_000,
    originations_secondary: 0,
    cancellation_count: 5,
    cancellation_count_12m: 2,
    cancellation_count_24m: 1,
    cancellation_count_36m: 1,
    cancellation_count_monthly_rolling: 1,
    cancellation_count_monitor: 0,
    default_count: 3,
    default_count_12m: 1,
    default_count_24m: 1,
    default_count_36m: 1,
    default_count_monthly_rolling: 0,
    default_count_monitor: 0,
    term_metrics_12m: { aov: 18_000, monthly_payment: 1_600, device_rv: 500, yield_pct: 12.5 },
    term_metrics_24m: { aov: 20_000, monthly_payment: 900, device_rv: 600, yield_pct: 11.0 },
    term_metrics_36m: { aov: 22_000, monthly_payment: 700, device_rv: 700, yield_pct: 10.0 },
    term_metrics_monthly_rolling: { aov: 15_000, monthly_payment: 1_200, device_rv: 400, yield_pct: 13.0 },
    term_metrics_monitor: { aov: 10_000, monthly_payment: 800, device_rv: 300, yield_pct: 14.0 },
    ...overrides,
  };
}

// Helper to build a minimal DailyDriverPrediction
function makePrediction(date: string, overrides: Partial<DailyDriverPrediction> = {}): DailyDriverPrediction {
  return {
    date,
    bbl: 80_000_000,
    originations: 200_000,
    originations_12m: 80_000,
    originations_24m: 60_000,
    originations_36m: 40_000,
    originations_monthly_rolling: 15_000,
    originations_monitor: 5_000,
    originations_standard: 180_000,
    originations_secondary: 0,
    amortisation: -150_000,
    amortisation_12m: -30_000,
    amortisation_24m: -40_000,
    amortisation_36m: -50_000,
    amortisation_monthly_rolling: -20_000,
    amortisation_monitor: -10_000,
    cancellations: -30_000,
    cancellations_12m: -10_000,
    cancellations_24m: -8_000,
    cancellations_36m: -6_000,
    cancellations_monthly_rolling: -4_000,
    cancellations_monitor: -2_000,
    defaults: -20_000,
    defaults_12m: -5_000,
    defaults_24m: -5_000,
    defaults_36m: -5_000,
    defaults_monthly_rolling: -3_000,
    defaults_monitor: -2_000,
    origination_count: 10,
    origination_count_12m: 4,
    origination_count_24m: 3,
    origination_count_36m: 2,
    origination_count_monthly_rolling: 1,
    origination_count_monitor: 0,
    origination_count_standard: 9,
    origination_count_secondary: 0,
    cancellation_count: 5,
    cancellation_count_12m: 2,
    cancellation_count_24m: 1,
    cancellation_count_36m: 1,
    cancellation_count_monthly_rolling: 1,
    cancellation_count_monitor: 0,
    default_count: 3,
    default_count_12m: 1,
    default_count_24m: 1,
    default_count_36m: 1,
    default_count_monthly_rolling: 0,
    default_count_monitor: 0,
    origination_aov: 20_000,
    term_metrics_12m: { aov: 18_000, monthly_payment: 1_600, device_rv: 500, yield_pct: 12.5 },
    term_metrics_24m: { aov: 20_000, monthly_payment: 900, device_rv: 600, yield_pct: 11.0 },
    term_metrics_36m: { aov: 22_000, monthly_payment: 700, device_rv: 700, yield_pct: 10.0 },
    term_metrics_monthly_rolling: { aov: 15_000, monthly_payment: 1_200, device_rv: 400, yield_pct: 13.0 },
    term_metrics_monitor: { aov: 10_000, monthly_payment: 800, device_rv: 300, yield_pct: 14.0 },
    ...overrides,
  };
}

describe("self-correction", () => {
  describe("computeForecastErrors", () => {
    it("computes errors for overlapping dates", () => {
      const snapshot = buildForecastSnapshot("v1", [
        makePrediction("2026-02-20", { originations_12m: 80_000 }),
      ]);
      const actuals = [
        makeRow("2026-02-20", { originations_12m: 90_000 }),
      ];
      const errors = computeForecastErrors(snapshot, actuals);
      const orig12mError = errors.find((e) => e.driver === "originations_12m");
      expect(orig12mError).toBeDefined();
      expect(orig12mError!.error).toBe(10_000); // actual - forecast
    });

    it("returns empty errors when no dates overlap", () => {
      const snapshot = buildForecastSnapshot("v1", [
        makePrediction("2026-02-20"),
      ]);
      const actuals = [makeRow("2026-02-25")];
      const errors = computeForecastErrors(snapshot, actuals);
      expect(errors).toHaveLength(0);
    });
  });

  describe("updateBiasCorrections", () => {
    it("creates new corrections from errors", () => {
      const errors = [
        { driver: "originations_12m" as DriverName, dow: 1, forecastedValue: 80_000, actualValue: 90_000, error: 10_000, errorPct: 0.125 },
        { driver: "originations_12m" as DriverName, dow: 1, forecastedValue: 80_000, actualValue: 85_000, error: 5_000, errorPct: 0.0625 },
      ];
      const corrections = updateBiasCorrections([], errors);
      expect(corrections).toHaveLength(1);
      expect(corrections[0].driver).toBe("originations_12m");
      expect(corrections[0].dow).toBe(1);
      expect(corrections[0].ewmaError).toBe(7_500); // avg of 10k and 5k
      expect(corrections[0].observationCount).toBe(2);
    });

    it("updates existing corrections via EWMA", () => {
      const existing: BiasCorrection[] = [
        { driver: "originations_12m" as DriverName, dow: 1, ewmaError: 5_000, observationCount: 5, lastUpdated: "2026-02-18" },
      ];
      const errors = [
        { driver: "originations_12m" as DriverName, dow: 1, forecastedValue: 80_000, actualValue: 90_000, error: 10_000, errorPct: 0.125 },
      ];
      const corrections = updateBiasCorrections(existing, errors, 0.15);
      expect(corrections).toHaveLength(1);
      // EWMA: (1-0.15)*5000 + 0.15*10000 = 4250 + 1500 = 5750
      expect(corrections[0].ewmaError).toBeCloseTo(5_750);
      expect(corrections[0].observationCount).toBe(6);
    });
  });

  describe("getCorrectionForDriverDow", () => {
    it("returns 0 when fewer than 3 observations (driver-level cold-start guard)", () => {
      const corrections: BiasCorrection[] = [
        { driver: "originations_12m" as DriverName, dow: 1, ewmaError: 5_000, observationCount: 2, lastUpdated: "2026-02-18" },
      ];
      expect(getCorrectionForDriverDow(corrections, "originations_12m" as DriverName, 1)).toBe(0);
    });

    it("returns correction when >= 3 observations", () => {
      const corrections: BiasCorrection[] = [
        { driver: "originations_12m" as DriverName, dow: 1, ewmaError: 5_000, observationCount: 3, lastUpdated: "2026-02-18" },
      ];
      expect(getCorrectionForDriverDow(corrections, "originations_12m" as DriverName, 1)).toBe(5_000);
    });

    it("returns 0 for untracked driver+dow", () => {
      expect(getCorrectionForDriverDow([], "originations_12m" as DriverName, 1)).toBe(0);
    });
  });

  describe("buildForecastSnapshot", () => {
    it("builds snapshot from predictions", () => {
      const predictions = [
        makePrediction("2026-02-20"),
        makePrediction("2026-02-21"),
      ];
      const snapshot = buildForecastSnapshot("v1", predictions);
      expect(snapshot.forecastVersion).toBe("v1");
      expect(snapshot.startDate).toBe("2026-02-20");
      expect(Object.keys(snapshot.predictions)).toHaveLength(2);
    });

    it("handles empty predictions", () => {
      const snapshot = buildForecastSnapshot("v1", []);
      expect(snapshot.startDate).toBe("");
      expect(Object.keys(snapshot.predictions)).toHaveLength(0);
    });
  });

  describe("computeComponentRatios", () => {
    it("computes actual/predicted ratios for each component", () => {
      const snapshot = buildForecastSnapshot("v1", [
        makePrediction("2026-02-20", {
          originations: 200_000,
          amortisation: 150_000,
          cancellations: 30_000,
          defaults: 20_000,
        }),
      ]);
      const actuals = [
        makeRow("2026-02-20", {
          originations: 100_000,
          amortisation: -120_000,
          cancellations: -15_000,
          defaults: -10_000,
        }),
      ];
      const ratios = computeComponentRatios(snapshot, actuals);
      const origRatio = ratios.find((r) => r.component === "originations");
      expect(origRatio).toBeDefined();
      expect(origRatio!.ratio).toBeCloseTo(0.5); // 100k / 200k
      const amortRatio = ratios.find((r) => r.component === "amortisation");
      expect(amortRatio).toBeDefined();
      expect(amortRatio!.ratio).toBeCloseTo(0.8); // 120k / 150k
    });
  });

  describe("updateComponentRatios", () => {
    it("creates new ratio on first observation", () => {
      const newRatios = [{ component: "originations" as const, dow: 1, ratio: 0.5 }];
      const updated = updateComponentRatios([], newRatios);
      expect(updated).toHaveLength(1);
      expect(updated[0].ewmaRatio).toBe(0.5);
      expect(updated[0].observationCount).toBe(1);
    });

    it("EWMA updates on subsequent observations", () => {
      const existing: ComponentRatioCorrection[] = [
        { component: "originations", dow: 1, ewmaRatio: 0.5, observationCount: 1, lastUpdated: "2026-02-18" },
      ];
      const newRatios = [{ component: "originations" as const, dow: 1, ratio: 0.8 }];
      const updated = updateComponentRatios(existing, newRatios, 0.15);
      // EWMA: (1-0.15)*0.5 + 0.15*0.8 = 0.425 + 0.12 = 0.545
      expect(updated[0].ewmaRatio).toBeCloseTo(0.545);
      expect(updated[0].observationCount).toBe(2);
    });
  });

  describe("getComponentRatio", () => {
    it("returns 1.0 when no data", () => {
      expect(getComponentRatio([], "originations", 1)).toBe(1.0);
    });

    it("returns ratio when data exists", () => {
      const ratios: ComponentRatioCorrection[] = [
        { component: "originations", dow: 1, ewmaRatio: 0.5, observationCount: 1, lastUpdated: "2026-02-18" },
      ];
      expect(getComponentRatio(ratios, "originations", 1)).toBe(0.5);
    });
  });
});
