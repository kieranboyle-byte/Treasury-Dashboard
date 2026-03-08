import { NextRequest, NextResponse } from "next/server";
import { queryOriginationsChart, queryOriginationsMonthly, queryOriginationsDrilldown } from "@/lib/bigquery";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { convertToCSV } from "@/lib/csv";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALL_BIZ_TYPES = new Set(["consumer", "sme_unreg", "sme_reg"]);

export async function GET(request: NextRequest) {
  const date       = request.nextUrl.searchParams.get("date") ?? "";
  const mode       = request.nextUrl.searchParams.get("mode") ?? "daily";
  const rangeStart = request.nextUrl.searchParams.get("rangeStart") ?? "";
  const rangeEnd   = request.nextUrl.searchParams.get("rangeEnd") ?? "";
  const format     = request.nextUrl.searchParams.get("format") ?? "json";
  const agreementDate = request.nextUrl.searchParams.get("agreementDate") ?? "";
  const eligibility   = request.nextUrl.searchParams.get("eligibility") ?? "all";
  const bookRaw    = request.nextUrl.searchParams.get("book") ?? "all";
  const funder     = request.nextUrl.searchParams.get("funder") || undefined;
  const bizTypesRaw = request.nextUrl.searchParams.get("bizTypes") ?? "";
  const bizTypes = bizTypesRaw
    ? bizTypesRaw.split(",").filter((t) => ALL_BIZ_TYPES.has(t))
    : undefined;
  const effectiveBizTypes = bizTypes && bizTypes.length < 3 && bizTypes.length > 0 ? bizTypes : undefined;
  const deviceType    = request.nextUrl.searchParams.get("deviceType") || undefined;
  const manufacturer  = request.nextUrl.searchParams.get("manufacturer") || undefined;
  const agreementType = request.nextUrl.searchParams.get("agreementType") || undefined;

  if (!date || !DATE_RE.test(date)) {
    return NextResponse.json({ error: "Missing or invalid date (YYYY-MM-DD)" }, { status: 400 });
  }
  if (!["all", "ar", "assetco", "retained"].includes(bookRaw)) {
    return NextResponse.json({ error: "Invalid book" }, { status: 400 });
  }
  if (!["eligible", "ineligible", "all"].includes(eligibility)) {
    return NextResponse.json({ error: "Invalid eligibility" }, { status: 400 });
  }

  const book = bookRaw as "all" | "ar" | "assetco" | "retained";
  const safeFunder        = funder        ? funder.slice(0, 64)        : undefined;
  const safeDeviceType    = deviceType    ? deviceType.slice(0, 32)    : undefined;
  const safeManufacturer  = manufacturer  ? manufacturer.slice(0, 64)  : undefined;
  const safeAgreementType = agreementType ? agreementType.slice(0, 32) : undefined;

  // Drilldown mode: agreementDate present
  if (agreementDate) {
    if (!DATE_RE.test(agreementDate)) {
      return NextResponse.json({ error: "Invalid agreementDate" }, { status: 400 });
    }
    const narrow = format !== "csv";
    const cacheKey = `orig-drilldown:${date}:${agreementDate}:${eligibility}:${book}:${safeFunder ?? ""}:${effectiveBizTypes?.join(",") ?? ""}:${safeDeviceType ?? ""}:${safeManufacturer ?? ""}:${safeAgreementType ?? ""}:${narrow ? "narrow" : "full"}`;
    try {
      const cached = getCached<Record<string, unknown>[]>(cacheKey);
      const rows = cached ?? await withRetry(() =>
        queryOriginationsDrilldown(date, agreementDate, eligibility as "eligible" | "ineligible" | "all", book, safeFunder, effectiveBizTypes, safeDeviceType, safeManufacturer, narrow, safeAgreementType)
      );
      if (!cached) setCache(cacheKey, rows, 30 * 60 * 1000);
      if (format === "csv") {
        const csv = convertToCSV(rows as Record<string, unknown>[]);
        const fname = `originations-${agreementDate}-${eligibility}.csv`;
        return new NextResponse(csv, { headers: { ...CACHE_HEADERS, "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="${fname}"` } });
      }
      return NextResponse.json({ rows, totalCount: rows.length }, { headers: CACHE_HEADERS });
    } catch (err) {
      console.error(formatApiError("Failed to fetch originations drilldown", { date, agreementDate }, err));
      return NextResponse.json({ error: "Failed to fetch originations drilldown" }, { status: 500 });
    }
  }

  // Chart mode: rangeStart + rangeEnd required
  if (!rangeStart || !DATE_RE.test(rangeStart) || !rangeEnd || !DATE_RE.test(rangeEnd)) {
    return NextResponse.json({ error: "Missing or invalid rangeStart/rangeEnd (YYYY-MM-DD)" }, { status: 400 });
  }

  // Monthly mode
  if (mode === "monthly") {
    const cacheKey = `orig-monthly:${date}:${rangeStart}:${rangeEnd}:${book}:${safeFunder ?? ""}:${effectiveBizTypes?.join(",") ?? ""}:${safeDeviceType ?? ""}:${safeManufacturer ?? ""}:${safeAgreementType ?? ""}`;
    try {
      const cached = getCached<import("@/types").OriginationsMonthlyRow[]>(cacheKey);
      const rows = cached ?? await withRetry(() =>
        queryOriginationsMonthly(date, rangeStart, rangeEnd, book, safeFunder, effectiveBizTypes, safeDeviceType, safeManufacturer, safeAgreementType)
      );
      if (!cached) setCache(cacheKey, rows, 30 * 60 * 1000);
      return NextResponse.json({ rows }, { headers: CACHE_HEADERS });
    } catch (err) {
      console.error(formatApiError("Failed to fetch monthly originations", { date, rangeStart, rangeEnd }, err));
      return NextResponse.json({ error: "Failed to fetch monthly originations" }, { status: 500 });
    }
  }

  const cacheKey = `orig-chart:${date}:${rangeStart}:${rangeEnd}:${book}:${safeFunder ?? ""}:${effectiveBizTypes?.join(",") ?? ""}:${safeDeviceType ?? ""}:${safeManufacturer ?? ""}:${safeAgreementType ?? ""}`;
  try {
    const cached = getCached<import("@/types").OriginationsChartRow[]>(cacheKey);
    const rows = cached ?? await withRetry(() =>
      queryOriginationsChart(date, rangeStart, rangeEnd, book, safeFunder, effectiveBizTypes, safeDeviceType, safeManufacturer, safeAgreementType)
    );
    if (!cached) setCache(cacheKey, rows, 30 * 60 * 1000);
    return NextResponse.json({ rows }, { headers: CACHE_HEADERS });
  } catch (err) {
    console.error(formatApiError("Failed to fetch originations chart", { date, rangeStart, rangeEnd }, err));
    return NextResponse.json({ error: "Failed to fetch originations chart" }, { status: 500 });
  }
}
