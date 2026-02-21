import { NextRequest, NextResponse } from "next/server";
import { getForecastTrainingData } from "@/lib/data-provider";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { ForecastTrainingDataResponse } from "@/types";

const TTL_MS = 60 * 60 * 1000; // 1 hour

export async function GET(request: NextRequest) {
  const parsed = parseInt(
    request.nextUrl.searchParams.get("days") ?? "500",
    10
  );
  const days = Number.isNaN(parsed) ? 500 : parsed;
  const clampedDays = Math.min(Math.max(days, 1), 730);
  const cacheKey = `fc-train:${clampedDays}`;

  try {
    const cached = getCached<ForecastTrainingDataResponse>(cacheKey);
    if (cached) {
      return NextResponse.json(cached, { headers: CACHE_HEADERS });
    }

    const data = await getForecastTrainingData(clampedDays);
    setCache(cacheKey, data, TTL_MS);
    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error("Failed to fetch forecast training data:", error);
    return NextResponse.json(
      { error: "Failed to fetch forecast training data" },
      { status: 500 }
    );
  }
}
