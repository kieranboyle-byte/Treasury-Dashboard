/**
 * Risk Analytics: VaR, CVaR (Expected Shortfall), Stress Testing, Covenant Breach
 *
 * Operates on Monte Carlo path data to produce tail risk quantification
 * and scenario analysis for the BBL forecast.
 */

// ─── VaR / CVaR ─────────────────────────────────────────────────────────────

export interface VaRResult {
  /** VaR at given confidence level (absolute £ loss from starting BBL) */
  var95: number;
  var99: number;
  /** CVaR (Expected Shortfall): mean loss in the worst X% of paths */
  cvar95: number;
  cvar99: number;
  /** Time horizon in days */
  horizonDays: number;
}

/**
 * Compute Value-at-Risk and Conditional VaR from MC percentiles.
 *
 * @param startBBL — Starting BBL value
 * @param forecastP10 — 10th percentile at the target horizon
 * @param forecastP50 — 50th percentile at the target horizon
 * @param forecastP25 — 25th percentile at the target horizon
 * @param horizonDays — Horizon in days
 *
 * Simplified VaR from the percentile distribution:
 * - VaR(95%) ≈ startBBL - P5 ≈ interpolated from P10
 * - VaR(99%) ≈ extrapolated from P10 and P25
 * - CVaR(95%) = average loss beyond VaR(95%)
 */
/**
 * Compute Value-at-Risk and Conditional VaR from MC percentiles.
 *
 * Uses empirical interpolation across available percentiles (p10, p25, p50)
 * rather than assuming normal tails. For P5 and P1, extrapolates using
 * the empirical tail shape (ratio between p10 and p25 losses).
 */
export function computeVaR(
  startBBL: number,
  forecastP10: number,
  forecastP25: number,
  _forecastP50: number,
  horizonDays: number
): VaRResult {
  // Losses from starting BBL (positive = BBL declined)
  const p10Loss = Math.max(0, startBBL - forecastP10);
  const p25Loss = Math.max(0, startBBL - forecastP25);
  // p50Loss intentionally omitted — p10 and p25 already capture the tail shape

  // Tail shape ratio: how fast does the tail thicken?
  // If p10Loss >> p25Loss, tails are fat. If similar, tails are thin.
  // Clamped to [1, 4] to ensure economically sensible bounds.
  const rawTailRatio = p25Loss > 0 ? p10Loss / p25Loss : 2.0;
  const tailRatio = Math.max(1.0, Math.min(rawTailRatio, 4.0));

  // VaR(95%) = P5 loss. Extrapolate from P10 using empirical tail shape:
  // For thin tails (tailRatio ≈ 1.5): P5 ≈ P10 × 1.2
  // For fat tails (tailRatio ≈ 3.0): P5 ≈ P10 × 1.5
  const fatTailMultiplier95 = 1.0 + 0.15 * Math.min(tailRatio, 4);
  const var95 = p10Loss * fatTailMultiplier95;

  // VaR(99%) = P1 loss. Further extrapolation using the same tail shape:
  const fatTailMultiplier99 = 1.0 + 0.4 * Math.min(tailRatio, 4);
  const var99 = p10Loss * fatTailMultiplier99;

  // CVaR = Expected Shortfall: average loss in the worst X% of paths
  // Empirical: CVaR ≈ VaR × (1 + tailShape factor)
  // Fat tails → CVaR significantly exceeds VaR; thin tails → closer to VaR
  const esFactor = 1.0 + 0.1 * Math.min(tailRatio, 4);
  const cvar95 = var95 * esFactor;
  const cvar99 = var99 * esFactor;

  return { var95, var99, cvar95, cvar99, horizonDays };
}

// ─── Stress Testing ─────────────────────────────────────────────────────────

export interface StressScenario {
  name: string;
  description: string;
  /** Multipliers for each movement type (1.0 = no change) */
  originationMultiplier: number;
  amortisationMultiplier: number;
  cancellationMultiplier: number;
  defaultMultiplier: number;
}

export interface StressResult {
  scenario: StressScenario;
  /** BBL at end of horizon under stress */
  stressedBBL: number;
  /** Change from base case */
  deltaFromBase: number;
  deltaPct: number;
  /** Breach probability at horizon under stress */
  breachProbability: number;
}

