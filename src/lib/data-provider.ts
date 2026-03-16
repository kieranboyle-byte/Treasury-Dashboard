import { CovenantSnapshot, BridgeRow, DrilldownResponse, KPIListingResponse, AgreementTimelineResponse, DataQualityRow, BridgeDrilldownResponse, ForecastTrainingDataResponse, ForecastRunResponse, BacktestResult, SearchFilters, SearchResponse } from "@/types";
import { getCached, setCache } from "./cache";

const isMockMode = () => process.env.MOCK_MODE === "true";

const STALE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export async function getLatestSnapshotDate(): Promise<string> {
  if (isMockMode()) return "mock";
  const cached = getCached<string>("latest-snapshot-date");
  if (cached) return cached;
  const { queryLatestSnapshotDate } = await import("./bigquery");
  const date = await queryLatestSnapshotDate();
  setCache("latest-snapshot-date", date, STALE_TTL_MS);
  return date;
}

export async function getCovenantData(days: number): Promise<CovenantSnapshot[]> {
  if (isMockMode()) {
    const { MOCK_COVENANT_DATA } = await import("./mock-data");
    return MOCK_COVENANT_DATA.slice(0, days);
  }
  const { queryCovSummary } = await import("./bigquery");
  return queryCovSummary(days);
}

export async function getDrilldownData(
  covenant: string,
  date: string
): Promise<DrilldownResponse> {
  if (isMockMode()) {
    const { generateMockDrilldown } = await import("./mock-data");
    const rows = generateMockDrilldown(covenant, date);
    return {
      covenant,
      date,
      rows,
      totalCount: rows.length,
      totalBalance: rows.reduce((sum, r) => sum + r.fundable_receivables_balance, 0),
    };
  }
  const { queryDrilldown } = await import("./bigquery");
  return queryDrilldown(covenant, date);
}

export async function getBridgeData(
  date1: string,
  date2: string
): Promise<BridgeRow[]> {
  if (isMockMode()) {
    const { MOCK_BRIDGE_DATA } = await import("./mock-data");
    return MOCK_BRIDGE_DATA;
  }
  const { queryBridge } = await import("./bigquery");
  return queryBridge(date1, date2);
}

export async function getAvailableDates(): Promise<string[]> {
  if (isMockMode()) {
    const { MOCK_DATES } = await import("./mock-data");
    return MOCK_DATES;
  }
  const { queryDates } = await import("./bigquery");
  return queryDates();
}

export async function getKPIListingData(
  kpiKey: string,
  date: string
): Promise<KPIListingResponse> {
  if (isMockMode()) {
    const { generateMockKPIListing } = await import("./mock-data");
    const rows = generateMockKPIListing(kpiKey, date);
    const totalValue = rows.reduce((sum, r) => sum + r.bbl_total, 0);
    return { kpi: kpiKey, date, rows, totalCount: rows.length, totalValue };
  }
  const { queryKPIListing } = await import("./bigquery");
  return queryKPIListing(kpiKey, date);
}

export async function getAgreementTimeline(
  agreementNumber: string,
  date1: string,
  date2: string
): Promise<AgreementTimelineResponse> {
  if (isMockMode()) {
    const { generateMockTimeline } = await import("./mock-data");
    const rows = generateMockTimeline(agreementNumber, date1, date2);
    return { rows };
  }
  const { queryAgreementTimeline } = await import("./bigquery");
  return queryAgreementTimeline(agreementNumber, date1, date2);
}

export async function getBridgeDrilldownData(
  date1: string,
  date2: string,
  sort: number
): Promise<BridgeDrilldownResponse> {
  if (isMockMode()) {
    // Mock mode returns empty drilldown
    return { bucket: String(sort), date1, date2, rows: [], totalCount: 0, totalBblChange: 0 };
  }
  const { queryBridgeDrilldown } = await import("./bigquery");
  return queryBridgeDrilldown(date1, date2, sort);
}

export async function getBridgePPRExport(
  date1: string,
  date2: string,
  sort: number
): Promise<Record<string, unknown>[]> {
  if (isMockMode()) return [];
  const { queryBridgePPRExport } = await import("./bigquery");
  return queryBridgePPRExport(date1, date2, sort);
}

