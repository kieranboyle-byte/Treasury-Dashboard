import { NextRequest, NextResponse } from "next/server";
import { getDataQualityData } from "@/lib/data-provider";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { DataQualityRow } from "@/types";

export async function GET(request: NextRequest) {
  const parsed = parseInt(
    request.nextUrl.searchParams.get("days") ?? "60",
    10
  );
  const days = Number.isNaN(parsed) ? 60 : parsed;
  const clampedDays = Math.min(Math.max(days, 1), 90);
  const cacheKey = `dq:${clampedDays}`;

  try {
    const cached = getCached<DataQualityRow[]>(cacheKey);
    if (cached) {
      return NextResponse.json(cached, { headers: CACHE_HEADERS });
    }

    const data = await withRetry(() => getDataQualityData(clampedDays));
    setCache(cacheKey, data);
    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error(formatApiError("Failed to fetch data quality", { days: clampedDays }, error));
    return NextResponse.json(
      { error: "Failed to fetch data quality data" },
      { status: 500 }
    );
  }
}
