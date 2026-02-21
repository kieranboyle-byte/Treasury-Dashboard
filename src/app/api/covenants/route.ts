import { NextRequest, NextResponse } from "next/server";
import { getCovenantData } from "@/lib/data-provider";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { CovenantSnapshot } from "@/types";

export async function GET(request: NextRequest) {
  const parsed = parseInt(request.nextUrl.searchParams.get("days") ?? "20", 10);
  const days = Number.isNaN(parsed) ? 20 : parsed;
  const clampedDays = Math.min(Math.max(days, 1), 90);
  const cacheKey = `cov:${clampedDays}`;

  try {
    const cached = getCached<CovenantSnapshot[]>(cacheKey);
    if (cached) {
      return NextResponse.json(cached, { headers: CACHE_HEADERS });
    }

    const data = await getCovenantData(clampedDays);
    setCache(cacheKey, data);
    return NextResponse.json(data, { headers: CACHE_HEADERS });
  } catch (error) {
    console.error("Failed to fetch covenant data:", error);
    return NextResponse.json(
      { error: "Failed to fetch covenant data" },
      { status: 500 }
    );
  }
}
