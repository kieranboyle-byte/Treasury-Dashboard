import { NextResponse } from "next/server";
import { getBacktestData } from "@/lib/data-provider";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { BacktestResult } from "@/types";

const TTL_MS = 60 * 60 * 1000; // 1 hour

export async function GET() {
  const cacheKey = "fc-backtest";

  try {
    const cached = getCached<BacktestResult>(cacheKey);
    if (cached) {
      return NextResponse.json(cached, { headers: CACHE_HEADERS });
    }

    const data = await getBacktestData();
    setCache(cacheKey, data, TTL_MS);
    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error("Failed to fetch backtest data:", error);
    return NextResponse.json(
      { error: "Failed to fetch backtest data" },
      { status: 500 }
    );
  }
}
