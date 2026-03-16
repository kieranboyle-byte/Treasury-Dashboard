import { NextRequest, NextResponse } from "next/server";
import { Storage } from "@google-cloud/storage";
import { runForecastModel } from "@/lib/data-provider";
import { getCached, setCache, invalidateCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry } from "@/lib/retry";
import { ForecastRunResponse, ReforecastVarianceRow } from "@/types";

const GCS_BUCKET = process.env.GCS_FORECAST_BUCKET ?? "";
const GCS_OBJECT = "forecast/forecast-result.json";
const storage = GCS_BUCKET ? new Storage() : null;

async function readFromGCS(): Promise<ForecastRunResponse | null> {
  if (!storage) return null;
  try {
    const [contents] = await storage.bucket(GCS_BUCKET).file(GCS_OBJECT).download();
    return JSON.parse(contents.toString()) as ForecastRunResponse;
  } catch { return null; }
}

async function writeToGCS(data: ForecastRunResponse): Promise<void> {
  if (!storage) return;
  try {
    await storage.bucket(GCS_BUCKET).file(GCS_OBJECT).save(JSON.stringify(data), {
      contentType: "application/json",
    });
  } catch { /* non-fatal */ }
}

async function deleteFromGCS(): Promise<void> {
  if (!storage) return;
  try {
    await storage.bucket(GCS_BUCKET).file(GCS_OBJECT).delete({ ignoreNotFound: true });
  } catch { /* non-fatal */ }
}

// Quilam snapshot lands once daily (overnight), so cache for 24 hours.
// The reforecast button calls invalidateCache() before re-running, so
// users can still force a fresh run after a new snapshot lands.
const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function buildReforecastVariance(
  oldForecast: { date: string; p50: number }[],
  newForecast: { date: string; p50: number }[],
  actuals: { date: string; bbl: number }[]
): ReforecastVarianceRow[] {
  const newMap = new Map(newForecast.map((f) => [f.date, f.p50]));
  const actualMap = new Map(actuals.map((a) => [a.date, a.bbl]));
  const rows: ReforecastVarianceRow[] = [];

  for (const old of oldForecast) {
    const newP50 = newMap.get(old.date);
    if (newP50 == null) continue;
    const actual = actualMap.get(old.date) ?? null;
    const deltaGbp = newP50 - old.p50;
    const deltaPct = old.p50 !== 0 ? (deltaGbp / Math.abs(old.p50)) * 100 : 0;
    rows.push({
      date: old.date,
      actual,
      oldForecastP50: old.p50,
      newForecastP50: newP50,
      deltaGbp,
      deltaPct,
    });
  }

  return rows;
}

export async function GET(request: NextRequest) {
  const parsed = parseInt(
    request.nextUrl.searchParams.get("horizon") ?? "210",
    10
  );
  const horizon = Number.isNaN(parsed) ? 210 : parsed;
  const clampedHorizon = Math.min(Math.max(horizon, 1), 365);
  const reforecast = request.nextUrl.searchParams.get("reforecast") === "true";
  const cacheKey = `fc-run:${clampedHorizon}`;

  try {
    // On reforecast: save old forecast, invalidate cache, run fresh
    if (reforecast) {
      const previous = getCached<ForecastRunResponse>(cacheKey) ?? await readFromGCS();
      invalidateCache(cacheKey);
      await deleteFromGCS();

      const data = await withRetry(() => runForecastModel(clampedHorizon));

      // Attach the previous forecast P50 line so the UI can show old vs new
      if (previous) {
        data.previousForecast = previous.forecast.forecast;

        // Build reforecast variance table: old vs new + actuals where available
        data.reforecastVariance = buildReforecastVariance(
          previous.forecast.forecast,
          data.forecast.forecast,
          data.forecast.actual
        );
      }

      setCache(cacheKey, data, TTL_MS);
      await writeToGCS(data);
      return NextResponse.json(data, { headers: CACHE_HEADERS });
    }

    const cached = getCached<ForecastRunResponse>(cacheKey);
    if (cached) {
      return NextResponse.json(cached, { headers: CACHE_HEADERS });
    }

    // In-memory cache miss (server restarted) — try GCS before rerunning model
    const gcs = await readFromGCS();
    if (gcs) {
      setCache(cacheKey, gcs, TTL_MS);
      return NextResponse.json(gcs, { headers: CACHE_HEADERS });
    }

    const data = await withRetry(() => runForecastModel(clampedHorizon));
    setCache(cacheKey, data, TTL_MS);
    await writeToGCS(data);
    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error("Failed to run forecast model:", error);
    return NextResponse.json(
      { error: "Failed to run forecast model" },
      { status: 500 }
    );
  }
}
