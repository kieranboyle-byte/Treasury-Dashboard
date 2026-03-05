import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsPPRExport } from "@/lib/data-provider";
import { convertToCSV } from "@/lib/csv";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALL_BIZ_TYPES = new Set(["consumer", "sme_unreg", "sme_reg"]);

const VALID_CHARTS = new Set([
  "tu_score", "raylo_score", "arrears", "eligibility", "business",
  "inelig_reason", "seasoning", "asset_category", "manufacturer", "term",
]);

export async function GET(request: NextRequest) {
  const date       = request.nextUrl.searchParams.get("date") ?? "";
  const population = request.nextUrl.searchParams.get("population") ?? "all";
  const book       = request.nextUrl.searchParams.get("book") ?? "all";
  const chart      = request.nextUrl.searchParams.get("chart") ?? undefined;
  const band       = request.nextUrl.searchParams.get("band") ?? undefined;
  const format     = request.nextUrl.searchParams.get("format") ?? "csv"; // "csv" | "json"

  // New filter params
  const funder      = request.nextUrl.searchParams.get("funder") || undefined;
  const bizTypesRaw = request.nextUrl.searchParams.get("bizTypes") ?? "";
  const bizTypes    = bizTypesRaw
    ? bizTypesRaw.split(",").filter((t) => ALL_BIZ_TYPES.has(t))
    : undefined;
  const effectiveBizTypes = bizTypes && bizTypes.length < 3 && bizTypes.length > 0 ? bizTypes : undefined;
  const deviceType    = request.nextUrl.searchParams.get("deviceType") || undefined;
  const manufacturer  = request.nextUrl.searchParams.get("manufacturer") || undefined;
  const agreementType = request.nextUrl.searchParams.get("agreementType") || undefined;

  if (!date || !DATE_RE.test(date)) {
    return NextResponse.json({ error: "Invalid or missing date (YYYY-MM-DD)" }, { status: 400 });
  }
  if (isNaN(new Date(date + "T00:00:00").getTime())) {
    return NextResponse.json({ error: "Invalid calendar date" }, { status: 400 });
  }
  if (!["all", "total", "eligible", "exception", "ineligible"].includes(population)) {
    return NextResponse.json({ error: "Invalid population" }, { status: 400 });
  }
  if (!["all", "ar", "assetco", "retained"].includes(book)) {
    return NextResponse.json({ error: "Invalid book" }, { status: 400 });
  }
  if (chart && !VALID_CHARTS.has(chart)) {
    return NextResponse.json({ error: "Invalid chart type" }, { status: 400 });
  }
  if (!["csv", "json"].includes(format)) {
    return NextResponse.json({ error: "Invalid format (csv|json)" }, { status: 400 });
  }

  const safeBand          = band          ? band.slice(0, 64)          : undefined;
  const safeFunder        = funder        ? funder.slice(0, 64)        : undefined;
  const safeDeviceType    = deviceType    ? deviceType.slice(0, 32)    : undefined;
  const safeManufacturer  = manufacturer  ? manufacturer.slice(0, 64)  : undefined;
  const safeAgreementType = agreementType ? agreementType.slice(0, 32) : undefined;

  const narrow = format === "json";
  const cacheKey = `analytics-ppr:${date}:${population}:${book}${chart ? `:${chart}` : ""}${safeBand ? `:${safeBand}` : ""}:${safeFunder ?? ""}:${effectiveBizTypes?.join(",") ?? ""}:${safeDeviceType ?? ""}:${safeManufacturer ?? ""}:${safeAgreementType ?? ""}:${narrow ? "narrow" : "full"}`;

  try {
    const cached = getCached<Record<string, unknown>[]>(cacheKey);
    const rows = cached ?? await withRetry(() =>
      getAnalyticsPPRExport(date, population, chart, safeBand, book, safeFunder, effectiveBizTypes, safeDeviceType, safeManufacturer, narrow, safeAgreementType)
    );
    if (!cached) setCache(cacheKey, rows, 30 * 60 * 1000);

    if (format === "json") {
      return NextResponse.json({ rows, totalCount: rows.length }, { headers: CACHE_HEADERS });
    }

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
