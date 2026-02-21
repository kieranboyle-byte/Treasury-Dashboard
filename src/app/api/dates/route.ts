import { NextResponse } from "next/server";
import { getAvailableDates } from "@/lib/data-provider";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";

export async function GET() {
  const cacheKey = "dates";

  try {
    const cached = getCached<string[]>(cacheKey);
    if (cached) {
      return NextResponse.json({ dates: cached }, { headers: CACHE_HEADERS });
    }

    const dates = await withRetry(() => getAvailableDates());
    setCache(cacheKey, dates);
    return NextResponse.json({ dates }, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error(formatApiError("Failed to fetch dates", {}, error));
    return NextResponse.json(
      { error: "Failed to fetch dates" },
      { status: 500 }
    );
  }
}
