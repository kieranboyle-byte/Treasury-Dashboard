import {
  computeVaR,
  runStressScenario,
  computeBreachProbabilities,
  STRESS_SCENARIOS,
} from "@/lib/risk-analytics";

describe("risk-analytics", () => {
  describe("computeVaR", () => {
    it("computes VaR and CVaR for a declining portfolio", () => {
      // BBL starts at 100M, P10 drops to 90M, P25 to 95M, P50 stays at 98M
      const result = computeVaR(100_000_000, 90_000_000, 95_000_000, 98_000_000, 30);
      expect(result.var95).toBeGreaterThan(0);
      expect(result.var99).toBeGreaterThan(result.var95);
      expect(result.cvar95).toBeGreaterThan(result.var95);
      expect(result.cvar99).toBeGreaterThan(result.var99);
      expect(result.horizonDays).toBe(30);
    });

    it("returns zero VaR when portfolio grows at all percentiles", () => {
      // All percentiles above start → no loss
      const result = computeVaR(80_000_000, 82_000_000, 84_000_000, 86_000_000, 30);
      expect(result.var95).toBe(0);
      expect(result.var99).toBe(0);
      expect(result.cvar95).toBe(0);
      expect(result.cvar99).toBe(0);
    });

    it("handles equal P10 and P25 (zero spread)", () => {
      const result = computeVaR(100_000_000, 95_000_000, 95_000_000, 98_000_000, 30);
      expect(result.var95).toBeGreaterThan(0);
      expect(Number.isFinite(result.var95)).toBe(true);
      expect(Number.isFinite(result.cvar99)).toBe(true);
    });

    it("handles startBBL of zero", () => {
      const result = computeVaR(0, 0, 0, 0, 30);
      expect(result.var95).toBe(0);
      expect(result.var99).toBe(0);
    });
  });

  describe("runStressScenario", () => {
    const baseParams = {
      startBBL: 80_000_000,
      baseBBLEnd: 82_000_000,
      dailyOrig: 300_000,
      dailyAmort: 200_000,
      dailyCanc: 50_000,
      dailyDef: 30_000,
      horizonDays: 30,
    };

    it("origination freeze reduces BBL below base", () => {
      const scenario = STRESS_SCENARIOS.find((s) => s.name === "Origination Freeze")!;
      const result = runStressScenario(
        baseParams.startBBL, baseParams.baseBBLEnd,
        baseParams.dailyOrig, baseParams.dailyAmort,
        baseParams.dailyCanc, baseParams.dailyDef,
        baseParams.horizonDays, scenario
      );
      expect(result.stressedBBL).toBeLessThan(baseParams.startBBL);
      expect(result.deltaFromBase).toBeLessThan(0);
      expect(result.deltaPct).toBeLessThan(0);
    });

    it("default spike produces lower BBL than base", () => {
      const scenario = STRESS_SCENARIOS.find((s) => s.name === "Default Spike")!;
      const result = runStressScenario(
        baseParams.startBBL, baseParams.baseBBLEnd,
        baseParams.dailyOrig, baseParams.dailyAmort,
        baseParams.dailyCanc, baseParams.dailyDef,
        baseParams.horizonDays, scenario
      );
      expect(result.deltaFromBase).toBeLessThan(0);
    });

    it("computes breach probability = 1 when stressed BBL < threshold", () => {
      const scenario = STRESS_SCENARIOS.find((s) => s.name === "Origination Freeze")!;
      const result = runStressScenario(
        baseParams.startBBL, baseParams.baseBBLEnd,
        baseParams.dailyOrig, baseParams.dailyAmort,
        baseParams.dailyCanc, baseParams.dailyDef,
        baseParams.horizonDays, scenario, 90_000_000 // threshold above any stressed BBL
      );
      expect(result.breachProbability).toBe(1.0);
    });

    it("computes breach probability = 0 when stressed BBL well above threshold", () => {
      const scenario = STRESS_SCENARIOS[0];
      const result = runStressScenario(
        baseParams.startBBL, baseParams.baseBBLEnd,
        baseParams.dailyOrig, baseParams.dailyAmort,
        baseParams.dailyCanc, baseParams.dailyDef,
        baseParams.horizonDays, scenario, 1_000_000 // very low threshold
      );
      expect(result.breachProbability).toBe(0);
    });

    it("BBL never goes negative", () => {
      const scenario = STRESS_SCENARIOS.find((s) => s.name === "Combined Stress")!;
      const result = runStressScenario(
        1_000_000, 1_000_000,
        0, 500_000, 500_000, 500_000,
        30, scenario
      );
      expect(result.stressedBBL).toBeGreaterThanOrEqual(0);
    });
  });

  describe("computeBreachProbabilities", () => {
    // Percentiles: p10=80M, p25=85M, p50=90M, p75=95M, p90=100M
    const p10 = 80_000_000;
    const p25 = 85_000_000;
    const p50 = 90_000_000;
    const p75 = 95_000_000;
    const p90 = 100_000_000;

    it("returns ~0.95 when threshold >= P90", () => {
      expect(computeBreachProbabilities(p10, p25, p50, p75, p90, 100_000_000)).toBe(0.95);
      expect(computeBreachProbabilities(p10, p25, p50, p75, p90, 110_000_000)).toBe(0.95);
    });

    it("returns low probability when threshold < P10", () => {
      const prob = computeBreachProbabilities(p10, p25, p50, p75, p90, 70_000_000);
      expect(prob).toBeLessThan(0.10);
      expect(prob).toBeGreaterThanOrEqual(0);
    });

    it("returns ~0.10 when threshold = P10", () => {
      const prob = computeBreachProbabilities(p10, p25, p50, p75, p90, p10);
      // At P10 boundary: should be at the start of the 10-25% band
      expect(prob).toBeGreaterThanOrEqual(0.05);
      expect(prob).toBeLessThanOrEqual(0.15);
    });

    it("returns ~0.50 when threshold = P50", () => {
      const prob = computeBreachProbabilities(p10, p25, p50, p75, p90, p50);
      expect(prob).toBeGreaterThanOrEqual(0.40);
      expect(prob).toBeLessThanOrEqual(0.55);
    });

    it("interpolates between P25 and P50", () => {
      const prob = computeBreachProbabilities(p10, p25, p50, p75, p90, 87_500_000);
      expect(prob).toBeGreaterThan(0.25);
      expect(prob).toBeLessThan(0.50);
    });

    it("handles all-equal percentiles without NaN", () => {
      const prob = computeBreachProbabilities(90, 90, 90, 90, 90, 90);
      expect(Number.isFinite(prob)).toBe(true);
    });
  });

  describe("STRESS_SCENARIOS", () => {
    it("has 4 predefined scenarios", () => {
      expect(STRESS_SCENARIOS).toHaveLength(4);
    });

    it("each scenario has valid multipliers", () => {
      for (const s of STRESS_SCENARIOS) {
        expect(s.originationMultiplier).toBeGreaterThanOrEqual(0);
        expect(s.amortisationMultiplier).toBeGreaterThanOrEqual(0);
        expect(s.cancellationMultiplier).toBeGreaterThanOrEqual(0);
        expect(s.defaultMultiplier).toBeGreaterThanOrEqual(0);
      }
    });
  });
});
