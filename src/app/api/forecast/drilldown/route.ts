import { NextRequest, NextResponse } from "next/server";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";

interface DecompositionAgreement {
  agreement_number: string;
  driver: string;
  amount: number;
  outstanding_principal: number;
  principal_and_interest_due: number;
}

const TTL_MS = 60 * 60 * 1000; // 1 hour

function isValidDate(d: string): boolean {
  const parsed = new Date(d + "T00:00:00");
  return !isNaN(parsed.getTime());
}

export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get("date");

  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValidDate(date)) {
    return NextResponse.json(
      { error: "Missing or invalid date parameter (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }

  const cacheKey = `fc-drill:${date}`;

  try {
    const cached = getCached<DecompositionAgreement[]>(cacheKey);
    if (cached) {
      return NextResponse.json(cached, { headers: CACHE_HEADERS });
    }

    const isMockMode = process.env.MOCK_MODE !== "false";
    let data: DecompositionAgreement[];

    if (isMockMode) {
      // In mock mode, return empty drilldown (no BQ dependency)
      data = [];
    } else {
      const { queryDecompositionDrilldown } = await import("@/lib/bigquery");
      data = await queryDecompositionDrilldown(date);
    }

    setCache(cacheKey, data, TTL_MS);
    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error("Failed to fetch decomposition drilldown:", error);
    return NextResponse.json(
      { error: "Failed to fetch decomposition drilldown" },
      { status: 500 }
    );
  }
}
