import { NextRequest, NextResponse } from "next/server";
import { queryPPRAnalytics } from "@/lib/bigquery";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { PPRAnalyticsResponse } from "@/types";
import { getLatestSnapshotDate } from "@/lib/data-provider";

const TTL_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALL_BIZ_TYPES = new Set(["consumer", "sme_unreg", "sme_reg"]);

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
  if (!["all", "total", "eligible", "exception", "ineligible"].includes(populationRaw)) {
    return NextResponse.json({ error: "Invalid population (all|total|eligible|exception|ineligible)" }, { status: 400 });
  }
  const population = populationRaw as "all" | "total" | "eligible" | "exception" | "ineligible";

  const bookRaw = request.nextUrl.searchParams.get("book") ?? "all";
  if (!["all", "ar", "assetco", "retained"].includes(bookRaw)) {
    return NextResponse.json({ error: "Invalid book (all|ar|assetco|retained)" }, { status: 400 });
  }
  const book = bookRaw as "all" | "ar" | "assetco" | "retained";

  // New filter params
  const funder      = request.nextUrl.searchParams.get("funder") || undefined;
  const bizTypesRaw = request.nextUrl.searchParams.get("bizTypes") ?? "";
  const bizTypes    = bizTypesRaw
    ? bizTypesRaw.split(",").filter((t) => ALL_BIZ_TYPES.has(t))
    : undefined;
  // undefined / full set = no filter
  const effectiveBizTypes = bizTypes && bizTypes.length < 3 && bizTypes.length > 0 ? bizTypes : undefined;
  const deviceType    = request.nextUrl.searchParams.get("deviceType") || undefined;
  const manufacturer  = request.nextUrl.searchParams.get("manufacturer") || undefined;
  const agreementType = request.nextUrl.searchParams.get("agreementType") || undefined;

  const settledRaw = request.nextUrl.searchParams.get("settled") ?? "all";
  const safeSettled = (["all", "settled", "non-settled"] as const).includes(settledRaw as "all" | "settled" | "non-settled")
    ? settledRaw as "all" | "settled" | "non-settled"
    : "all";

  const safeFunder        = funder        ? funder.slice(0, 64)        : undefined;
  const safeDeviceType    = deviceType    ? deviceType.slice(0, 32)    : undefined;
  const safeManufacturer  = manufacturer  ? manufacturer.slice(0, 64)  : undefined;
  const safeAgreementType = agreementType ? agreementType.slice(0, 32) : undefined;

  const latestDate = await getLatestSnapshotDate();
  const cacheKey = `analytics:${date1}:${date2 ?? ""}:${population}:${book}:${safeFunder ?? ""}:${effectiveBizTypes?.join(",") ?? ""}:${safeDeviceType ?? ""}:${safeManufacturer ?? ""}:${safeAgreementType ?? ""}:${safeSettled}:${latestDate}`;

  try {
    const cached = getCached<PPRAnalyticsResponse>(cacheKey);
    if (cached) return NextResponse.json(cached, { headers: CACHE_HEADERS });

    const [snap1, snap2] = await Promise.all([
      withRetry(() => queryPPRAnalytics(date1, population, book, safeFunder, effectiveBizTypes, safeDeviceType, safeManufacturer, safeAgreementType, safeSettled)),
      date2 ? withRetry(() => queryPPRAnalytics(date2, population, book, safeFunder, effectiveBizTypes, safeDeviceType, safeManufacturer, safeAgreementType, safeSettled)) : Promise.resolve(undefined),
    ]);

    const response: PPRAnalyticsResponse = { date1: snap1, ...(snap2 ? { date2: snap2 } : {}) };
    setCache(cacheKey, response, TTL_MS);
    return NextResponse.json(response, { headers: CACHE_HEADERS });
  } catch (err) {
    console.error(formatApiError("Failed to fetch PPR analytics", { date1, date2 }, err));
    return NextResponse.json({ error: "Failed to fetch PPR analytics" }, { status: 500 });
  }
}
