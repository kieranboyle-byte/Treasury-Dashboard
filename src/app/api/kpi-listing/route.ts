import { NextRequest, NextResponse } from "next/server";
import { getKPIListingData } from "@/lib/data-provider";
import { convertToCSV } from "@/lib/csv";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { KPIListingResponse } from "@/types";

const VALID_KPI_KEYS = [
  "total_fundable_opb",
  "bb_limit_retained",
  "bb_limit_assetco",
  "bb_limit_total",
  "total_discounted_rv",
  "sme_fundable",
  "retained_total_ineligible",
  "assetco_total_ineligible",
  "total_ineligible",
];

export async function GET(request: NextRequest) {
  const kpi = request.nextUrl.searchParams.get("kpi");
  const date = request.nextUrl.searchParams.get("date");
  const format = request.nextUrl.searchParams.get("format");

  if (!kpi || !date) {
    return NextResponse.json(
      { error: "Missing kpi or date parameter" },
      { status: 400 }
    );
  }

  if (!VALID_KPI_KEYS.includes(kpi)) {
    return NextResponse.json({ error: "Invalid KPI key" }, { status: 400 });
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid date format" }, { status: 400 });
  }

  // Semantic date validation — reject impossible calendar dates like 2025-02-30
  if (isNaN(new Date(date + "T00:00:00").getTime())) {
    return NextResponse.json({ error: "Invalid calendar date" }, { status: 400 });
  }

  const cacheKey = `kpi:${kpi}:${date}`;

  try {
    const cached = getCached<KPIListingResponse>(cacheKey);
    const data = cached ?? await withRetry(() => getKPIListingData(kpi, date));
    if (!cached) setCache(cacheKey, data, 30 * 60 * 1000); // 30 min TTL

    if (format === "csv") {
      const csv = convertToCSV(
        data.rows as unknown as Record<string, unknown>[]
      );
      return new NextResponse(csv, {
        headers: {
          ...CACHE_HEADERS,
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="kpi-${kpi}-${date}.csv"`,
        },
      });
    }

    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error(formatApiError("Failed to fetch KPI listing", { kpi, date }, error));
    return NextResponse.json(
      { error: "Failed to fetch KPI listing" },
      { status: 500 }
    );
  }
}
