import { NextRequest, NextResponse } from "next/server";
import { queryPPRAnalytics } from "@/lib/bigquery";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { PPRAnalyticsResponse } from "@/types";

const TTL_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  const date1 = request.nextUrl.searchParams.get("date1");
  const date2 = request.nextUrl.searchParams.get("date2") ?? null;

  if (!date1 || !DATE_RE.test(date1)) {
    return NextResponse.json({ error: "Missing or invalid date1 (YYYY-MM-DD)" }, { status: 400 });
  }
  if (date2 && !DATE_RE.test(date2)) {
    return NextResponse.json({ error: "Invalid date2 (YYYY-MM-DD)" }, { status: 400 });
  }

  const populationRaw = request.nextUrl.searchParams.get("population") ?? "all";
  if (!["all", "eligible", "ineligible"].includes(populationRaw)) {
    return NextResponse.json({ error: "Invalid population (all|eligible|ineligible)" }, { status: 400 });
  }
  const population = populationRaw as "all" | "eligible" | "ineligible";

  const bookRaw = request.nextUrl.searchParams.get("book") ?? "all";
  if (!["all", "assetco", "retained"].includes(bookRaw)) {
    return NextResponse.json({ error: "Invalid book (all|assetco|retained)" }, { status: 400 });
  }
  const book = bookRaw as "all" | "assetco" | "retained";

  const cacheKey = `analytics:${date1}${date2 ? `:${date2}` : ""}:${population}:${book}`;

  try {
    const cached = getCached<PPRAnalyticsResponse>(cacheKey);
    if (cached) return NextResponse.json(cached, { headers: CACHE_HEADERS });

    const [snap1, snap2] = await Promise.all([
      withRetry(() => queryPPRAnalytics(date1, population, book)),
      date2 ? withRetry(() => queryPPRAnalytics(date2, population, book)) : Promise.resolve(undefined),
    ]);

    const response: PPRAnalyticsResponse = { date1: snap1, ...(snap2 ? { date2: snap2 } : {}) };
    setCache(cacheKey, response, TTL_MS);
    return NextResponse.json(response, { headers: CACHE_HEADERS });
  } catch (err) {
    console.error(formatApiError("Failed to fetch PPR analytics", { date1, date2 }, err));
    return NextResponse.json({ error: "Failed to fetch PPR analytics" }, { status: 500 });
  }
}