export async function getDataQualityData(
  days: number
): Promise<DataQualityRow[]> {
  if (isMockMode()) {
    const { generateMockDataQuality } = await import("./mock-data");
    return generateMockDataQuality(days);
  }
  const { queryDataQuality } = await import("./bigquery");
  return queryDataQuality(days) as Promise<DataQualityRow[]>;
}

// ─── Search ───────────────────────────────────────────────────────────────

export async function getSearchDates(): Promise<string[]> {
  if (isMockMode()) {
    const { MOCK_SEARCH_DATES } = await import("./mock-search");
    return MOCK_SEARCH_DATES;
  }
  const { querySearchDates } = await import("./search-queries");
  return querySearchDates();
}

export async function getSearchData(
  filters: SearchFilters
): Promise<SearchResponse> {
  if (isMockMode()) {
    const { generateMockSearchData } = await import("./mock-search");
    return generateMockSearchData(filters);
  }
  const { querySearch } = await import("./search-queries");
  return querySearch(filters);
}

// ─── Forecast ──────────────────────────────────────────────────────────────

export async function getForecastTrainingData(
  days: number
): Promise<ForecastTrainingDataResponse> {
  if (isMockMode()) {
    const { generateMockTrainingData } = await import("./forecast-mock");
    const rows = generateMockTrainingData();
    return {
      rows,
      latestDate: rows.length > 0 ? rows[rows.length - 1].snapshot_date : "",
    };
  }
  const { queryForecastDecomposition } = await import("./bigquery");
  return queryForecastDecomposition(days);
}

export async function runForecastModel(
  horizon: number
): Promise<ForecastRunResponse> {
  if (isMockMode()) {
    const { generateMockForecastResult, generateMockBacktest, generateMockTrainingData } = await import(
      "./forecast-mock"
    );
    return {
      forecast: generateMockForecastResult(),
      backtest: generateMockBacktest(),
      trainingData: generateMockTrainingData(),
    };
  }
  const { queryForecastDecomposition, queryQuilamBBLHistory, queryQuilamDecomposition } = await import("./bigquery");
  const { getOrRunForecast, computeBacktest } = await import("./forecast");

  // Fetch Honeybear component data (training) + Quilam BBL actuals + Quilam decomposition in parallel
  const [trainingResponse, quilamActuals, quilamDecomp] = await Promise.all([
    queryForecastDecomposition(500),
    queryQuilamBBLHistory(),
    queryQuilamDecomposition(),
  ]);

  // Train on Honeybear components, but use Quilam BBL as the actual line + starting point.
  // Pass Quilam decomposition so per-DOW component averages use Quilam's actual patterns.
  const forecast = await getOrRunForecast(trainingResponse.rows, horizon, quilamActuals, quilamDecomp.rows);
  const backtest = computeBacktest(forecast.actual, forecast.forecast);
  // Return Quilam decomposition for display (actual rows), not Honeybear training data
  return { forecast, backtest, trainingData: quilamDecomp.rows };
}

export async function getBacktestData(): Promise<BacktestResult> {
  const { backtest } = await runForecastModel(90);
  return backtest ?? { metrics: null, variance: [] };
}

export async function getCovenantPPRExport(covenant: string, date: string): Promise<Record<string, unknown>[]> {
  if (isMockMode()) return [];
  const { queryCovenantPPRExport } = await import("./bigquery");
  return queryCovenantPPRExport(covenant, date);
}

export async function getAnalyticsPPRExport(
  date: string,
  population: string,
  chart?: string,
  band?: string,
  book?: string,
  funder?: string,
  bizTypes?: string[],
  deviceType?: string,
  manufacturer?: string,
  narrow = false,
  agreementType?: string,
): Promise<Record<string, unknown>[]> {
  if (isMockMode()) return [];
  const { queryAnalyticsPPRExport } = await import("./bigquery");
  return queryAnalyticsPPRExport(date, population, chart, band, book, funder, bizTypes, deviceType, manufacturer, narrow, agreementType);
}
