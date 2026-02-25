/**
 * Self-Correcting Forecast System
 *
 * After each forecast run, saves a snapshot of per-day, per-driver predictions.
 * On the next reforecast, compares previous predictions against realised actuals
 * to compute EWMA bias corrections that are applied to future predictions.
 *
 * Two correction layers:
 *   1. Per-driver, per-DOW additive corrections (for ridge regression predictions)
 *   2. Per-component, per-DOW multiplicative ratio corrections (for decomposition display)
 *
 * Flow:
 *   1. saveForecastSnapshot() — persist current forecast predictions
 *   2. runSelfCorrection(actuals) — on next reforecast:
 *      a. Load previous snapshot
 *      b. Compare forecast vs actual on overlapping days
 *      c. Update per-driver, per-DOW EWMA corrections
 *      d. Compute per-component, per-DOW ratio corrections
 *      e. Persist updated corrections
 *   3. getCorrectionForDriverDow() — lookup during predictDriver()
 *   4. getComponentRatio() — lookup during decomposition
 */

import {
  DriverName,
  DailyDecompositionRow,
  DailyDriverPrediction,
  ForecastSnapshot,
  DriverDowError,
  BiasCorrection,
  DecompositionComponent,
  ComponentRatioCorrection,
  ForecastAccuracyRow,
} from "./forecast-types";

import * as fs from "fs";
import * as path from "path";

// ─── File Paths ──────────────────────────────────────────────────────────────

const DATA_DIR = path.join(process.cwd(), "data");
const SNAPSHOT_PATH = path.join(DATA_DIR, "forecast-snapshot.json");

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

// ─── Snapshot Persistence ────────────────────────────────────────────────────

export function saveForecastSnapshot(snapshot: ForecastSnapshot): void {
  ensureDataDir();
  fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2), "utf-8");
}

export function loadForecastSnapshot(): ForecastSnapshot | null {
  try {
    if (!fs.existsSync(SNAPSHOT_PATH)) return null;
    const raw = fs.readFileSync(SNAPSHOT_PATH, "utf-8");
    return JSON.parse(raw) as ForecastSnapshot;
  } catch {
    return null;
  }
}

// NOTE: Correction state is computed fresh from snapshot + actuals on each run.
// No persistent corrections file is needed — this avoids the risk of corrupted
// corrections data causing bad forecast values.  The snapshot file captures
// what was predicted; corrections are derived deterministically from that.

// ─── Error Computation ───────────────────────────────────────────────────────

/**
 * Compare a previous forecast snapshot against realised actuals.
 * Returns per-driver, per-DOW errors for overlapping days.
 */
export function computeForecastErrors(
  snapshot: ForecastSnapshot,
  actuals: DailyDecompositionRow[]
): DriverDowError[] {
  const errors: DriverDowError[] = [];
  const actualsByDate = new Map<string, DailyDecompositionRow>();
  for (const a of actuals) actualsByDate.set(a.snapshot_date, a);

  for (const [dateStr, prediction] of Object.entries(snapshot.predictions)) {
    const actual = actualsByDate.get(dateStr);
    if (!actual) continue;

    // Compute activity-day DOW (T-1 convention)
    const [y, m, d] = dateStr.split("-").map(Number);
    const activityDate = new Date(Date.UTC(y, m - 1, d - 1));
    const dow = activityDate.getUTCDay();

    // Compare each driver
    const driverNames: DriverName[] = [];
    for (const key of Object.keys(prediction)) {
      if (key.startsWith("originations_") && !key.startsWith("origination_count") &&
          !key.startsWith("origination_aov") && key !== "originations" &&
          key !== "originations_standard" && key !== "originations_secondary") {
        driverNames.push(key as DriverName);
      }
      if (key.startsWith("amortisation_") && key !== "amortisation") {
        driverNames.push(key as DriverName);
      }
      if (key.startsWith("cancellations_") && key !== "cancellations") {
        driverNames.push(key as DriverName);
      }
      if (key.startsWith("defaults_") && key !== "defaults") {
        driverNames.push(key as DriverName);
      }
    }

    // Deduplicate
    const uniqueDrivers = [...new Set(driverNames)];

    for (const driver of uniqueDrivers) {
      const forecastedValue = (prediction as unknown as Record<string, number>)[driver] ?? 0;
      const actualValue = (actual as unknown as Record<string, number>)[driver] ?? 0;
      const error = actualValue - forecastedValue;
      const errorPct = Math.abs(forecastedValue) > 1e-3
        ? error / Math.abs(forecastedValue)
        : 0;

      errors.push({
        driver,
        dow,
        forecastedValue,
        actualValue,
        error,
        errorPct,
      });
    }
  }

  return errors;
}

