import { BigQuery } from "@google-cloud/bigquery";
import { SearchFilters, SearchRow, SearchGroupRow, SearchResponse } from "@/types";

// ─── Client ────────────────────────────────────────────────────────────────────

const PROJECT_ID = process.env.BQ_PROJECT_ID ?? "raylo-production";
const LOCATION = process.env.BQ_LOCATION ?? "EU";
const MAX_BYTES = process.env.BQ_MAX_BYTES ?? "5000000000"; // 5 GB safety cap

function getBQClient(): BigQuery {
  return new BigQuery({ projectId: PROJECT_ID });
}

async function runQuery<T>(sql: string, params?: Record<string, unknown>): Promise<T[]> {
  const bq = getBQClient();
  const [rows] = await bq.query({
    query: sql,
    params,
    location: LOCATION,
    maximumBytesBilled: MAX_BYTES,
  });
  return rows as T[];
}

// ─── Tables ────────────────────────────────────────────────────────────────────

const PPR_TABLE = "`raylo-production.finance.quilam_ppr_daily_snapshot`";
const HB_TABLE = "`raylo-production.dbt_production.reports_honey_bear_data_tape_snapshot`";

/** PPR table starts from this date; HB table is used before this date */
const PPR_CUTOFF = "2025-02-01";

function getTableForDate(date: string): string {
  return date >= PPR_CUTOFF ? PPR_TABLE : HB_TABLE;
}

function isPPRDate(date: string): boolean {
  return date >= PPR_CUTOFF;
}

// ─── Normalised CTE builders ───────────────────────────────────────────────────

/**
 * Build a CTE that normalises either PPR or HB table to a common schema.
 * The CTE selects rows for a single snapshot date.
 */
function normalizedCTE(dateParam: string, date: string): string {
  const table = getTableForDate(date);
  const isPPR = isPPRDate(date);

  if (isPPR) {
    return `
      SELECT
        agreement_number,
        COALESCE(asset_category, '') AS asset_category,
        COALESCE(merchant_name, '') AS merchant_name,
        COALESCE(display_name, '') AS display_name,
        COALESCE(customer_number, '') AS customer_number,
        for_business,
        COALESCE(loan_term_months, 0) AS loan_term_months,
        agreement_started_date,
        settled_date,
        COALESCE(advance_rate, 0) AS advance_rate,
        COALESCE(principal_net_total_due, 0) AS principal,
        ROUND(COALESCE(borrowing_base_limit_retained_receivables, 0)
            + COALESCE(borrowing_base_limit_assetco_receivables, 0), 2) AS bbl_total,
        COALESCE(fundable_receivable_flag, 0) AS fundable_flag,
        transunion_score,
        COALESCE(non_enrolment_exclusion_flag, 0) AS non_enrolment_exclusion_flag
      FROM ${table}
      WHERE _snapshot_date = @${dateParam}
    `;
  }

  // Honeybear normalisation
  return `
    SELECT
      agreement_number,
      COALESCE(asset_category, '') AS asset_category,
      COALESCE(merchant_name, '') AS merchant_name,
      '' AS display_name,
      '' AS customer_number,
      for_business,
      COALESCE(loan_term_months, 0) AS loan_term_months,
      agreement_started_date,
      settled_date,
      CASE WHEN COALESCE(current_default_status, 0) = 0 THEN 1 ELSE 0 END AS advance_rate,
      COALESCE(principal_net_total_due, 0) AS principal,
      COALESCE(outstanding_principal_net, 0) AS bbl_total,
      CASE
        WHEN settled_date IS NULL AND COALESCE(current_default_status, 0) = 0 THEN 1
        ELSE 0
      END AS fundable_flag,
      CAST(NULL AS INT64) AS transunion_score,
      0 AS non_enrolment_exclusion_flag
    FROM ${table}
    WHERE _snapshot_date = @${dateParam}
  `;
}

// ─── Filter clause builder ─────────────────────────────────────────────────────

/** Valid movement category values (allow-listed to prevent injection) */
const VALID_MOVEMENTS = new Set([
  "Origination", "Cancellation", "Default", "Cure", "Amortisation",
]);

/** Valid group-by columns (allow-listed) */
const VALID_GROUP_BY = new Set([
  "asset_category", "loan_term_months", "for_business", "merchant_name", "movement_category",
]);

/** Valid loan term values */
const VALID_TERMS = new Set(["1", "12", "24", "36"]);

/**
 * Build WHERE clauses from filters. Returns array of SQL conditions.
 * User text values are passed as BigQuery parameters, never interpolated.
 */
