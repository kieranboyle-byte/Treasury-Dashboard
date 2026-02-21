import { NextRequest, NextResponse } from "next/server";
import { getSearchData } from "@/lib/data-provider";
import { convertToCSV } from "@/lib/csv";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { SearchFilters, SearchResponse } from "@/types";

const VALID_MODES = new Set(["snapshot", "movements"]);
const VALID_MOVEMENTS = new Set(["all", "Origination", "Cancellation", "Default", "Cure", "Amortisation"]);
const VALID_TERMS = new Set(["all", "1", "12", "24", "36"]);
const VALID_BUSINESS = new Set(["all", "true", "false"]);
const VALID_FUNDABLE = new Set(["all", "true", "false"]);
const VALID_GROUP_BY = new Set(["none", "asset_category", "loan_term_months", "for_business", "merchant_name", "movement_category"]);
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mode = params.get("mode");
  const date1 = params.get("date1");
  const date2 = params.get("date2");
  const format = params.get("format");
  const movement = params.get("movement") ?? "all";
  const assetCategory = params.get("assetCategory") ?? "all";
  const loanTerm = params.get("loanTerm") ?? "all";
  const forBusiness = params.get("forBusiness") ?? "all";
  const fundable = params.get("fundable") ?? "all";
  const merchant = params.get("merchant") ?? "";
  const groupBy = params.get("groupBy") ?? "none";

  // ── Validation ──────────────────────────────────────────────────────────────

  if (!mode || !VALID_MODES.has(mode)) {
    return NextResponse.json({ error: "Invalid mode (must be snapshot or movements)" }, { status: 400 });
  }

  if (!date1 || !DATE_REGEX.test(date1)) {
    return NextResponse.json({ error: "Missing or invalid date1" }, { status: 400 });
  }

  if (isNaN(new Date(date1 + "T00:00:00").getTime())) {
    return NextResponse.json({ error: "Invalid calendar date for date1" }, { status: 400 });
  }

  if (mode === "movements") {
    if (!date2 || !DATE_REGEX.test(date2)) {
      return NextResponse.json({ error: "Missing or invalid date2 for movements mode" }, { status: 400 });
    }
    if (isNaN(new Date(date2 + "T00:00:00").getTime())) {
      return NextResponse.json({ error: "Invalid calendar date for date2" }, { status: 400 });
    }
    if (date1 >= date2) {
      return NextResponse.json({ error: "date1 must be before date2" }, { status: 400 });
    }
    const d1 = new Date(date1 + "T00:00:00");
    const d2 = new Date(date2 + "T00:00:00");
    const spanDays = (d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24);
    if (spanDays > 90) {
      return NextResponse.json({ error: "Date range must be ≤ 90 days" }, { status: 400 });
    }
  }

  if (!VALID_MOVEMENTS.has(movement)) {
    return NextResponse.json({ error: "Invalid movement filter" }, { status: 400 });
  }
  if (!VALID_TERMS.has(loanTerm)) {
    return NextResponse.json({ error: "Invalid loanTerm filter" }, { status: 400 });
  }
  if (!VALID_BUSINESS.has(forBusiness)) {
    return NextResponse.json({ error: "Invalid forBusiness filter" }, { status: 400 });
  }
  if (!VALID_FUNDABLE.has(fundable)) {
    return NextResponse.json({ error: "Invalid fundable filter" }, { status: 400 });
  }
  if (!VALID_GROUP_BY.has(groupBy)) {
    return NextResponse.json({ error: "Invalid groupBy value" }, { status: 400 });
  }
  if (merchant.length > 100) {
    return NextResponse.json({ error: "Merchant text must be ≤ 100 chars" }, { status: 400 });
  }

  // ── Build filters ───────────────────────────────────────────────────────────

  const filters: SearchFilters = {
    mode: mode as "snapshot" | "movements",
    date1,
    date2: mode === "movements" ? date2! : undefined,
    movement,
    assetCategory,
    loanTerm,
    forBusiness,
    fundable,
    merchant,
    groupBy,
  };

  // ── Cache + query ───────────────────────────────────────────────────────────

  const cacheKey = `search:${JSON.stringify(filters)}`;

  try {
    const cached = getCached<SearchResponse>(cacheKey);
    const data = cached ?? await withRetry(() => getSearchData(filters));
    if (!cached) setCache(cacheKey, data, 30 * 60 * 1000);

    if (format === "csv") {
      const csv = convertToCSV(data.rows as unknown as Record<string, unknown>[]);
      return new NextResponse(csv, {
        headers: {
          ...CACHE_HEADERS,
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="search-${mode}-${date1}${date2 ? `-${date2}` : ""}.csv"`,
        },
      });
    }

    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error(formatApiError("Failed to run search query", { mode, date1, date2 }, error));
    return NextResponse.json(
      { error: "Failed to run search query" },
      { status: 500 }
    );
  }
}