// ─── EWMA Bias Update ───────────────────────────────────────────────────────

const EWMA_ALPHA = 0.15;
/** Driver-level corrections (ridge regression → BBL trajectory): require 3+ observations
 *  to avoid one-off Saturday data distorting the forecast path. */
const MIN_OBSERVATIONS_DRIVER = 3;
/** Component-level ratio corrections (decomposition display): apply immediately
 *  on first observation so the user sees corrected GBP breakdowns. */
const MIN_OBSERVATIONS_COMPONENT = 1;

/**
 * Update EWMA bias corrections given new errors.
 * correction[t] = (1-α)·correction[t-1] + α·avgError
 */
export function updateBiasCorrections(
  existing: BiasCorrection[],
  newErrors: DriverDowError[],
  alpha: number = EWMA_ALPHA
): BiasCorrection[] {
  // Group new errors by driver+dow
  const errorGroups = new Map<string, number[]>();
  for (const e of newErrors) {
    const key = `${e.driver}|${e.dow}`;
    const arr = errorGroups.get(key) ?? [];
    arr.push(e.error);
    errorGroups.set(key, arr);
  }

  // Build lookup of existing corrections
  const corrMap = new Map<string, BiasCorrection>();
  for (const c of existing) {
    corrMap.set(`${c.driver}|${c.dow}`, c);
  }

  const now = new Date().toISOString();

  // Update existing and add new corrections
  for (const [key, errors] of errorGroups) {
    const avgError = errors.reduce((a, b) => a + b, 0) / errors.length;
    const [driver, dowStr] = key.split("|");
    const dow = Number(dowStr);

    const prev = corrMap.get(key);
    if (prev) {
      prev.ewmaError = (1 - alpha) * prev.ewmaError + alpha * avgError;
      prev.observationCount += errors.length;
      prev.lastUpdated = now;
    } else {
      corrMap.set(key, {
        driver: driver as DriverName,
        dow,
        ewmaError: avgError,
        observationCount: errors.length,
        lastUpdated: now,
      });
    }
  }

  return Array.from(corrMap.values());
}

// ─── Correction Lookup ───────────────────────────────────────────────────────

/**
 * Get the bias correction for a specific driver and DOW.
 * Returns 0 if fewer than MIN_OBSERVATIONS_DRIVER (3) have been collected.
 * This threshold prevents one-off Saturday data from distorting the BBL trajectory.
 */
export function getCorrectionForDriverDow(
  corrections: BiasCorrection[],
  driver: DriverName,
  dow: number
): number {
  const match = corrections.find((c) => c.driver === driver && c.dow === dow);
  if (!match || match.observationCount < MIN_OBSERVATIONS_DRIVER) return 0;
  return match.ewmaError;
}

// ─── Component Ratio Corrections (for decomposition display) ────────────────

const COMPONENTS: DecompositionComponent[] = ["originations", "amortisation", "cancellations", "defaults"];

/**
 * Compute per-component, per-DOW actual/predicted ratios from snapshot vs actuals.
 * These multiplicative ratios correct the decomposition display values.
 *
 * For each (component, DOW): ratio = sum(actual per-term GBP) / sum(predicted per-term GBP)
 * First observation uses full ratio (α=1.0); subsequent EWMA smooth.
 */
