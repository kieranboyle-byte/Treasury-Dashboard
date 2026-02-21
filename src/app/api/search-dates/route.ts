import { NextResponse } from "next/server";
import { getSearchDates } from "@/lib/data-provider";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";

export async function GET() {
  const cacheKey = "search-dates";

  try {
    const cached = getCached<string[]>(cacheKey);
    if (cached) {
      return NextResponse.json({ dates: cached }, { headers: CACHE_HEADERS });
    }

    const dates = await withRetry(() => getSearchDates());
    setCache(cacheKey, dates);
    return NextResponse.json({ dates }, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error(formatApiError("Failed to fetch search dates", {}, error));
    return NextResponse.json(
      { error: "Failed to fetch search dates" },
      { status: 500 }
    );
  }
}
