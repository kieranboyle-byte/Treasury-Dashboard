import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsPPRExport } from "@/lib/data-provider";
import { convertToCSV } from "@/lib/csv";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const VALID_CHARTS = new Set([
  "tu_score", "raylo_score", "arrears", "eligibility", "business",
  "inelig_reason", "seasoning", "asset_category", "manufacturer", "term",
]);

export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get("date") ?? "";
  const population = request.nextUrl.searchParams.get("population") ?? "all";
  const book = request.nextUrl.searchParams.get("book") ?? "all";
  const chart = request.nextUrl.searchParams.get("chart") ?? undefined;
  const band = request.nextUrl.searchParams.get("band") ?? undefined;

  if (!date || !DATE_RE.test(date)) {
    return NextResponse.json({ error: "Invalid or missing date (YYYY-MM-DD)" }, { status: 400 });
  }
  if (isNaN(new Date(date + "T00:00:00").getTime())) {
    return NextResponse.json({ error: "Invalid calendar date" }, { status: 400 });
  }
  if (!["all", "eligible", "ineligible"].includes(population)) {
    return NextResponse.json({ error: "Invalid population" }, { status: 400 });
  }
  if (!["all", "assetco", "retained"].includes(book)) {
    return NextResponse.json({ error: "Invalid book" }, { status: 400 });
  }
  if (chart && !VALID_CHARTS.has(chart)) {
    return NextResponse.json({ error: "Invalid chart type" }, { status: 400 });
  }

  const safeBand = band ? band.slice(0, 64) : undefined;
  const cacheKey = `analytics-ppr:${date}:${population}:${book}${chart ? `:${chart}` : ""}${safeBand ? `:${safeBand}` : ""}`;

  try {
    const cached = getCached<Record<string, unknown>[]>(cacheKey);
    const rows = cached ?? await withRetry(() => getAnalyticsPPRExport(date, population, chart, safeBand, book));
    if (!cached) setCache(cacheKey, rows, 30 * 60 * 1000);

    const csv = convertToCSV(rows);
    const nameParts = ["analytics-ppr", date, population, book];
    if (chart && safeBand) nameParts.push(chart, safeBand.replace(/[^a-zA-Z0-9_-]/g, "_"));
    return new NextResponse(csv, {
      headers: {
        ...CACHE_HEADERS,
        "Content-Type": "text/csv",
        "Content-Disposition": `attachment; filename="${nameParts.join("-")}.csv"`,
      },
    });
  } catch (error) {
    console.error(formatApiError("Failed to fetch analytics PPR export", { date, population, chart, band }, error));
    return NextResponse.json({ error: "Failed to fetch analytics PPR data" }, { status: 500 });
  }
}
