import { NextRequest, NextResponse } from "next/server";
import { getDrilldownData } from "@/lib/data-provider";
import { convertToCSV } from "@/lib/csv";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { DrilldownResponse } from "@/types";
import { COVENANTS } from "@/lib/covenants";

const VALID_CODES = COVENANTS.map((c) => c.code);

export async function GET(request: NextRequest) {
  const covenant = request.nextUrl.searchParams.get("covenant");
  const date = request.nextUrl.searchParams.get("date");
  const format = request.nextUrl.searchParams.get("format");

  if (!covenant || !date) {
    return NextResponse.json(
      { error: "Missing covenant or date parameter" },
      { status: 400 }
    );
  }

  const code = covenant.trim().toUpperCase();
  if (code.length > 2 || !VALID_CODES.includes(code)) {
    return NextResponse.json({ error: "Invalid covenant code" }, { status: 400 });
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid date format" }, { status: 400 });
  }

  // Semantic date validation — reject impossible calendar dates like 2025-02-30
  if (isNaN(new Date(date + "T00:00:00").getTime())) {
    return NextResponse.json({ error: "Invalid calendar date" }, { status: 400 });
  }

  const cacheKey = `drill:${code}:${date}`;

  try {
    const cached = getCached<DrilldownResponse>(cacheKey);
    const data = cached ?? await withRetry(() => getDrilldownData(code, date));
    if (!cached) setCache(cacheKey, data, 30 * 60 * 1000); // 30 min TTL

    if (format === "csv") {
      const csv = convertToCSV(data.rows as unknown as Record<string, unknown>[]);
      return new NextResponse(csv, {
        headers: {
          ...CACHE_HEADERS,
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="drilldown-${code}-${date}.csv"`,
        },
      });
    }

    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error(formatApiError("Failed to fetch drilldown data", { code, date }, error));
    return NextResponse.json(
      { error: "Failed to fetch drilldown data" },
      { status: 500 }
    );
  }
}