function buildFilterClauses(
  filters: SearchFilters,
  isMovementsMode: boolean
): { clauses: string[]; params: Record<string, unknown> } {
  const clauses: string[] = [];
  const params: Record<string, unknown> = {};

  if (isMovementsMode && filters.movement && filters.movement !== "all") {
    if (VALID_MOVEMENTS.has(filters.movement)) {
      clauses.push("movement_category = @movement");
      params.movement = filters.movement;
    }
  }

  if (filters.assetCategory && filters.assetCategory !== "all") {
    clauses.push("asset_category = @assetCategory");
    params.assetCategory = filters.assetCategory;
  }

  if (filters.loanTerm && filters.loanTerm !== "all") {
    if (VALID_TERMS.has(filters.loanTerm)) {
      clauses.push("loan_term_months = @loanTerm");
      params.loanTerm = parseInt(filters.loanTerm, 10);
    }
  }

  if (filters.forBusiness && filters.forBusiness !== "all") {
    clauses.push("for_business = @forBusiness");
    params.forBusiness = filters.forBusiness === "true";
  }

  if (filters.fundable && filters.fundable !== "all") {
    clauses.push("fundable_flag = @fundable");
    params.fundable = filters.fundable === "true" ? 1 : 0;
  }

  if (filters.merchant && filters.merchant.trim().length > 0) {
    clauses.push("LOWER(merchant_name) LIKE CONCAT('%', LOWER(@merchant), '%')");
    params.merchant = filters.merchant.trim().substring(0, 100);
  }

  return { clauses, params };
}

// ─── Snapshot query ────────────────────────────────────────────────────────────

async function querySnapshot(filters: SearchFilters): Promise<SearchResponse> {
  const { clauses, params } = buildFilterClauses(filters, false);
  params.date1 = filters.date1;

  const whereStr = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";

  const sql = `
    WITH pool AS (
      ${normalizedCTE("date1", filters.date1)}
    )
    SELECT
      agreement_number,
      customer_number,
      asset_category,
      merchant_name,
      display_name,
      for_business,
      loan_term_months,
      advance_rate,
      fundable_flag,
      bbl_total,
      principal,
      transunion_score
    FROM pool
    ${whereStr}
    ORDER BY bbl_total DESC
    LIMIT 50000
  `;

  const rows = await runQuery<Record<string, unknown>>(sql, params);

  const searchRows: SearchRow[] = rows.map((r) => ({
    agreement_number: String(r.agreement_number),
    customer_number: String(r.customer_number ?? ""),
    asset_category: String(r.asset_category ?? ""),
    merchant_name: String(r.merchant_name ?? ""),
    display_name: String(r.display_name ?? ""),
    for_business: Boolean(r.for_business),
    loan_term_months: toNumber(r.loan_term_months),
    advance_rate: toNumber(r.advance_rate),
    fundable_flag: toNumber(r.fundable_flag),
    bbl_total: toNumber(r.bbl_total),
    principal: toNumber(r.principal),
    transunion_score: r.transunion_score != null ? toNumber(r.transunion_score) : null,
  }));

  const totalBbl = searchRows.reduce((sum, r) => sum + r.bbl_total, 0);
  const groups = buildGroups(searchRows, filters.groupBy);

  return {
    mode: "snapshot",
    rows: searchRows,
    groups,
    totalCount: searchRows.length,
    totalBbl: Math.round(totalBbl * 100) / 100,
  };
}

// ─── Movements query ───────────────────────────────────────────────────────────

