import { NextRequest, NextResponse } from "next/server";
import { getBridgeData, getLatestSnapshotDate } from "@/lib/data-provider";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { BridgeRow } from "@/types";

export async function GET(request: NextRequest) {
  const date1 = request.nextUrl.searchParams.get("date1");
  const date2 = request.nextUrl.searchParams.get("date2");

  if (!date1 || !date2) {
    return NextResponse.json(
      { error: "Missing date1 or date2 parameter" },
      { status: 400 }
    );
  }

  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(date1) || !dateRegex.test(date2)) {
    return NextResponse.json({ error: "Invalid date format" }, { status: 400 });
  }

  // Semantic date validation — reject impossible calendar dates like 2025-02-30
  if (isNaN(new Date(date1 + "T00:00:00").getTime()) || isNaN(new Date(date2 + "T00:00:00").getTime())) {
    return NextResponse.json({ error: "Invalid calendar date" }, { status: 400 });
  }

  if (date1 >= date2) {
    return NextResponse.json(
      { error: "date1 must be before date2" },
      { status: 400 }
    );
  }

  // Max date span: 90 days to prevent expensive BigQuery scans
  const spanMs = new Date(date2 + "T00:00:00").getTime() - new Date(date1 + "T00:00:00").getTime();
  if (spanMs > 90 * 24 * 60 * 60 * 1000) {
    return NextResponse.json(
      { error: "Date range cannot exceed 90 days" },
      { status: 400 }
    );
  }

  const latestDate = await getLatestSnapshotDate();
  const cacheKey = `bridge:${date1}:${date2}:${latestDate}`;

  try {
    const cached = getCached<BridgeRow[]>(cacheKey);
    if (cached) {
      return NextResponse.json(cached, { headers: CACHE_HEADERS });
    }

    const data = await withRetry(() => getBridgeData(date1, date2));
    setCache(cacheKey, data);
    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error(formatApiError("Failed to fetch bridge data", { date1, date2 }, error));
    return NextResponse.json(
      { error: "Failed to fetch bridge data" },
      { status: 500 }
    );
  }
}
