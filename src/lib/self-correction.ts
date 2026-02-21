/**
 * Self-Correcting Forecast System
 *
 * After each forecast run, saves a snapshot of per-day, per-driver predictions.
 * On the next reforecast, compares previous predictions against realised actuals
 * to compute EWMA bias corrections that are applied to future predictions.
 *
 * Flow:
 *   1. saveForecastSnapshot() — persist current forecast predictions
 *   2. runSelfCorrection(actuals) — on next reforecast:
 *      a. Load previous snapshot
 *      b. Compare forecast vs actual on overlapping days
 *      c. Update per-driver, per-DOW EWMA corrections
 *      d. Persist updated corrections
 *   3. getCorrectionForDriverDow() — lookup during predictDriver()
 */

import {
  DriverName,
  DailyDecompositionRow,
  DailyDriverPrediction,
  ForecastSnapshot,
  DriverDowError,
  BiasCorrection,
  CorrectionState,
} from "./forecast-types";

import * as fs from "fs";
import * as path from "path";

// ─── File Paths ──────────────────────────────────────────────────────────────

const DATA_DIR = path.join(process.cwd(), "data");
const SNAPSHOT_PATH = path.join(DATA_DIR, "forecast-snapshot.json");
const CORRECTIONS_PATH = path.join(DATA_DIR, "forecast-corrections.json");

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

// ─── Correction State Persistence ────────────────────────────────────────────

const INITIAL_STATE: CorrectionState = {
  version: 1,
  lastForecastVersion: "",
  corrections: [],
  history: [],
};

export function saveCorrectionState(state: CorrectionState): void {
  ensureDataDir();
  fs.writeFileSync(CORRECTIONS_PATH, JSON.stringify(state, null, 2), "utf-8");
}

export function loadCorrectionState(): CorrectionState {
  try {
    if (!fs.existsSync(CORRECTIONS_PATH)) return { ...INITIAL_STATE };
    const raw = fs.readFileSync(CORRECTIONS_PATH, "utf-8");
    return JSON.parse(raw) as CorrectionState;
  } catch {
    return { ...INITIAL_STATE };
  }
}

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
const MIN_OBSERVATIONS = 3;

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
 * Returns 0 if fewer than MIN_OBSERVATIONS have been collected (cold-start guard).
 */
export function getCorrectionForDriverDow(
  corrections: BiasCorrection[],
  driver: DriverName,
  dow: number
): number {
  const match = corrections.find((c) => c.driver === driver && c.dow === dow);
  if (!match || match.observationCount < MIN_OBSERVATIONS) return 0;
  return match.ewmaError;
}

// ─── Orchestrator ────────────────────────────────────────────────────────────

/**
 * Run the self-correction cycle:
 *   1. Load previous forecast snapshot
 *   2. Compare against new actuals
 *   3. Update EWMA corrections
 *   4. Persist updated state
 *
 * Returns the updated corrections (for immediate use in the current forecast).
 */
export function runSelfCorrection(
  actuals: DailyDecompositionRow[]
): { corrections: BiasCorrection[]; correctionsApplied: number; totalObservations: number } {
  const snapshot = loadForecastSnapshot();
  if (!snapshot) {
    return { corrections: [], correctionsApplied: 0, totalObservations: 0 };
  }

  const errors = computeForecastErrors(snapshot, actuals);
  if (errors.length === 0) {
    const state = loadCorrectionState();
    return {
      corrections: state.corrections,
      correctionsApplied: state.corrections.filter((c) => c.observationCount >= MIN_OBSERVATIONS).length,
      totalObservations: state.corrections.reduce((s, c) => s + c.observationCount, 0),
    };
  }

  const state = loadCorrectionState();
  const updatedCorrections = updateBiasCorrections(state.corrections, errors);

  // Add to history (keep last 30 days)
  const today = new Date().toISOString().slice(0, 10);
  state.history.push({ date: today, errors });
  if (state.history.length > 30) {
    state.history = state.history.slice(-30);
  }

  state.corrections = updatedCorrections;
  state.lastForecastVersion = snapshot.forecastVersion;
  state.version++;

  saveCorrectionState(state);

  const applied = updatedCorrections.filter((c) => c.observationCount >= MIN_OBSERVATIONS).length;
  const totalObs = updatedCorrections.reduce((s, c) => s + c.observationCount, 0);

  return {
    corrections: updatedCorrections,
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