async function queryMovements(filters: SearchFilters): Promise<SearchResponse> {
  const date2 = filters.date2!;
  const { clauses, params } = buildFilterClauses(filters, true);
  params.date1 = filters.date1;
  params.date2 = date2;

  const whereStr = clauses.length > 0 ? `AND ${clauses.join(" AND ")}` : "";

  const sql = `
    WITH
      d1 AS (
        ${normalizedCTE("date1", filters.date1)}
      ),
      d2 AS (
        ${normalizedCTE("date2", date2)}
      ),
      combined AS (
        SELECT
          COALESCE(d2.agreement_number, d1.agreement_number) AS agreement_number,
          COALESCE(d2.customer_number, d1.customer_number) AS customer_number,
          COALESCE(d2.asset_category, d1.asset_category) AS asset_category,
          COALESCE(d2.merchant_name, d1.merchant_name) AS merchant_name,
          COALESCE(d2.display_name, d1.display_name) AS display_name,
          COALESCE(d2.for_business, d1.for_business) AS for_business,
          COALESCE(d2.loan_term_months, d1.loan_term_months) AS loan_term_months,
          COALESCE(d2.agreement_started_date, d1.agreement_started_date) AS agreement_started_date,
          COALESCE(d2.advance_rate, 0) AS advance_rate,
          COALESCE(d2.fundable_flag, 0) AS fundable_flag,
          COALESCE(d2.bbl_total, 0) AS bbl_total,
          COALESCE(d2.principal, 0) AS principal,
          d2.transunion_score,
          ROUND(COALESCE(d2.bbl_total, 0) - COALESCE(d1.bbl_total, 0), 2) AS bbl_change,
          CASE
            WHEN d1.agreement_number IS NULL AND d2.settled_date IS NULL
              THEN 'Origination'
            WHEN d1.agreement_number IS NULL AND d2.settled_date IS NOT NULL
              THEN 'Cancellation'
            WHEN d2.agreement_number IS NULL
              THEN 'Cancellation'
            WHEN d1.settled_date IS NULL AND d2.settled_date IS NOT NULL
              THEN 'Cancellation'
            WHEN d1.advance_rate > d2.advance_rate
              THEN 'Default'
            WHEN d1.advance_rate < d2.advance_rate
              THEN 'Cure'
            WHEN d1.settled_date IS NULL AND d2.settled_date IS NULL
              THEN 'Amortisation'
            ELSE 'No Movement'
          END AS movement_category
        FROM d2
        FULL OUTER JOIN d1 ON d2.agreement_number = d1.agreement_number
      )
    SELECT
      agreement_number,
      customer_number,
      asset_category,
      merchant_name,
      display_name,
      for_business,
      loan_term_months,
      advance_rate,
      fundable_flag,
      bbl_total,
      principal,
      transunion_score,
      movement_category,
      bbl_change
    FROM combined
    WHERE movement_category != 'No Movement'
    ${whereStr}
    ORDER BY ABS(bbl_change) DESC
    LIMIT 50000
  `;

  const rows = await runQuery<Record<string, unknown>>(sql, params);

  const searchRows: SearchRow[] = rows.map((r) => ({
    agreement_number: String(r.agreement_number),
    customer_number: String(r.customer_number ?? ""),
    asset_category: String(r.asset_category ?? ""),
    merchant_name: String(r.merchant_name ?? ""),
    display_name: String(r.display_name ?? ""),
    for_business: Boolean(r.for_business),
    loan_term_months: toNumber(r.loan_term_months),
    advance_rate: toNumber(r.advance_rate),
    fundable_flag: toNumber(r.fundable_flag),
    bbl_total: toNumber(r.bbl_total),
    principal: toNumber(r.principal),
    transunion_score: r.transunion_score != null ? toNumber(r.transunion_score) : null,
    movement_category: String(r.movement_category),
    bbl_change: toNumber(r.bbl_change),
  }));

  const totalBbl = searchRows.reduce((sum, r) => sum + r.bbl_total, 0);
  const groups = buildGroups(searchRows, filters.groupBy);

  return {
    mode: "movements",
    rows: searchRows,
    groups,
    totalCount: searchRows.length,
    totalBbl: Math.round(totalBbl * 100) / 100,
  };
}

// ─── Search dates ──────────────────────────────────────────────────────────────

export async function querySearchDates(): Promise<string[]> {
  const sql = `
    SELECT DISTINCT _snapshot_date
    FROM (
      SELECT _snapshot_date FROM ${PPR_TABLE}
      UNION DISTINCT
      SELECT _snapshot_date FROM ${HB_TABLE}
    )
    ORDER BY _snapshot_date DESC
    LIMIT 1000
  `;

  const rows = await runQuery<Record<string, unknown>>(sql);
  return rows.map((r) => formatDate(r._snapshot_date));
}

// ─── Main entry point ──────────────────────────────────────────────────────────

export async function querySearch(filters: SearchFilters): Promise<SearchResponse> {
  if (filters.mode === "movements") {
    return queryMovements(filters);
  }
  return querySnapshot(filters);
}

// ─── Client-side grouping ──────────────────────────────────────────────────────

function buildGroups(rows: SearchRow[], groupBy?: string): SearchGroupRow[] {
  if (!groupBy || groupBy === "none" || !VALID_GROUP_BY.has(groupBy)) {
    return [];
  }

  const groups = new Map<string, { count: number; totalBbl: number }>();

  for (const row of rows) {
    let key: string;
    switch (groupBy) {
      case "asset_category":
        key = row.asset_category || "Unknown";
        break;
      case "loan_term_months":
        key = row.loan_term_months === 1 ? "Monthly Rolling" : `${row.loan_term_months}m`;
        break;
      case "for_business":
        key = row.for_business ? "Business" : "Consumer";
        break;
      case "merchant_name":
        key = row.merchant_name || "Unknown";
        break;
      case "movement_category":
        key = row.movement_category || "Unknown";
        break;
      default:
        key = "Unknown";
    }

    const existing = groups.get(key) ?? { count: 0, totalBbl: 0 };
    existing.count += 1;
    existing.totalBbl += row.bbl_total;
    groups.set(key, existing);
  }

  return Array.from(groups.entries())
    .map(([group, data]) => ({
      group,
      count: data.count,
      totalBbl: Math.round(data.totalBbl * 100) / 100,
      avgBbl: data.count > 0 ? Math.round((data.totalBbl / data.count) * 100) / 100 : 0,
    }))
    .sort((a, b) => b.totalBbl - a.totalBbl);
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

function toNumber(val: unknown): number {
  if (val == null) return 0;
  if (typeof val === "number") return val;
  if (typeof val === "string") return parseFloat(val) || 0;
  if (typeof val === "object" && "value" in (val as Record<string, unknown>)) {
    return parseFloat(String((val as Record<string, unknown>).value)) || 0;
  }
  return Number(val) || 0;
}

function formatDate(val: unknown): string {
  if (val == null) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object" && val !== null && "value" in (val as Record<string, unknown>)) {
    return String((val as Record<string, unknown>).value);
  }
  return String(val);
}
