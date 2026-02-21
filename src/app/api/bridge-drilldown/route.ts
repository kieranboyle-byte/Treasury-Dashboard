import { NextRequest, NextResponse } from "next/server";
import { getBridgeDrilldownData } from "@/lib/data-provider";
import { convertToCSV } from "@/lib/csv";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { BridgeDrilldownResponse } from "@/types";

const VALID_SORTS = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);

export async function GET(request: NextRequest) {
  const date1 = request.nextUrl.searchParams.get("date1");
  const date2 = request.nextUrl.searchParams.get("date2");
  const sortStr = request.nextUrl.searchParams.get("sort");
  const format = request.nextUrl.searchParams.get("format");

  if (!date1 || !date2 || !sortStr) {
    return NextResponse.json(
      { error: "Missing date1, date2, or sort parameter" },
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

  // Max 90-day span to limit query cost (matches /api/bridge validation)
  const d1 = new Date(date1 + "T00:00:00");
  const d2 = new Date(date2 + "T00:00:00");
  const spanDays = (d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24);
  if (spanDays > 90) {
    return NextResponse.json(
      { error: "Date range must be ≤ 90 days" },
      { status: 400 }
    );
  }

  const sort = parseInt(sortStr, 10);
  if (!VALID_SORTS.has(sort)) {
    return NextResponse.json({ error: "Invalid sort value" }, { status: 400 });
  }

  const cacheKey = `bridge-drill:${date1}:${date2}:${sort}`;

  try {
    const cached = getCached<BridgeDrilldownResponse>(cacheKey);
    const data = cached ?? await withRetry(() => getBridgeDrilldownData(date1, date2, sort));
    if (!cached) setCache(cacheKey, data, 30 * 60 * 1000);

    if (format === "csv") {
      const csv = convertToCSV(data.rows as unknown as Record<string, unknown>[]);
      return new NextResponse(csv, {
        headers: {
          ...CACHE_HEADERS,
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="bridge-${sort}-${date1}-${date2}.csv"`,
        },
      });
    }

    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error(formatApiError("Failed to fetch bridge drilldown", { date1, date2, sort }, error));
    return NextResponse.json(
      { error: "Failed to fetch bridge drilldown data" },
      { status: 500 }
    );
  }
}