export function computeComponentRatios(
  snapshot: ForecastSnapshot,
  actuals: DailyDecompositionRow[]
): { component: DecompositionComponent; dow: number; ratio: number }[] {
  const actualsByDate = new Map<string, DailyDecompositionRow>();
  for (const a of actuals) actualsByDate.set(a.snapshot_date, a);

  // Accumulate per-component, per-DOW totals
  const accumPred = new Map<string, number>();
  const accumActual = new Map<string, number>();

  for (const [dateStr, prediction] of Object.entries(snapshot.predictions)) {
    const actual = actualsByDate.get(dateStr);
    if (!actual) continue;

    const [y, m, d] = dateStr.split("-").map(Number);
    const activityDate = new Date(Date.UTC(y, m - 1, d - 1));
    const dow = activityDate.getUTCDay();

    for (const comp of COMPONENTS) {
      const key = `${comp}|${dow}`;
      // Sum all per-term values for this component
      const predAgg = (prediction as unknown as Record<string, number>)[comp] ?? 0;
      const actAgg = (actual as unknown as Record<string, number>)[comp] ?? 0;

      accumPred.set(key, (accumPred.get(key) ?? 0) + Math.abs(predAgg));
      accumActual.set(key, (accumActual.get(key) ?? 0) + Math.abs(actAgg));
    }
  }

  const ratios: { component: DecompositionComponent; dow: number; ratio: number }[] = [];
  for (const [key, predTotal] of accumPred) {
    const [comp, dowStr] = key.split("|");
    const actualTotal = accumActual.get(key) ?? 0;
    // Avoid division by zero; if predicted total is near-zero, ratio stays 1.0
    const ratio = predTotal > 100 ? actualTotal / predTotal : 1.0;
    ratios.push({
      component: comp as DecompositionComponent,
      dow: Number(dowStr),
      ratio: Math.max(0, Math.min(ratio, 5.0)), // clamp to [0, 5.0]
    });
  }

  return ratios;
}

/**
 * Update EWMA component ratio corrections.
 * First observation: uses the full raw ratio (α=1.0 effectively, since ewmaRatio = newRatio).
 * Subsequent: blends with EWMA α=0.15.
 */
export function updateComponentRatios(
  existing: ComponentRatioCorrection[],
  newRatios: { component: DecompositionComponent; dow: number; ratio: number }[],
  alpha: number = EWMA_ALPHA
): ComponentRatioCorrection[] {
  const ratioMap = new Map<string, ComponentRatioCorrection>();
  for (const c of existing) {
    ratioMap.set(`${c.component}|${c.dow}`, c);
  }

  const now = new Date().toISOString();

  for (const nr of newRatios) {
    const key = `${nr.component}|${nr.dow}`;
    const prev = ratioMap.get(key);
    if (prev) {
      // EWMA update on subsequent observations
      prev.ewmaRatio = (1 - alpha) * prev.ewmaRatio + alpha * nr.ratio;
      prev.observationCount += 1;
      prev.lastUpdated = now;
    } else {
      // First observation: full match (ratio = actual/predicted)
      ratioMap.set(key, {
        component: nr.component,
        dow: nr.dow,
        ewmaRatio: nr.ratio,
        observationCount: 1,
        lastUpdated: now,
      });
    }
  }

  return Array.from(ratioMap.values());
}

/**
 * Get the component ratio correction for a specific component and DOW.
 * Returns 1.0 (no correction) if no data is available.
 * Uses MIN_OBSERVATIONS_COMPONENT=1 so corrections apply immediately.
 */
export function getComponentRatio(
  ratios: ComponentRatioCorrection[],
  component: DecompositionComponent,
  dow: number
): number {
  const match = ratios.find((r) => r.component === component && r.dow === dow);
  if (!match || match.observationCount < MIN_OBSERVATIONS_COMPONENT) return 1.0;
  return match.ewmaRatio;
}

// ─── Forecast Accuracy (predicted vs actual for UI) ─────────────────────────

/**
 * Build forecast accuracy rows: compare snapshot predictions against actuals.
 * Returns rows for every overlapping date, showing predicted vs actual for
 * each decomposition component and BBL.
 */