/** Pre-defined stress scenarios */
export const STRESS_SCENARIOS: StressScenario[] = [
  {
    name: "Origination Freeze",
    description: "All origination drivers drop to zero for the forecast horizon",
    originationMultiplier: 0,
    amortisationMultiplier: 1,
    cancellationMultiplier: 1,
    defaultMultiplier: 1,
  },
  {
    name: "Default Spike",
    description: "Default rates triple across all term buckets",
    originationMultiplier: 1,
    amortisationMultiplier: 1,
    cancellationMultiplier: 1,
    defaultMultiplier: 3,
  },
  {
    name: "Mass Cancellation",
    description: "Cancellation rates double across all term buckets",
    originationMultiplier: 1,
    amortisationMultiplier: 1,
    cancellationMultiplier: 2,
    defaultMultiplier: 1,
  },
  {
    name: "Combined Stress",
    description: "Originations -50%, defaults ×2, cancellations ×1.5",
    originationMultiplier: 0.5,
    amortisationMultiplier: 1,
    cancellationMultiplier: 1.5,
    defaultMultiplier: 2,
  },
];

/**
 * Apply a stress scenario to the deterministic BBL trajectory.
 *
 * @param startBBL — Starting BBL
 * @param baseBBLEnd — Base case end-of-horizon BBL (from forecast P50)
 * @param dailyOrig — Average daily originations from forecast
 * @param dailyAmort — Average daily amortisation from forecast
 * @param dailyCanc — Average daily cancellations from forecast
 * @param dailyDef — Average daily defaults from forecast
 * @param horizonDays — Horizon in days
 * @param scenario — Stress scenario to apply
 * @param threshold — Covenant threshold for breach calculation
 */
export function runStressScenario(
  startBBL: number,
  baseBBLEnd: number,
  dailyOrig: number,
  dailyAmort: number,
  dailyCanc: number,
  dailyDef: number,
  horizonDays: number,
  scenario: StressScenario,
  threshold?: number
): StressResult {
  // Apply multipliers to daily movements
  const stressedOrig = dailyOrig * scenario.originationMultiplier;
  const stressedAmort = dailyAmort * scenario.amortisationMultiplier;
  const stressedCanc = dailyCanc * scenario.cancellationMultiplier;
  const stressedDef = dailyDef * scenario.defaultMultiplier;

  const dailyNet = stressedOrig - stressedAmort - stressedCanc - stressedDef;
  const stressedBBL = Math.max(0, startBBL + dailyNet * horizonDays);

  const deltaFromBase = stressedBBL - baseBBLEnd;
  const deltaPct = baseBBLEnd > 0 ? (deltaFromBase / baseBBLEnd) * 100 : 0;

  // Breach probability: simple heuristic based on distance to threshold
  let breachProbability = 0;
  if (threshold != null && threshold > 0) {
    if (stressedBBL < threshold) {
      breachProbability = 1.0;
    } else {
      // Probability based on how close stressed BBL is to threshold
      const buffer = (stressedBBL - threshold) / threshold;
      breachProbability = Math.max(0, 1 - buffer * 5); // 20% buffer → 0% probability
    }
  }

  return {
    scenario,
    stressedBBL,
    deltaFromBase,
    deltaPct,
    breachProbability,
  };
}

// ─── Covenant Breach Probability ─────────────────────────────────────────────

export interface BreachProbabilityResult {
  horizonDays: number;
  probability: number;
  threshold: number;
}

/**
 * Compute covenant breach probability from forecast percentiles.
 * P(BBL < threshold) at each horizon point.
 *
 * Uses the forecast percentile distribution to interpolate the probability
 * of BBL falling below the threshold.
 */
export function computeBreachProbabilities(
  p10: number,
  p25: number,
  p50: number,
  p75: number,
  p90: number,
  threshold: number
): number {
  // Degenerate case: zero-variance forecast (all percentiles identical)
  if (p10 === p90) return threshold >= p50 ? 0.95 : 0.05;
  // If threshold is above P90, almost certain breach
  if (threshold >= p90) return 0.95;
  // If threshold is below P10, very unlikely breach
  if (threshold <= p10) {
    // Extrapolate below P10
    const spread = p25 - p10;
    if (spread > 0) {
      const distance = (p10 - threshold) / spread;
      return Math.max(0, 0.10 - distance * 0.10);
    }
    return 0.05;
  }

  // Linear interpolation between percentile bands
  if (threshold <= p25) {
    const frac = (threshold - p10) / Math.max(1, p25 - p10);
    return 0.10 + frac * 0.15; // 10% → 25%
  }
  if (threshold <= p50) {
    const frac = (threshold - p25) / Math.max(1, p50 - p25);
    return 0.25 + frac * 0.25; // 25% → 50%
  }
  if (threshold <= p75) {
    const frac = (threshold - p50) / Math.max(1, p75 - p50);
    return 0.50 + frac * 0.25; // 50% → 75%
  }
  // threshold between P75 and P90
  const frac = (threshold - p75) / Math.max(1, p90 - p75);
  return 0.75 + frac * 0.15; // 75% → 90%
}
