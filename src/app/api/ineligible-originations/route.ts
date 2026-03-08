import { NextRequest, NextResponse } from "next/server";
import { queryIneligibleOriginationsDaily, queryOriginationsDrilldown } from "@/lib/bigquery";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { convertToCSV } from "@/lib/csv";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

export async function GET(request: NextRequest) {
  const agreementDate = request.nextUrl.searchParams.get("agreementDate") ?? "";
  const format        = request.nextUrl.searchParams.get("format") ?? "json";

  // Drilldown / CSV mode
  if (agreementDate) {
    if (!DATE_RE.test(agreementDate)) {
      return NextResponse.json({ error: "Invalid agreementDate" }, { status: 400 });
    }
    // snapshot date is agreement_started_date + 1 day
    const snapDate = addDays(agreementDate, 1);
    const narrow = format !== "csv";
    const cacheKey = `inelig-orig-drill:${agreementDate}:${narrow ? "narrow" : "full"}`;
    try {
      const cached = getCached<Record<string, unknown>[]>(cacheKey);
      const rows = cached ?? await withRetry(() =>
        queryOriginationsDrilldown(snapDate, agreementDate, "ineligible", "all", undefined, undefined, undefined, undefined, narrow)
      );
      if (!cached) setCache(cacheKey, rows, 30 * 60 * 1000);
      if (format === "csv") {
        const csv = convertToCSV(rows as Record<string, unknown>[]);
        const fname = `ineligible-originations-${agreementDate}.csv`;
        return new NextResponse(csv, {
          headers: {
            ...CACHE_HEADERS,
            "Content-Type": "text/csv",
            "Content-Disposition": `attachment; filename="${fname}"`,
          },
        });
      }
      return NextResponse.json({ rows, totalCount: rows.length }, { headers: CACHE_HEADERS });
    } catch (err) {
      console.error(formatApiError("Failed to fetch ineligible originations drilldown", { agreementDate }, err));
      return NextResponse.json({ error: "Failed to fetch ineligible originations drilldown" }, { status: 500 });
    }
  }

  // Line chart mode: ?days=N
  const parsed = parseInt(request.nextUrl.searchParams.get("days") ?? "60", 10);
  const days = Math.min(Math.max(Number.isNaN(parsed) ? 60 : parsed, 1), 90);

  const cacheKey = `inelig-orig:${days}`;
  try {
    const cached = getCached<{ date: string; count: number }[]>(cacheKey);
    const rows = cached ?? await withRetry(() => queryIneligibleOriginationsDaily(days));
    if (!cached) setCache(cacheKey, rows, 30 * 60 * 1000);
    return NextResponse.json({ rows }, { headers: CACHE_HEADERS });
  } catch (err) {
    console.error(formatApiError("Failed to fetch ineligible originations", { days }, err));
    return NextResponse.json({ error: "Failed to fetch ineligible originations" }, { status: 500 });
  }
}
