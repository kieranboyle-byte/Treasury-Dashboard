import { NextRequest, NextResponse } from "next/server";
import { getAgreementTimeline } from "@/lib/data-provider";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";
import { AgreementTimelineResponse } from "@/types";

export async function GET(request: NextRequest) {
  const agreement = request.nextUrl.searchParams.get("agreement");
  const date1 = request.nextUrl.searchParams.get("date1");
  const date2 = request.nextUrl.searchParams.get("date2");

  if (!agreement || !date1 || !date2) {
    return NextResponse.json(
      { error: "Missing agreement, date1, or date2 parameter" },
      { status: 400 }
    );
  }

  const trimmedAgreement = agreement.trim();

  if (trimmedAgreement.length === 0) {
    return NextResponse.json({ error: "Agreement number cannot be empty" }, { status: 400 });
  }

  if (trimmedAgreement.length > 50) {
    return NextResponse.json(
      { error: "Agreement number too long" },
      { status: 400 }
    );
  }

  // Whitelist: alphanumeric, dash, underscore only
  if (!/^[a-zA-Z0-9\-_]+$/.test(trimmedAgreement)) {
    return NextResponse.json(
      { error: "Agreement number contains invalid characters" },
      { status: 400 }
    );
  }

  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(date1) || !dateRegex.test(date2)) {
    return NextResponse.json({ error: "Invalid date format" }, { status: 400 });
  }

  // Semantic date validation — reject impossible calendar dates like 2025-02-30
  const parsedDate1 = new Date(date1 + "T00:00:00");
  const parsedDate2 = new Date(date2 + "T00:00:00");
  if (isNaN(parsedDate1.getTime()) || isNaN(parsedDate2.getTime())) {
    return NextResponse.json({ error: "Invalid calendar date" }, { status: 400 });
  }

  if (date1 >= date2) {
    return NextResponse.json(
      { error: "date1 must be before date2" },
      { status: 400 }
    );
  }

  // Max date span: 1 year to prevent excessive BigQuery scans
  const spanMs = parsedDate2.getTime() - parsedDate1.getTime();
  if (spanMs > 365 * 24 * 60 * 60 * 1000) {
    return NextResponse.json(
      { error: "Date range cannot exceed 1 year" },
      { status: 400 }
    );
  }

  const cacheKey = `tl:${trimmedAgreement}:${date1}:${date2}`;

  try {
    const cached = getCached<AgreementTimelineResponse>(cacheKey);
    if (cached) {
      return NextResponse.json(cached, { headers: CACHE_HEADERS });
    }

    const data = await withRetry(() => getAgreementTimeline(trimmedAgreement, date1, date2));
    setCache(cacheKey, data, 30 * 60 * 1000); // 30 min TTL
    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error(formatApiError("Failed to fetch agreement timeline", { agreement: trimmedAgreement, date1, date2 }, error));
    return NextResponse.json(
      { error: "Failed to fetch agreement timeline" },
      { status: 500 }
    );
  }
}
