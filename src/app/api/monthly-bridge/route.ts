import { NextResponse } from "next/server";
import { queryMonthlyBridge } from "@/lib/bigquery";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { MonthlyBridgeResponse } from "@/types";

const CACHE_KEY = "monthly-bridge";
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours — monthly data changes infrequently

export async function GET() {
  const cached = getCached<MonthlyBridgeResponse>(CACHE_KEY);
  if (cached) {
    return NextResponse.json(cached, { headers: CACHE_HEADERS });
  }

  try {
    const result = await withRetry(() => queryMonthlyBridge());
    const response: MonthlyBridgeResponse = {
      rows: result.rows,
      totals: result.totals,
    };
    setCache(CACHE_KEY, response, CACHE_TTL);
    return NextResponse.json(response, { headers: CACHE_HEADERS });
  } catch (err) {
    console.error(formatApiError("Failed to fetch monthly bridge data", {}, err));
    return NextResponse.json({ error: "Failed to fetch monthly bridge data" }, { status: 500 });
  }
}