export function buildForecastAccuracy(
  snapshot: ForecastSnapshot,
  actuals: DailyDecompositionRow[],
  actualBbls: Map<string, number>
): ForecastAccuracyRow[] {
  const actualsByDate = new Map<string, DailyDecompositionRow>();
  for (const a of actuals) actualsByDate.set(a.snapshot_date, a);

  const rows: ForecastAccuracyRow[] = [];

  for (const [dateStr, prediction] of Object.entries(snapshot.predictions)) {
    const actual = actualsByDate.get(dateStr);
    if (!actual) continue;

    // Activity date for display
    const [y, m, d] = dateStr.split("-").map(Number);
    const actDate = new Date(Date.UTC(y, m - 1, d - 1));
    const actDateStr = actDate.toISOString().slice(0, 10);

    const actualBbl = actualBbls.get(dateStr) ?? actualBbls.get(actDateStr) ?? 0;

    rows.push({
      date: actDateStr,
      predicted: {
        originations: prediction.originations ?? 0,
        amortisation: prediction.amortisation ?? 0,
        cancellations: prediction.cancellations ?? 0,
        defaults: prediction.defaults ?? 0,
        bbl: prediction.bbl ?? 0,
      },
      actual: {
        originations: actual.originations ?? 0,
        amortisation: Math.abs(actual.amortisation ?? 0),
        cancellations: Math.abs(actual.cancellations ?? 0),
        defaults: actual.defaults ?? 0,
        bbl: actualBbl,
      },
    });
  }

  // Sort chronologically
  rows.sort((a, b) => a.date.localeCompare(b.date));

  return rows;
}

// ─── Orchestrator ────────────────────────────────────────────────────────────

/**
 * Run the self-correction cycle:
 *   1. Load previous forecast snapshot
 *   2. Compare against new actuals
 *   3. Compute corrections fresh (driver-level + component-level)
 *
 * Corrections are computed deterministically from (snapshot, actuals) on every
 * run — no persistent corrections file is needed.  This eliminates the risk
 * of corrupted correction data causing bad forecast values.
 *
 * Returns the computed corrections (for immediate use in the current forecast).
 */
export function runSelfCorrection(
  actuals: DailyDecompositionRow[],
  quilamActuals?: { date: string; bbl: number }[]
): {
  corrections: BiasCorrection[];
  componentRatios: ComponentRatioCorrection[];
  forecastAccuracy: ForecastAccuracyRow[];
  correctionsApplied: number;
  totalObservations: number;
} {
  const snapshot = loadForecastSnapshot();
  if (!snapshot) {
    return {
      corrections: [],
      componentRatios: [],
      forecastAccuracy: [],
      correctionsApplied: 0,
      totalObservations: 0,
    };
  }

  // Build forecast accuracy data (always, even if no errors)
  // Prefer Quilam BBL actuals (borrowing base limit) over Honeybear bbl_total
  // (outstanding_principal_net) — the latter is ~£12M higher.
  const actualBbls = new Map<string, number>();
  if (quilamActuals && quilamActuals.length > 0) {
    for (const q of quilamActuals) {
      actualBbls.set(q.date, q.bbl);
    }
  } else {
    for (const a of actuals) {
      if (a.bbl_total != null) actualBbls.set(a.snapshot_date, a.bbl_total);
    }
  }
  const forecastAccuracy = buildForecastAccuracy(snapshot, actuals, actualBbls);

  const errors = computeForecastErrors(snapshot, actuals);

  if (errors.length === 0) {
    return {
      corrections: [],
      componentRatios: [],
      forecastAccuracy,
      correctionsApplied: 0,
      totalObservations: 0,
    };
  }

  // Compute corrections fresh from current snapshot vs actuals (no file state)
  const corrections = updateBiasCorrections([], errors);

  // Compute component-level ratio corrections fresh
  const newRatios = computeComponentRatios(snapshot, actuals);
  const componentRatios = updateComponentRatios([], newRatios);

  const applied = corrections.filter((c) => c.observationCount >= MIN_OBSERVATIONS_DRIVER).length;
  const totalObs = corrections.reduce((s, c) => s + c.observationCount, 0);

  return {
    corrections,
    componentRatios,
    forecastAccuracy,
    correctionsApplied: applied,
    totalObservations: totalObs,
  };
}

/**
 * Build a ForecastSnapshot from daily driver predictions.
 */
export function buildForecastSnapshot(
  forecastVersion: string,
  dailyPredictions: DailyDriverPrediction[]
): ForecastSnapshot {
  const predictions: Record<string, DailyDriverPrediction> = {};
  for (const dp of dailyPredictions) {
    predictions[dp.date] = dp;
  }

  return {
    forecastVersion,
    generatedAt: new Date().toISOString(),
    startDate: dailyPredictions.length > 0 ? dailyPredictions[0].date : "",
    predictions,
  };
}
