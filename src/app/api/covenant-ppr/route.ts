import { NextRequest, NextResponse } from "next/server";
import { getCovenantPPRExport } from "@/lib/data-provider";
import { convertToCSV } from "@/lib/csv";
import { getCached, setCache, CACHE_HEADERS } from "@/lib/cache";
import { withRetry, formatApiError } from "@/lib/retry";

const VALID_COVENANTS = new Set(["A","B","C","E","F","G","H","I","J","K","L","M","N","O","P","Q","R","S"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  const covenant = (request.nextUrl.searchParams.get("covenant") ?? "").toUpperCase();
  const date = request.nextUrl.searchParams.get("date") ?? "";

  if (!covenant || !VALID_COVENANTS.has(covenant)) {
    return NextResponse.json({ error: "Invalid or missing covenant" }, { status: 400 });
  }
  if (!date || !DATE_RE.test(date)) {
    return NextResponse.json({ error: "Invalid or missing date (YYYY-MM-DD)" }, { status: 400 });
  }
  if (isNaN(new Date(date + "T00:00:00").getTime())) {
    return NextResponse.json({ error: "Invalid calendar date" }, { status: 400 });
  }

  const cacheKey = `covenant-ppr:${covenant}:${date}`;

  try {
    const cached = getCached<Record<string, unknown>[]>(cacheKey);
    const rows = cached ?? await withRetry(() => getCovenantPPRExport(covenant, date));
    if (!cached) setCache(cacheKey, rows, 30 * 60 * 1000);

    const csv = convertToCSV(rows);
    return new NextResponse(csv, {
      headers: {
        ...CACHE_HEADERS,
        "Content-Type": "text/csv",
        "Content-Disposition": `attachment; filename="covenant-${covenant}-ppr-${date}.csv"`,
      },
    });
  } catch (error) {
    console.error(formatApiError("Failed to fetch covenant PPR export", { covenant, date }, error));
    return NextResponse.json({ error: "Failed to fetch covenant PPR data" }, { status: 500 });
  }
}
