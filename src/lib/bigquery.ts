import { BigQuery } from "@google-cloud/bigquery";
import {
  CovenantSnapshot,
  BridgeRow,
  DrilldownRow,
  DrilldownResponse,
  KPIListingRow,
  KPIListingResponse,
  AgreementSnapshotRow,
  AgreementTimelineResponse,
} from "@/types";

// ─── Client ────────────────────────────────────────────────────────────────────

const PROJECT_ID = process.env.BQ_PROJECT_ID ?? "raylo-production";
const LOCATION = process.env.BQ_LOCATION ?? "EU";
const MAX_BYTES = process.env.BQ_MAX_BYTES ?? "5000000000"; // 5 GB safety cap

function getBQClient(): BigQuery {
  // Supports GOOGLE_APPLICATION_CREDENTIALS (file path) or
  // GOOGLE_CREDENTIALS (inline JSON) automatically via the SDK.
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

const COV_TABLE = "`raylo-production.finance.quilam_concentration_covenants`";
const PPR_TABLE = "`raylo-production.finance.quilam_ppr_daily_snapshot`";

/** Shared bridge classification CASE expression — used by both queryBridge and queryBridgeDrilldown */
const BRIDGE_CATEGORY_CASE = `
  CASE
    WHEN d1.agreement_number IS NULL AND d2.agreement_started_date >= @date1 AND d2.settled_date IS NULL AND d2.advance_rate = 1
      THEN 'Origination - Eligible'
    WHEN d1.agreement_number IS NULL AND d2.agreement_started_date >= @date1 AND d2.settled_date IS NULL AND d2.advance_rate = 0 AND d2.for_business = TRUE
      THEN 'Ineligible Origination - SME'
    WHEN d1.agreement_number IS NULL AND d2.agreement_started_date >= @date1 AND d2.settled_date IS NULL AND d2.advance_rate = 0 AND (d2.for_business = FALSE OR d2.for_business IS NULL) AND d2.non_enrolment_exclusion_flag = 0
      THEN 'Ineligible Origination - Non-SME Mandatory Enrolment'
    WHEN d1.agreement_number IS NULL AND d2.agreement_started_date >= @date1 AND d2.settled_date IS NULL AND d2.advance_rate = 0
      THEN 'Ineligible Origination - Other'
    WHEN d1.agreement_number IS NULL AND d2.agreement_started_date >= @date1 AND d2.settled_date IS NOT NULL
      THEN 'Cooling-off Cancellation'
    WHEN d1.agreement_number IS NULL AND d2.agreement_started_date < @date1 AND d2.advance_rate = 1
      THEN 'Newly Eligible'
    WHEN d1.agreement_number IS NULL AND d2.agreement_started_date < @date1
      THEN 'Newly Eligible - Ineligible'
    WHEN d1.agreement_number IS NOT NULL AND d1.settled_date IS NULL AND d2.settled_date IS NOT NULL AND d2.agreement_started_date < @date1
      THEN 'Other Cancellation'
    WHEN d1.agreement_number IS NOT NULL AND d2.settled_date IS NULL AND d2.advance_rate > d1.advance_rate AND d1.settled_date IS NOT NULL
      THEN 'Cure - Settled Date Removal'
    WHEN d1.agreement_number IS NOT NULL AND d2.settled_date IS NULL AND d2.advance_rate > d1.advance_rate
      THEN 'Cure'
    WHEN d1.agreement_number IS NOT NULL AND d2.settled_date IS NULL AND d2.advance_rate < d1.advance_rate
      THEN 'Increase in Ineligibles'
    WHEN d1.agreement_number IS NOT NULL AND d1.settled_date IS NULL AND d2.settled_date IS NULL
      AND ROUND(COALESCE(d1.advance_rate,0),4) = ROUND(COALESCE(d2.advance_rate,0),4)
      AND d2.agreement_started_date < @date1
      THEN 'Amortisation Backbook'
    WHEN d1.agreement_number IS NOT NULL AND d1.settled_date IS NULL AND d2.settled_date IS NULL
      AND ROUND(COALESCE(d1.advance_rate,0),4) = ROUND(COALESCE(d2.advance_rate,0),4)
      AND d2.agreement_started_date >= @date1
      THEN 'Amortisation Month N'
    WHEN d1.agreement_number IS NOT NULL AND d1.settled_date IS NULL AND d2.settled_date IS NOT NULL
      AND d2.agreement_started_date >= @date1
      THEN 'Cooling-off Cancellation'
    ELSE 'No Movement'
  END AS bridge_category`;

// ─── 1. Covenant Summary ───────────────────────────────────────────────────────

export async function queryCovSummary(days: number): Promise<CovenantSnapshot[]> {
  const sql = `
    SELECT
      c._snapshot_date,
      c.total_fundable_opb,
      c.total_discounted_rv,
      c.sme_fundable,
      c.largest_vendor,
      c.c_pct, c.e_pct, c.a_pct, c.b_pct, c.f_pct, c.g_pct, c.h_pct,
      c.i_pct, c.j_pct, c.k_pct, c.l_pct, c.m_pct, c.n_pct, c.o_pct,
      c.p_pct, c.q_pct, c.r_pct, c.s_pct,
      bb.bb_limit_retained,
      bb.bb_limit_assetco,
      ie.retained_total_ineligible,
      ie.assetco_total_ineligible
    FROM ${COV_TABLE} c
    LEFT JOIN (
      SELECT _snapshot_date,
        ROUND(SUM(borrowing_base_limit_retained_receivables), 2) AS bb_limit_retained,
        ROUND(SUM(borrowing_base_limit_assetco_receivables), 2) AS bb_limit_assetco
      FROM ${PPR_TABLE}
      WHERE fundable_receivable_flag = 1
      GROUP BY _snapshot_date
    ) bb ON c._snapshot_date = bb._snapshot_date
    LEFT JOIN (
      SELECT _snapshot_date,
        ROUND(SUM(CASE WHEN retained_receivable = 1 THEN total_ineligible_balance ELSE 0 END), 2) AS retained_total_ineligible,
        ROUND(SUM(CASE WHEN assetco_receivable = 1 THEN total_ineligible_balance ELSE 0 END), 2) AS assetco_total_ineligible
      FROM ${PPR_TABLE}
      GROUP BY _snapshot_date
    ) ie ON c._snapshot_date = ie._snapshot_date
    WHERE c._snapshot_date >= DATE_SUB(CURRENT_DATE(), INTERVAL @days DAY)
    ORDER BY c._snapshot_date DESC
    LIMIT @days
  `;

  const rows = await runQuery<Record<string, unknown>>(sql, { days });

  return rows.map((r) => ({
    _snapshot_date: formatDate(r._snapshot_date),
    total_fundable_opb: toNumber(r.total_fundable_opb),
    total_discounted_rv: toNumber(r.total_discounted_rv),
    sme_fundable: toNumber(r.sme_fundable),
    largest_vendor: String(r.largest_vendor),
    c_pct: toNumber(r.c_pct),
    e_pct: toNumber(r.e_pct),
    a_pct: toNumber(r.a_pct),
    b_pct: toNumber(r.b_pct),
    f_pct: toNumber(r.f_pct),
    g_pct: toNumber(r.g_pct),
    h_pct: toNumber(r.h_pct),
    i_pct: toNumber(r.i_pct),
    j_pct: toNumber(r.j_pct),
    k_pct: toNumber(r.k_pct),
    l_pct: toNumber(r.l_pct),
    m_pct: toNumber(r.m_pct),
    n_pct: toNumber(r.n_pct),
    o_pct: toNumber(r.o_pct),
    p_pct: toNumber(r.p_pct),
    q_pct: toNumber(r.q_pct),
    r_pct: toNumber(r.q_pct) + toNumber(r.s_pct), // R = Q + S (sum, not union)
    s_pct: toNumber(r.s_pct),
    bb_limit_retained: toNumber(r.bb_limit_retained),
    bb_limit_assetco: toNumber(r.bb_limit_assetco),
    retained_total_ineligible: toNumber(r.retained_total_ineligible),
    assetco_total_ineligible: toNumber(r.assetco_total_ineligible),
  }));
}

// ─── 2. Covenant Drilldown ─────────────────────────────────────────────────────

const DRILLDOWN_COLUMNS = `
  agreement_number,
  customer_number,
  transunion_score,
  asset_category,
  merchant_name,
  display_name,
  for_business,
  fundable_receivables_balance,
  ROUND(borrowing_base_limit_retained_receivables + borrowing_base_limit_assetco_receivables, 2) AS total_bbl,
  advance_rate
`;

function getDrilldownFilter(covenant: string): string {
  switch (covenant) {
    case "A": return "fundable_receivable_flag = 1 AND transunion_score < 550";
    case "B": return "fundable_receivable_flag = 1 AND transunion_score < 570";
    case "C": return "fundable_receivable_flag = 1 AND merchant_name = (SELECT merchant_name FROM top_vendor)";
    case "E": return "fundable_receivable_flag = 1"; // All fundable — LTV is a ratio computed externally
    case "F": return "fundable_receivable_flag = 1 AND asset_category != 'Phone'";
    case "G": return "fundable_receivable_flag = 1"; // All fundable — shows current_residual_value_net
    case "H": return "fundable_receivable_flag = 1 AND exception_receivable_flag = 1";
    case "I": return "fundable_receivable_flag = 1 AND fpc_provider != 'MTR'";
    case "J": return "fundable_receivable_flag = 1 AND qualifying_equipment_type_flag = 1";
    case "K": return "fundable_receivable_flag = 1 AND qualifying_equipment_type_flag = 1 AND transunion_score < 600";
    case "L": return "fundable_receivable_flag = 1 AND loan_term_months = 1";
    case "M": return "fundable_receivable_flag = 1 AND asset_category = 'Console'";
    case "N": return "fundable_receivable_flag = 1 AND asset_category = 'TV'";
    case "O": return "fundable_receivable_flag = 1 AND for_business = TRUE";
    case "P": return "fundable_receivable_flag = 1 AND for_business = TRUE AND transunion_score < 585";
    case "Q": return "fundable_receivable_flag = 1 AND for_business = TRUE AND transunion_score < 600";
    case "R": return "fundable_receivable_flag = 1 AND for_business = TRUE AND (transunion_score < 600 OR customer_number IN (SELECT customer_number FROM deal_counts WHERE deal_count > 5))";
    case "S": return "fundable_receivable_flag = 1 AND for_business = TRUE AND customer_number IN (SELECT customer_number FROM deal_counts WHERE deal_count > 5)";
    default: return "fundable_receivable_flag = 1";
  }
}

function needsDealCountCTE(covenant: string): boolean {
  return covenant === "R" || covenant === "S";
}

function needsTopVendorCTE(covenant: string): boolean {
  return covenant === "C";
}

export async function queryDrilldown(covenant: string, date: string): Promise<DrilldownResponse> {
  const ctes: string[] = [];

  if (needsTopVendorCTE(covenant)) {
    ctes.push(`
      top_vendor AS (
        SELECT merchant_name
        FROM ${PPR_TABLE}
        WHERE _snapshot_date = @date AND fundable_receivable_flag = 1 AND merchant_name != 'Raylo'
        GROUP BY merchant_name
        ORDER BY SUM(fundable_receivables_balance) DESC
        LIMIT 1
      )
    `);
  }

  if (needsDealCountCTE(covenant)) {
    ctes.push(`
      deal_counts AS (
        SELECT customer_number, COUNT(*) AS deal_count
        FROM ${PPR_TABLE}
        WHERE _snapshot_date = @date AND fundable_receivable_flag = 1 AND for_business = TRUE
        GROUP BY customer_number
      )
    `);
  }

  const ctePrefix = ctes.length > 0 ? `WITH ${ctes.join(",\n")}` : "";
  const filter = getDrilldownFilter(covenant);

  const sql = `
    ${ctePrefix}
    SELECT ${DRILLDOWN_COLUMNS}
    FROM ${PPR_TABLE}
    WHERE _snapshot_date = @date AND ${filter}
    ORDER BY fundable_receivables_balance DESC
  `;

  const rows = await runQuery<Record<string, unknown>>(sql, { date });

  const drilldownRows: DrilldownRow[] = rows.map((r) => ({
    agreement_number: String(r.agreement_number),
    customer_number: String(r.customer_number),
    transunion_score: r.transunion_score != null ? toNumber(r.transunion_score) : null,
    asset_category: String(r.asset_category),
    merchant_name: String(r.merchant_name),
    display_name: String(r.display_name),
    for_business: Boolean(r.for_business),
    fundable_receivables_balance: toNumber(r.fundable_receivables_balance),
    total_bbl: toNumber(r.total_bbl),
    advance_rate: r.advance_rate != null ? toNumber(r.advance_rate) : 0,
  }));

  const totalBalance = drilldownRows.reduce((sum, r) => sum + r.fundable_receivables_balance, 0);

  return {
    covenant,
    date,
    rows: drilldownRows,
    totalCount: drilldownRows.length,
    totalBalance,
  };
}

// ─── 3. Borrowing Base Bridge ──────────────────────────────────────────────────

export async function queryBridge(date1: string, date2: string): Promise<BridgeRow[]> {
  const sql = `
    WITH
      d1 AS (
        SELECT * FROM ${PPR_TABLE} WHERE _snapshot_date = @date1
      ),
      d2 AS (
        SELECT * FROM ${PPR_TABLE} WHERE _snapshot_date = @date2
      ),
      combined AS (
        SELECT
          COALESCE(d2.agreement_number, d1.agreement_number) AS agreement_number,
          COALESCE(d2.agreement_started_date, d1.agreement_started_date) AS agreement_started_date,
          d1.settled_date AS settled_d1, d2.settled_date AS settled_d2,
          COALESCE(d2.principal_net_total_due, 0) AS principal,
          d2.for_business, d2.non_enrolment_exclusion_flag,
          COALESCE(d1.advance_rate, 0) AS ar1, COALESCE(d2.advance_rate, 0) AS ar2,
          COALESCE(d1.borrowing_base_limit_retained_receivables, 0) AS bbl_ret_d1,
          COALESCE(d1.borrowing_base_limit_assetco_receivables, 0) AS bbl_ac_d1,
          COALESCE(d2.borrowing_base_limit_retained_receivables, 0) AS bbl_ret_d2,
          COALESCE(d2.borrowing_base_limit_assetco_receivables, 0) AS bbl_ac_d2,
          COALESCE(d1.borrowing_base_limit_retained_receivables, 0) + COALESCE(d1.borrowing_base_limit_assetco_receivables, 0) AS old_bbl,
          COALESCE(d2.borrowing_base_limit_retained_receivables, 0) + COALESCE(d2.borrowing_base_limit_assetco_receivables, 0) AS new_bbl,
          CASE WHEN d1.agreement_number IS NULL THEN TRUE ELSE FALSE END AS is_new,
          ${BRIDGE_CATEGORY_CASE}
        FROM d2
        FULL OUTER JOIN d1 ON d2.agreement_number = d1.agreement_number
      )

    -- BRIDGE WATERFALL
    SELECT 1 AS sort, 'Opening BBL' AS line,
      ROUND(SUM(bbl_ret_d1), 2) AS retained_bbl, ROUND(SUM(bbl_ac_d1), 2) AS assetco_bbl,
      ROUND(SUM(old_bbl), 2) AS total_bbl, NULL AS cnt, NULL AS avg_bbl
    FROM combined
    UNION ALL
    SELECT 2, '(+) Month N Originations', NULL, NULL, ROUND(SUM(principal), 2), COUNT(*), ROUND(AVG(principal), 2)
    FROM combined WHERE is_new AND agreement_started_date >= @date1
    UNION ALL
    SELECT 3, '(-) Cooling-off Cancellations', NULL, NULL, -ROUND(SUM(principal), 2), COUNT(*), ROUND(AVG(principal), 2)
    FROM combined WHERE bridge_category = 'Cooling-off Cancellation'
    UNION ALL
    SELECT 4, '(-) Other Cancellations', NULL, NULL, ROUND(SUM(new_bbl - old_bbl), 2), COUNT(*), ROUND(AVG(old_bbl), 2)
    FROM combined WHERE bridge_category = 'Other Cancellation'
    UNION ALL
    SELECT 5, '(-) Amortisation Backbook', NULL, NULL, ROUND(SUM(new_bbl - old_bbl), 2), COUNT(*), ROUND(AVG(new_bbl - old_bbl), 2)
    FROM combined WHERE bridge_category = 'Amortisation Backbook'
    UNION ALL
    SELECT 6, '(-) Amortisation Month N Cohort', NULL, NULL, ROUND(SUM(new_bbl - principal), 2), COUNT(*), NULL
    FROM combined WHERE bridge_category = 'Origination - Eligible'
    UNION ALL
    SELECT 7, '(-) Ineligible Originations', NULL, NULL, -ROUND(SUM(principal), 2), COUNT(*), ROUND(AVG(principal), 2)
    FROM combined WHERE bridge_category IN ('Ineligible Origination - SME', 'Ineligible Origination - Other', 'Ineligible Origination - Non-SME Mandatory Enrolment')
    UNION ALL
    SELECT 8, '    SME Ineligible', NULL, NULL, -ROUND(SUM(principal), 2), COUNT(*), NULL
    FROM combined WHERE bridge_category = 'Ineligible Origination - SME'
    UNION ALL
    SELECT 9, '    Other Ineligible', NULL, NULL, -ROUND(SUM(principal), 2), COUNT(*), NULL
    FROM combined WHERE bridge_category IN ('Ineligible Origination - Other', 'Ineligible Origination - Non-SME Mandatory Enrolment')
    UNION ALL
    SELECT 10, '    Non-SME Mandatory Enrolment', NULL, NULL, -ROUND(SUM(principal), 2), COUNT(*), NULL
    FROM combined WHERE bridge_category = 'Ineligible Origination - Non-SME Mandatory Enrolment'
    UNION ALL
    SELECT 11, '(+) Decrease in Ineligibles (cures)', NULL, NULL, ROUND(SUM(new_bbl - old_bbl), 2), COUNT(*), ROUND(AVG(new_bbl), 2)
    FROM combined WHERE bridge_category IN ('Cure', 'Cure - Settled Date Removal')
    UNION ALL
    SELECT 12, '    Cures from settled date removal', NULL, NULL, ROUND(SUM(new_bbl - old_bbl), 2), COUNT(*), NULL
    FROM combined WHERE bridge_category = 'Cure - Settled Date Removal'
    UNION ALL
    SELECT 13, '(-) Increase in Ineligibles', NULL, NULL, ROUND(SUM(new_bbl - old_bbl), 2), COUNT(*), ROUND(AVG(old_bbl), 2)
    FROM combined WHERE bridge_category = 'Increase in Ineligibles'
    UNION ALL
    SELECT 14, '(+) Newly Eligible (Not Month N)', NULL, NULL, ROUND(SUM(new_bbl), 2), COUNT(*), NULL
    FROM combined WHERE bridge_category = 'Newly Eligible'
    UNION ALL
    SELECT 15, 'Closing BBL', ROUND(SUM(bbl_ret_d2), 2), ROUND(SUM(bbl_ac_d2), 2), ROUND(SUM(new_bbl), 2), NULL, NULL
    FROM combined
    -- COUNTS
    UNION ALL SELECT 21, 'Month N Originations', NULL, NULL, NULL, COUNT(*), NULL FROM combined WHERE is_new AND agreement_started_date >= @date1
    UNION ALL SELECT 22, 'Live Book (no settled)', NULL, NULL, NULL, COUNT(*), NULL FROM combined WHERE is_new AND agreement_started_date >= @date1 AND settled_d2 IS NULL
    UNION ALL SELECT 23, 'Total Cancellations', NULL, NULL, NULL, COUNT(*), NULL FROM combined WHERE bridge_category IN ('Cooling-off Cancellation', 'Other Cancellation')
    UNION ALL SELECT 24, 'Cures', NULL, NULL, NULL, COUNT(*), NULL FROM combined WHERE bridge_category IN ('Cure', 'Cure - Settled Date Removal')
    UNION ALL SELECT 25, 'Defaults', NULL, NULL, NULL, COUNT(*), NULL FROM combined WHERE bridge_category = 'Increase in Ineligibles'
    UNION ALL SELECT 26, 'Cooling-off Cancellations', NULL, NULL, NULL, COUNT(*), NULL FROM combined WHERE bridge_category = 'Cooling-off Cancellation'
    -- AVERAGES
    UNION ALL SELECT 31, 'Avg. Origination (BBL)', NULL, NULL, ROUND(AVG(new_bbl), 2), NULL, NULL FROM combined WHERE bridge_category = 'Origination - Eligible'
    UNION ALL SELECT 32, 'Avg. Amortisation (BBL)', NULL, NULL, ROUND(AVG(new_bbl - old_bbl), 2), NULL, NULL FROM combined WHERE bridge_category = 'Amortisation Backbook'
    UNION ALL SELECT 33, 'Avg. Cancellation (BBL)', NULL, NULL, ROUND(AVG(old_bbl), 2), NULL, NULL FROM combined WHERE bridge_category = 'Other Cancellation'
    UNION ALL SELECT 34, 'Avg. Cure (BBL)', NULL, NULL, ROUND(AVG(new_bbl), 2), NULL, NULL FROM combined WHERE bridge_category IN ('Cure', 'Cure - Settled Date Removal')
    UNION ALL SELECT 35, 'Avg. Default (BBL)', NULL, NULL, ROUND(AVG(old_bbl), 2), NULL, NULL FROM combined WHERE bridge_category = 'Increase in Ineligibles'
    UNION ALL SELECT 36, 'Avg. Cooling-off', NULL, NULL, ROUND(AVG(principal), 2), NULL, NULL FROM combined WHERE bridge_category = 'Cooling-off Cancellation'
    UNION ALL SELECT 37, 'Cooling-off %', NULL, NULL, ROUND(SAFE_DIVIDE((SELECT COUNT(*) FROM combined WHERE bridge_category = 'Cooling-off Cancellation'),(SELECT COUNT(*) FROM combined WHERE bridge_category IN ('Cooling-off Cancellation', 'Other Cancellation'))) * 100, 2), NULL, NULL
    ORDER BY sort
  `;

  const rows = await runQuery<Record<string, unknown>>(sql, { date1, date2 });

  return rows.map((r) => ({
    sort: toNumber(r.sort),
    line: String(r.line),
    retained_bbl: r.retained_bbl != null ? toNumber(r.retained_bbl) : null,
    assetco_bbl: r.assetco_bbl != null ? toNumber(r.assetco_bbl) : null,
    total_bbl: r.total_bbl != null ? toNumber(r.total_bbl) : null,
    cnt: r.cnt != null ? toNumber(r.cnt) : null,
    avg_bbl: r.avg_bbl != null ? toNumber(r.avg_bbl) : null,
  }));
}

// ─── 4. Available Dates ────────────────────────────────────────────────────────

export async function queryDates(): Promise<string[]> {
  const sql = `
    SELECT DISTINCT _snapshot_date
    FROM ${COV_TABLE}
    ORDER BY _snapshot_date DESC
    LIMIT 1000
  `;
  const rows = await runQuery<Record<string, unknown>>(sql);
  return rows.map((r) => formatDate(r._snapshot_date));
}

// ─── 5. KPI Agreement Listing ──────────────────────────────────────────────────

const KPI_LISTING_COLUMNS = `
  agreement_number,
  customer_number,
  transunion_score,
  asset_category,
  merchant_name,
  display_name,
  for_business,
  fundable_receivables_balance,
  ROUND(borrowing_base_limit_retained_receivables, 2) AS bbl_retained,
  ROUND(borrowing_base_limit_assetco_receivables, 2) AS bbl_assetco,
  ROUND(borrowing_base_limit_retained_receivables + borrowing_base_limit_assetco_receivables, 2) AS bbl_total,
  ROUND(current_residual_value_net, 2) AS discounted_rv,
  advance_rate
`;

function getKPIFilter(kpiKey: string): string {
  switch (kpiKey) {
    case "total_fundable_opb":       return "fundable_receivable_flag = 1";
    case "bb_limit_retained":        return "fundable_receivable_flag = 1 AND retained_receivable = 1";
    case "bb_limit_assetco":         return "fundable_receivable_flag = 1 AND assetco_receivable = 1";
    case "bb_limit_total":           return "fundable_receivable_flag = 1";
    case "total_discounted_rv":      return "fundable_receivable_flag = 1";
    case "sme_fundable":             return "fundable_receivable_flag = 1 AND for_business = TRUE";
    case "retained_total_ineligible": return "retained_receivable = 1 AND total_ineligible_balance > 0";
    case "assetco_total_ineligible":  return "assetco_receivable = 1 AND total_ineligible_balance > 0";
    case "total_ineligible":          return "total_ineligible_balance > 0";
    default:                          return "fundable_receivable_flag = 1";
  }
}

export async function queryKPIListing(kpiKey: string, date: string): Promise<KPIListingResponse> {
  const filter = getKPIFilter(kpiKey);

  const sql = `
    SELECT ${KPI_LISTING_COLUMNS}
    FROM ${PPR_TABLE}
    WHERE _snapshot_date = @date AND ${filter}
    ORDER BY fundable_receivables_balance DESC
    LIMIT 5000
  `;

  const rows = await runQuery<Record<string, unknown>>(sql, { date });

  const listingRows: KPIListingRow[] = rows.map((r) => ({
    agreement_number: String(r.agreement_number),
    customer_number: String(r.customer_number),
    transunion_score: r.transunion_score != null ? toNumber(r.transunion_score) : null,
    asset_category: String(r.asset_category),
    merchant_name: String(r.merchant_name),
    display_name: String(r.display_name),
    for_business: Boolean(r.for_business),
    fundable_receivables_balance: toNumber(r.fundable_receivables_balance),
    bbl_retained: toNumber(r.bbl_retained),
    bbl_assetco: toNumber(r.bbl_assetco),
    bbl_total: toNumber(r.bbl_total),
    discounted_rv: toNumber(r.discounted_rv),
    advance_rate: toNumber(r.advance_rate),
  }));

  const totalValue = listingRows.reduce((sum, r) => sum + r.bbl_total, 0);

  return {
    kpi: kpiKey,
    date,
    rows: listingRows,
    totalCount: listingRows.length,
    totalValue,
  };
}

// ─── 6. Agreement Timeline ─────────────────────────────────────────────────────

const TIMELINE_COLUMNS = `
  _snapshot_date,
  agreement_number,
  current_funder_name,
  agreement_started_date,
  settled_date,
  principal_net_total_due,
  loan_term_months,
  for_business,
  transunion_score,
  asset_category,
  display_name,
  merchant_name,
  fpc_provider,
  advance_rate,
  fundable_receivable_flag,
  eligible_receivable_flag,
  qualifying_receivable_flag,
  exception_receivable_flag,
  ineligible_flag,
  fundable_receivables_balance,
  ROUND(borrowing_base_limit_retained_receivables, 2) AS bbl_retained,
  ROUND(borrowing_base_limit_assetco_receivables, 2) AS bbl_assetco,
  ROUND(borrowing_base_limit_retained_receivables + borrowing_base_limit_assetco_receivables, 2) AS bbl_total,
  ROUND(current_residual_value_net, 2) AS discounted_rv,
  retained_receivable,
  assetco_receivable,
  is_settled_flag,
  rgl_own_book_perch_flag,
  not_greater_than_2_pia_flag,
  not_defaulted_flag,
  transunion_score_flag,
  raylo_score_flag,
  eligible_equipment_type_flag,
  qualifying_equipment_type_flag,
  mandatory_fpa_notification_flag,
  non_enrolment_exclusion_flag,
  max_original_term_36_flag,
  origination_balance_max_flag,
  not_an_employee_flag,
  non_remediated_nosias_flag,
  deceased_flag,
  eligible_fpc_provider_flag,
  eligible_ltd_company_flag,
  asset_return_flag,
  withdrawn_receivable_flag,
  designated_ineligible_flag
`;

export async function queryAgreementTimeline(
  agreementNumber: string,
  date1: string,
  date2: string
): Promise<AgreementTimelineResponse> {
  const sql = `
    SELECT ${TIMELINE_COLUMNS}
    FROM ${PPR_TABLE}
    WHERE agreement_number = @agreementNumber
      AND _snapshot_date BETWEEN @date1 AND @date2
    ORDER BY _snapshot_date
  `;

  const rows = await runQuery<Record<string, unknown>>(sql, { agreementNumber, date1, date2 });

  const snapshotRows: AgreementSnapshotRow[] = rows.map((r) => ({
    _snapshot_date: formatDate(r._snapshot_date),
    agreement_number: String(r.agreement_number),
    current_funder_name: String(r.current_funder_name ?? ""),
    agreement_started_date: formatDate(r.agreement_started_date),
    settled_date: r.settled_date != null ? formatDate(r.settled_date) : null,
    principal_net_total_due: toNumber(r.principal_net_total_due),
    loan_term_months: toNumber(r.loan_term_months),
    for_business: Boolean(r.for_business),
    transunion_score: r.transunion_score != null ? toNumber(r.transunion_score) : null,
    asset_category: String(r.asset_category ?? ""),
    display_name: String(r.display_name ?? ""),
    merchant_name: String(r.merchant_name ?? ""),
    fpc_provider: String(r.fpc_provider ?? ""),
    advance_rate: toNumber(r.advance_rate),
    fundable_receivable_flag: toNumber(r.fundable_receivable_flag),
    eligible_receivable_flag: toNumber(r.eligible_receivable_flag),
    qualifying_receivable_flag: toNumber(r.qualifying_receivable_flag),
    exception_receivable_flag: toNumber(r.exception_receivable_flag),
    ineligible_flag: toNumber(r.ineligible_flag),
    fundable_receivables_balance: toNumber(r.fundable_receivables_balance),
    bbl_retained: toNumber(r.bbl_retained),
    bbl_assetco: toNumber(r.bbl_assetco),
    bbl_total: toNumber(r.bbl_total),
    discounted_rv: toNumber(r.discounted_rv),
    retained_receivable: toNumber(r.retained_receivable),
    assetco_receivable: toNumber(r.assetco_receivable),
    is_settled_flag: toNumber(r.is_settled_flag),
    rgl_own_book_perch_flag: toNumber(r.rgl_own_book_perch_flag),
    not_greater_than_2_pia_flag: toNumber(r.not_greater_than_2_pia_flag),
    not_defaulted_flag: toNumber(r.not_defaulted_flag),
    transunion_score_flag: toNumber(r.transunion_score_flag),
    raylo_score_flag: toNumber(r.raylo_score_flag),
    eligible_equipment_type_flag: toNumber(r.eligible_equipment_type_flag),
    qualifying_equipment_type_flag: toNumber(r.qualifying_equipment_type_flag),
    mandatory_fpa_notification_flag: toNumber(r.mandatory_fpa_notification_flag),
    non_enrolment_exclusion_flag: toNumber(r.non_enrolment_exclusion_flag),
    max_original_term_36_flag: toNumber(r.max_original_term_36_flag),
    origination_balance_max_flag: toNumber(r.origination_balance_max_flag),
    not_an_employee_flag: toNumber(r.not_an_employee_flag),
    non_remediated_nosias_flag: toNumber(r.non_remediated_nosias_flag),
    deceased_flag: toNumber(r.deceased_flag),
    eligible_fpc_provider_flag: toNumber(r.eligible_fpc_provider_flag),
    eligible_ltd_company_flag: toNumber(r.eligible_ltd_company_flag),
    asset_return_flag: toNumber(r.asset_return_flag),
    withdrawn_receivable_flag: toNumber(r.withdrawn_receivable_flag),
    designated_ineligible_flag: toNumber(r.designated_ineligible_flag),
  }));

  return { rows: snapshotRows };
}

// ─── 7. Data Quality ────────────────────────────────────────────────────────

const DQ_TABLE = "`raylo-production.finance.datatape_data_quality_testing`";

export async function queryDataQuality(
  days: number
): Promise<Record<string, unknown>[]> {
  const sql = `
    SELECT *
    FROM ${DQ_TABLE}
    WHERE _snapshot_date >= DATE_SUB(CURRENT_DATE(), INTERVAL @days DAY)
    ORDER BY _snapshot_date DESC
    LIMIT 500
  `;

  const rows = await runQuery<Record<string, unknown>>(sql, { days });

  return rows.map((r) => {
    const normalized: Record<string, unknown> = {
      _snapshot_date: formatDate(r._snapshot_date),
    };
    for (const [key, val] of Object.entries(r)) {
      if (key === "_snapshot_date") continue;
      normalized[key] = toNumber(val);
    }
    return normalized;
  });
}

// ─── 8. Bridge Drilldown ──────────────────────────────────────────────────────

import { BridgeBucketRow, BridgeDrilldownResponse } from "@/types";

/** Maps waterfall sort numbers to the bridge_category values in the combined CTE */
function getBucketFilter(sort: number): string {
  switch (sort) {
    case 2:  return "bridge_category IN ('Origination - Eligible', 'Ineligible Origination - SME', 'Ineligible Origination - Other', 'Ineligible Origination - Non-SME Mandatory Enrolment', 'Cooling-off Cancellation')";
    case 3:  return "bridge_category = 'Cooling-off Cancellation'";
    case 4:  return "bridge_category = 'Other Cancellation'";
    case 5:  return "bridge_category = 'Amortisation Backbook'";
    case 6:  return "bridge_category = 'Origination - Eligible'";
    case 7:  return "bridge_category IN ('Ineligible Origination - SME', 'Ineligible Origination - Other', 'Ineligible Origination - Non-SME Mandatory Enrolment')";
    case 8:  return "bridge_category = 'Ineligible Origination - SME'";
    case 9:  return "bridge_category IN ('Ineligible Origination - Other', 'Ineligible Origination - Non-SME Mandatory Enrolment')";
    case 10: return "bridge_category = 'Ineligible Origination - Non-SME Mandatory Enrolment'";
    case 11: return "bridge_category IN ('Cure', 'Cure - Settled Date Removal')";
    case 12: return "bridge_category = 'Cure - Settled Date Removal'";
    case 13: return "bridge_category = 'Increase in Ineligibles'";
    case 14: return "bridge_category = 'Newly Eligible'";
    default: return "1=0"; // Opening/Closing — not drillable
  }
}

export async function queryBridgeDrilldown(
  date1: string,
  date2: string,
  sort: number
): Promise<BridgeDrilldownResponse> {
  const bucketFilter = getBucketFilter(sort);

  const sql = `
    WITH
      d1 AS (
        SELECT * FROM ${PPR_TABLE} WHERE _snapshot_date = @date1
      ),
      d2 AS (
        SELECT * FROM ${PPR_TABLE} WHERE _snapshot_date = @date2
      ),
      combined AS (
        SELECT
          COALESCE(d2.agreement_number, d1.agreement_number) AS agreement_number,
          COALESCE(d2.agreement_started_date, d1.agreement_started_date) AS agreement_started_date,
          d1.settled_date AS settled_d1, d2.settled_date AS settled_d2,
          COALESCE(d2.principal_net_total_due, 0) AS principal,
          COALESCE(d2.fundable_receivables_balance, d1.fundable_receivables_balance, 0) AS fundable_receivables_balance,
          ROUND(COALESCE(d2.borrowing_base_limit_retained_receivables, 0), 2) AS bbl_retained,
          ROUND(COALESCE(d2.borrowing_base_limit_assetco_receivables, 0), 2) AS bbl_assetco,
          ROUND(COALESCE(d2.current_residual_value_net, d1.current_residual_value_net, 0), 2) AS discounted_rv,
          COALESCE(d2.retained_receivable, d1.retained_receivable, 0) AS retained_receivable,
          COALESCE(d2.assetco_receivable, d1.assetco_receivable, 0) AS assetco_receivable,
          COALESCE(d2.customer_number, d1.customer_number, '') AS customer_number,
          COALESCE(d2.display_name, d1.display_name, '') AS display_name,
          COALESCE(d2.fpc_provider, d1.fpc_provider, '') AS fpc_provider,
          d2.for_business, d2.non_enrolment_exclusion_flag,
          d2.asset_category, d2.merchant_name, d2.transunion_score,
          COALESCE(d1.advance_rate, 0) AS ar1, COALESCE(d2.advance_rate, 0) AS ar2,
          COALESCE(d1.fundable_receivable_flag, 0) AS d1_fundable_flag,
          COALESCE(d2.fundable_receivable_flag, 0) AS d2_fundable_flag,
          COALESCE(d1.borrowing_base_limit_retained_receivables, 0) + COALESCE(d1.borrowing_base_limit_assetco_receivables, 0) AS old_bbl,
          COALESCE(d2.borrowing_base_limit_retained_receivables, 0) + COALESCE(d2.borrowing_base_limit_assetco_receivables, 0) AS new_bbl,
          CASE WHEN d1.agreement_number IS NULL THEN TRUE ELSE FALSE END AS is_new,
          COALESCE(d2.current_funder_name, d1.current_funder_name) AS current_funder_name,
          COALESCE(d2.loan_term_months, d1.loan_term_months) AS loan_term_months,
          COALESCE(d2.fundable_receivable_flag, d1.fundable_receivable_flag, 0) AS fundable_receivable_flag,
          COALESCE(d2.eligible_receivable_flag, d1.eligible_receivable_flag, 0) AS eligible_receivable_flag,
          COALESCE(d2.exception_receivable_flag, d1.exception_receivable_flag, 0) AS exception_receivable_flag,
          COALESCE(d2.transunion_score_flag, d1.transunion_score_flag, 0) AS transunion_score_flag,
          COALESCE(d2.raylo_score_flag, d1.raylo_score_flag, 0) AS raylo_score_flag,
          COALESCE(d2.not_defaulted_flag, d1.not_defaulted_flag, 0) AS not_defaulted_flag,
          COALESCE(d2.max_original_term_36_flag, d1.max_original_term_36_flag, 0) AS max_original_term_36_flag,
          COALESCE(d2.eligible_equipment_type_flag, d1.eligible_equipment_type_flag, 0) AS eligible_equipment_type_flag,
          COALESCE(d2.is_settled_flag, d1.is_settled_flag, 0) AS is_settled_flag,
          COALESCE(d2.rgl_own_book_perch_flag, d1.rgl_own_book_perch_flag, 0) AS rgl_own_book_perch_flag,
          COALESCE(d2.not_greater_than_2_pia_flag, d1.not_greater_than_2_pia_flag, 0) AS not_greater_than_2_pia_flag,
          COALESCE(d2.qualifying_equipment_type_flag, d1.qualifying_equipment_type_flag, 0) AS qualifying_equipment_type_flag,
          COALESCE(d2.mandatory_fpa_notification_flag, d1.mandatory_fpa_notification_flag, 0) AS mandatory_fpa_notification_flag,
          COALESCE(d2.origination_balance_max_flag, d1.origination_balance_max_flag, 0) AS origination_balance_max_flag,
          COALESCE(d2.not_an_employee_flag, d1.not_an_employee_flag, 0) AS not_an_employee_flag,
          COALESCE(d2.non_remediated_nosias_flag, d1.non_remediated_nosias_flag, 0) AS non_remediated_nosias_flag,
          COALESCE(d2.deceased_flag, d1.deceased_flag, 0) AS deceased_flag,
          COALESCE(d2.eligible_fpc_provider_flag, d1.eligible_fpc_provider_flag, 0) AS eligible_fpc_provider_flag,
          COALESCE(d2.eligible_ltd_company_flag, d1.eligible_ltd_company_flag, 0) AS eligible_ltd_company_flag,
          COALESCE(d2.asset_return_flag, d1.asset_return_flag, 0) AS asset_return_flag,
          COALESCE(d2.withdrawn_receivable_flag, d1.withdrawn_receivable_flag, 0) AS withdrawn_receivable_flag,
          COALESCE(d2.designated_ineligible_flag, d1.designated_ineligible_flag, 0) AS designated_ineligible_flag,
          COALESCE(d2.qualifying_receivable_flag, d1.qualifying_receivable_flag, 0) AS qualifying_receivable_flag,
          COALESCE(d2.ineligible_flag, d1.ineligible_flag, 0) AS ineligible_flag,
          ${BRIDGE_CATEGORY_CASE}
        FROM d2
        FULL OUTER JOIN d1 ON d2.agreement_number = d1.agreement_number
      )
    SELECT
      agreement_number,
      agreement_started_date,
      bridge_category,
      settled_d1, settled_d2,
      ar1, ar2,
      old_bbl, new_bbl,
      d1_fundable_flag, d2_fundable_flag,
      customer_number,
      display_name,
      fpc_provider,
      principal,
      fundable_receivables_balance,
      bbl_retained,
      bbl_assetco,
      discounted_rv,
      retained_receivable,
      assetco_receivable,
      for_business,
      non_enrolment_exclusion_flag,
      asset_category,
      merchant_name,
      current_funder_name,
      loan_term_months,
      transunion_score,
      fundable_receivable_flag,
      eligible_receivable_flag,
      exception_receivable_flag,
      transunion_score_flag,
      raylo_score_flag,
      not_defaulted_flag,
      max_original_term_36_flag,
      eligible_equipment_type_flag,
      is_settled_flag,
      rgl_own_book_perch_flag,
      not_greater_than_2_pia_flag,
      qualifying_equipment_type_flag,
      mandatory_fpa_notification_flag,
      origination_balance_max_flag,
      not_an_employee_flag,
      non_remediated_nosias_flag,
      deceased_flag,
      eligible_fpc_provider_flag,
      eligible_ltd_company_flag,
      asset_return_flag,
      withdrawn_receivable_flag,
      designated_ineligible_flag,
      qualifying_receivable_flag,
      ineligible_flag,
      ROUND(new_bbl - old_bbl, 2) AS bbl_change
    FROM combined
    WHERE ${bucketFilter}
    ORDER BY ABS(new_bbl - old_bbl) DESC
    LIMIT 25000
  `;

  const rows = await runQuery<Record<string, unknown>>(sql, { date1, date2 });

  const bucketRows: BridgeBucketRow[] = rows.map((r) => ({
    agreement_number: String(r.agreement_number),
    agreement_started_date: formatDate(r.agreement_started_date),
    bridge_category: String(r.bridge_category),
    d1_settled_date: r.settled_d1 != null ? formatDate(r.settled_d1) : null,
    d1_advance_rate: toNumber(r.ar1),
    d1_bbl_total: toNumber(r.old_bbl),
    d1_fundable_flag: toNumber(r.d1_fundable_flag),
    d2_settled_date: r.settled_d2 != null ? formatDate(r.settled_d2) : null,
    d2_advance_rate: toNumber(r.ar2),
    d2_bbl_total: toNumber(r.new_bbl),
    d2_fundable_flag: toNumber(r.d2_fundable_flag),
    customer_number: String(r.customer_number ?? ""),
    display_name: String(r.display_name ?? ""),
    fpc_provider: String(r.fpc_provider ?? ""),
    principal: toNumber(r.principal),
    fundable_receivables_balance: toNumber(r.fundable_receivables_balance),
    bbl_retained: toNumber(r.bbl_retained),
    bbl_assetco: toNumber(r.bbl_assetco),
    discounted_rv: toNumber(r.discounted_rv),
    retained_receivable: toNumber(r.retained_receivable),
    assetco_receivable: toNumber(r.assetco_receivable),
    for_business: r.for_business != null ? Boolean(r.for_business) : null,
    non_enrolment_exclusion_flag: toNumber(r.non_enrolment_exclusion_flag),
    asset_category: String(r.asset_category ?? ""),
    merchant_name: String(r.merchant_name ?? ""),
    current_funder_name: String(r.current_funder_name ?? ""),
    loan_term_months: r.loan_term_months != null ? toNumber(r.loan_term_months) : null,
    transunion_score: r.transunion_score != null ? toNumber(r.transunion_score) : null,
    bbl_change: toNumber(r.bbl_change),
    fundable_receivable_flag: toNumber(r.fundable_receivable_flag),
    eligible_receivable_flag: toNumber(r.eligible_receivable_flag),
    exception_receivable_flag: toNumber(r.exception_receivable_flag),
    transunion_score_flag: toNumber(r.transunion_score_flag),
    raylo_score_flag: toNumber(r.raylo_score_flag),
    not_defaulted_flag: toNumber(r.not_defaulted_flag),
    max_original_term_36_flag: toNumber(r.max_original_term_36_flag),
    eligible_equipment_type_flag: toNumber(r.eligible_equipment_type_flag),
    is_settled_flag: toNumber(r.is_settled_flag),
    rgl_own_book_perch_flag: toNumber(r.rgl_own_book_perch_flag),
    not_greater_than_2_pia_flag: toNumber(r.not_greater_than_2_pia_flag),
    qualifying_equipment_type_flag: toNumber(r.qualifying_equipment_type_flag),
    mandatory_fpa_notification_flag: toNumber(r.mandatory_fpa_notification_flag),
    origination_balance_max_flag: toNumber(r.origination_balance_max_flag),
    not_an_employee_flag: toNumber(r.not_an_employee_flag),
    non_remediated_nosias_flag: toNumber(r.non_remediated_nosias_flag),
    deceased_flag: toNumber(r.deceased_flag),
    eligible_fpc_provider_flag: toNumber(r.eligible_fpc_provider_flag),
    eligible_ltd_company_flag: toNumber(r.eligible_ltd_company_flag),
    asset_return_flag: toNumber(r.asset_return_flag),
    withdrawn_receivable_flag: toNumber(r.withdrawn_receivable_flag),
    designated_ineligible_flag: toNumber(r.designated_ineligible_flag),
    qualifying_receivable_flag: toNumber(r.qualifying_receivable_flag),
    ineligible_flag: toNumber(r.ineligible_flag),
  }));

  const totalBblChange = bucketRows.reduce((sum, r) => sum + r.bbl_change, 0);

  return {
    bucket: String(sort),
    date1,
    date2,
    rows: bucketRows,
    totalCount: bucketRows.length,
    totalBblChange: Math.round(totalBblChange * 100) / 100,
  };
}

// ─── 9. Bridge PPR Full Export ────────────────────────────────────────────────

export async function queryBridgePPRExport(
  date1: string,
  date2: string,
  sort: number
): Promise<Record<string, unknown>[]> {
  const bucketFilter = getBucketFilter(sort);

  const sql = `
    WITH
      d1 AS (
        SELECT * FROM ${PPR_TABLE} WHERE _snapshot_date = @date1
      ),
      d2 AS (
        SELECT * FROM ${PPR_TABLE} WHERE _snapshot_date = @date2
      ),
      bridge_categorised AS (
        SELECT
          COALESCE(d2.agreement_number, d1.agreement_number) AS agreement_number,
          ${BRIDGE_CATEGORY_CASE}
        FROM d2
        FULL OUTER JOIN d1 ON d2.agreement_number = d1.agreement_number
      ),
      bridge_numbers AS (
        SELECT agreement_number FROM bridge_categorised WHERE ${bucketFilter}
      )
    SELECT p.*
    FROM ${PPR_TABLE} p
    INNER JOIN bridge_numbers b ON p.agreement_number = b.agreement_number
    WHERE p._snapshot_date = @date2
    ORDER BY p.agreement_number
    LIMIT 25000
  `;

  return runQuery<Record<string, unknown>>(sql, { date1, date2 });
}

// ─── 10. Forecast Decomposition (Honeybear + Quilam BBL) ─────────────────────

import {
  DailyDecompositionRow,
  ForecastTrainingDataResponse,
} from "@/lib/forecast-types";

const HB_TABLE = "`raylo-production.dbt_production.reports_honey_bear_data_tape_snapshot`";

/**
 * Decompose daily BBL movements into originations, amortisation, cancellations,
 * net_ineligibles, and newly_eligible. Trains on Honeybear data tape for component
 * models (rich history) and Quilam PPR for BBL actuals.
 *
 * All queries are READ-ONLY (SELECT only).
 */
export async function queryForecastDecomposition(
  days: number
): Promise<ForecastTrainingDataResponse> {
  // Honeybear component decomposition:
  //   originations = new agreements valued at principal_net_total_due (matches BB Bridge)
  //   amortisation = balance reduction via outstanding_principal_net (actual runoff)
  //   cancellations = settled/left pool valued at outstanding_principal_net
  //   defaults = current_default_status transitions 0→1 (net of cures)
  //   bbl_total = SUM(outstanding_principal_net) for unsettled agreements (book balance)
  // BBL contribution per agreement — cascading logic:
  //   1. Monitor           → PV of remaining payments (discounted at interest rate)
  //   2. loan_term = 1 mo  → monthly_rolling_financed_outstanding_principal_net
  //   3. Otherwise         → outstanding_principal_net (including secondary rental)
  //
  // PV(rate, nper, pmt) = pmt × (1 - (1+rate)^-nper) / rate
  // When rate=0: PV = pmt × nper
  // remaining_months = loan_term_months - months_elapsed_since_origination
  const decompSql = `
    WITH
      -- Pre-compute BBL contribution + valuation type per agreement per snapshot day.
      hb AS (
        SELECT
          _snapshot_date,
          agreement_number,
          agreement_started_date,
          settled_date,
          outstanding_principal_net,
          COALESCE(principal_net_total_due, 0) AS principal_net_total_due,
          current_default_status,
          loan_term_months,
          interest_rate,
          original_residual_value_amount,
          original_principal_interest_installment_net,
          CASE
            WHEN asset_category = 'Monitor' THEN 'monitor'
            WHEN loan_term_months = 1 THEN 'monthly_rolling'
            WHEN loan_term_months = 12 THEN 'standard_12m'
            WHEN loan_term_months = 24 THEN 'standard_24m'
            WHEN loan_term_months = 36 THEN 'standard_36m'
            ELSE 'standard_other'
          END AS valuation_type,
          GREATEST(0,
            CASE
              WHEN asset_category = 'Monitor' THEN
                CASE
                  WHEN COALESCE(interest_rate, 0) > 0 THEN
                    COALESCE(original_principal_interest_installment_net, 0) *
                    (1 - POWER(1 + interest_rate / 100.0 / 12.0,
                      -GREATEST(0, COALESCE(loan_term_months, 0) -
                        DATE_DIFF(DATE_SUB(_snapshot_date, INTERVAL 1 DAY), agreement_started_date, MONTH))
                    )) / (interest_rate / 100.0 / 12.0)
                  ELSE
                    COALESCE(original_principal_interest_installment_net, 0) *
                    GREATEST(0, COALESCE(loan_term_months, 0) -
                      DATE_DIFF(DATE_SUB(_snapshot_date, INTERVAL 1 DAY), agreement_started_date, MONTH))
                END
              WHEN loan_term_months = 1 THEN
                COALESCE(monthly_rolling_financed_outstanding_principal_net, 0)
              ELSE
                COALESCE(outstanding_principal_net, 0)
            END
          ) AS bbl_value
        FROM ${HB_TABLE}
        WHERE _snapshot_date >= DATE_SUB(CURRENT_DATE(), INTERVAL @days DAY)
      ),
      day_pairs AS (
        SELECT DISTINCT _snapshot_date
        FROM hb
        ORDER BY _snapshot_date
      ),
      consecutive AS (
        SELECT
          _snapshot_date AS d2,
          LAG(_snapshot_date) OVER (ORDER BY _snapshot_date) AS d1
        FROM day_pairs
      ),
      paired AS (
        SELECT
          c.d2 AS snapshot_date,
          curr.agreement_number AS curr_agreement,
          prev.agreement_number AS prev_agreement,
          curr.settled_date AS curr_settled,
          prev.settled_date AS prev_settled,
          curr.bbl_value AS curr_bv,
          prev.bbl_value AS prev_bv,
          curr.current_default_status AS curr_default,
          prev.current_default_status AS prev_default,
          curr.valuation_type AS curr_vtype,
          prev.valuation_type AS prev_vtype,
          curr.original_principal_interest_installment_net AS curr_monthly_payment,
          curr.original_residual_value_amount AS curr_rv,
          curr.interest_rate AS curr_yield,
          curr.principal_net_total_due AS curr_pntd,
          curr.agreement_started_date AS curr_started,
          c.d1 AS prev_snapshot_date
        FROM consecutive c
        INNER JOIN hb curr ON curr._snapshot_date = c.d2
        LEFT JOIN hb prev ON prev._snapshot_date = c.d1 AND prev.agreement_number = curr.agreement_number
        WHERE c.d1 IS NOT NULL

        UNION ALL

        SELECT
          c.d2 AS snapshot_date,
          NULL AS curr_agreement,
          prev.agreement_number AS prev_agreement,
          NULL AS curr_settled,
          prev.settled_date AS prev_settled,
          NULL AS curr_bv,
          prev.bbl_value AS prev_bv,
          NULL AS curr_default,
          prev.current_default_status AS prev_default,
          NULL AS curr_vtype,
          prev.valuation_type AS prev_vtype,
          NULL AS curr_monthly_payment,
          NULL AS curr_rv,
          NULL AS curr_yield,
          NULL AS curr_pntd,
          NULL AS curr_started,
          c.d1 AS prev_snapshot_date
        FROM consecutive c
        INNER JOIN hb prev ON prev._snapshot_date = c.d1
        LEFT JOIN hb curr ON curr._snapshot_date = c.d2 AND curr.agreement_number = prev.agreement_number
        WHERE c.d1 IS NOT NULL
          AND curr.agreement_number IS NULL
      ),
      decomp AS (
        SELECT
          snapshot_date,

          -- ── Total originations ──
          -- Valued at principal_net_total_due to match the BB Bridge (same as bridge sort=2 line)
          -- Filter on curr_started >= prev_snapshot_date mirrors the bridge's agreement_started_date >= @date1
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date
                   THEN curr_pntd ELSE 0 END) AS originations,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date) AS origination_count,

          -- ── Originations by term ──
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m'
                   THEN curr_pntd ELSE 0 END) AS originations_12m,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m') AS origination_count_12m,
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m'
                   THEN curr_pntd ELSE 0 END) AS originations_24m,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m') AS origination_count_24m,
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m'
                   THEN curr_pntd ELSE 0 END) AS originations_36m,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m') AS origination_count_36m,
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling'
                   THEN curr_pntd ELSE 0 END) AS originations_monthly_rolling,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling') AS origination_count_monthly_rolling,
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor'
                   THEN curr_pntd ELSE 0 END) AS originations_monitor,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor') AS origination_count_monitor,

          -- Backward compat: standard = 12m + 24m + 36m + other
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype LIKE 'standard%'
                   THEN curr_pntd ELSE 0 END) AS originations_standard,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype LIKE 'standard%') AS origination_count_standard,
          -- Legacy secondary (always 0 in new model)
          CAST(0 AS FLOAT64) AS originations_secondary,
          CAST(0 AS INT64) AS origination_count_secondary,

          -- ── Per-term origination metrics (weighted averages for new agreements) ──
          -- AOV per term (at principal_net_total_due, matching bridge)
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m'
                   THEN curr_pntd END) AS aov_12m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m'
                   THEN curr_pntd END) AS aov_24m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m'
                   THEN curr_pntd END) AS aov_36m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling'
                   THEN curr_pntd END) AS aov_mr,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor'
                   THEN curr_pntd END) AS aov_mon,
          -- Monthly payment per term
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m'
                   THEN curr_monthly_payment END) AS mp_12m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m'
                   THEN curr_monthly_payment END) AS mp_24m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m'
                   THEN curr_monthly_payment END) AS mp_36m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling'
                   THEN curr_monthly_payment END) AS mp_mr,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor'
                   THEN curr_monthly_payment END) AS mp_mon,
          -- Device RV per term
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m'
                   THEN curr_rv END) AS rv_12m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m'
                   THEN curr_rv END) AS rv_24m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m'
                   THEN curr_rv END) AS rv_36m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling'
                   THEN curr_rv END) AS rv_mr,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor'
                   THEN curr_rv END) AS rv_mon,
          -- Yield per term
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m'
                   THEN curr_yield END) AS yield_12m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m'
                   THEN curr_yield END) AS yield_24m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m'
                   THEN curr_yield END) AS yield_36m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling'
                   THEN curr_yield END) AS yield_mr,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor'
                   THEN curr_yield END) AS yield_mon,

          -- ── Total amortisation ──
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_default = 0 AND curr_default = 0
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation,
          -- ── Amortisation by term ──
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_default = 0 AND curr_default = 0 AND COALESCE(curr_vtype, prev_vtype) = 'standard_12m'
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation_12m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_default = 0 AND curr_default = 0 AND COALESCE(curr_vtype, prev_vtype) = 'standard_24m'
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation_24m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_default = 0 AND curr_default = 0 AND COALESCE(curr_vtype, prev_vtype) = 'standard_36m'
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation_36m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_default = 0 AND curr_default = 0 AND COALESCE(curr_vtype, prev_vtype) = 'monthly_rolling'
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation_monthly_rolling,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_default = 0 AND curr_default = 0 AND COALESCE(curr_vtype, prev_vtype) = 'monitor'
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation_monitor,

          -- ── Total cancellations ──
          SUM(CASE
                WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL
                  THEN prev_bv
                WHEN prev_agreement IS NOT NULL AND curr_agreement IS NULL
                  THEN prev_bv
                ELSE 0
              END) AS cancellations,
          COUNTIF(
            (prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
            OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL)
          ) AS cancellation_count,
          -- ── Cancellations by term ──
          SUM(CASE WHEN ((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_12m'
                   THEN COALESCE(prev_bv, 0) ELSE 0 END) AS cancellations_12m,
          COUNTIF(((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_12m') AS cancellation_count_12m,
          SUM(CASE WHEN ((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_24m'
                   THEN COALESCE(prev_bv, 0) ELSE 0 END) AS cancellations_24m,
          COUNTIF(((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_24m') AS cancellation_count_24m,
          SUM(CASE WHEN ((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_36m'
                   THEN COALESCE(prev_bv, 0) ELSE 0 END) AS cancellations_36m,
          COUNTIF(((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_36m') AS cancellation_count_36m,
          SUM(CASE WHEN ((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'monthly_rolling'
                   THEN COALESCE(prev_bv, 0) ELSE 0 END) AS cancellations_monthly_rolling,
          COUNTIF(((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'monthly_rolling') AS cancellation_count_monthly_rolling,
          SUM(CASE WHEN ((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'monitor'
                   THEN COALESCE(prev_bv, 0) ELSE 0 END) AS cancellations_monitor,
          COUNTIF(((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'monitor') AS cancellation_count_monitor,

          -- ── Total defaults (net) ──
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                   THEN curr_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                     THEN curr_bv ELSE 0 END) AS defaults,
          COUNTIF(prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1)
          - COUNTIF(prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0) AS default_count,
          -- ── Defaults by term ──
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_12m' THEN curr_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                      AND COALESCE(curr_vtype, prev_vtype) = 'standard_12m' THEN curr_bv ELSE 0 END) AS defaults_12m,
          COUNTIF(prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                  AND COALESCE(curr_vtype, prev_vtype) = 'standard_12m')
          - COUNTIF(prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_12m') AS default_count_12m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_24m' THEN curr_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                      AND COALESCE(curr_vtype, prev_vtype) = 'standard_24m' THEN curr_bv ELSE 0 END) AS defaults_24m,
          COUNTIF(prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                  AND COALESCE(curr_vtype, prev_vtype) = 'standard_24m')
          - COUNTIF(prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_24m') AS default_count_24m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_36m' THEN curr_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                      AND COALESCE(curr_vtype, prev_vtype) = 'standard_36m' THEN curr_bv ELSE 0 END) AS defaults_36m,
          COUNTIF(prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                  AND COALESCE(curr_vtype, prev_vtype) = 'standard_36m')
          - COUNTIF(prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_36m') AS default_count_36m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                    AND COALESCE(curr_vtype, prev_vtype) = 'monthly_rolling' THEN curr_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                      AND COALESCE(curr_vtype, prev_vtype) = 'monthly_rolling' THEN curr_bv ELSE 0 END) AS defaults_monthly_rolling,
          COUNTIF(prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                  AND COALESCE(curr_vtype, prev_vtype) = 'monthly_rolling')
          - COUNTIF(prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                    AND COALESCE(curr_vtype, prev_vtype) = 'monthly_rolling') AS default_count_monthly_rolling,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                    AND COALESCE(curr_vtype, prev_vtype) = 'monitor' THEN curr_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                      AND COALESCE(curr_vtype, prev_vtype) = 'monitor' THEN curr_bv ELSE 0 END) AS defaults_monitor,
          COUNTIF(prev_agreement IS NOT NULL AND prev_default = 0 AND curr_default = 1
                  AND COALESCE(curr_vtype, prev_vtype) = 'monitor')
          - COUNTIF(prev_agreement IS NOT NULL AND prev_default = 1 AND curr_default = 0
                    AND COALESCE(curr_vtype, prev_vtype) = 'monitor') AS default_count_monitor,

          -- ── Total BBL ──
          SUM(CASE WHEN curr_agreement IS NOT NULL AND curr_settled IS NULL THEN curr_bv ELSE 0 END) AS bbl_total
        FROM paired
        GROUP BY snapshot_date
      )
    SELECT
      FORMAT_DATE('%Y-%m-%d', d.snapshot_date) AS snapshot_date,
      d.bbl_total,
      -- Originations
      d.originations, d.origination_count,
      d.originations_12m, d.origination_count_12m,
      d.originations_24m, d.origination_count_24m,
      d.originations_36m, d.origination_count_36m,
      d.originations_monthly_rolling, d.origination_count_monthly_rolling,
      d.originations_monitor, d.origination_count_monitor,
      d.originations_standard, d.origination_count_standard,
      d.originations_secondary, d.origination_count_secondary,
      -- Amortisation
      d.amortisation,
      d.amortisation_12m, d.amortisation_24m, d.amortisation_36m,
      d.amortisation_monthly_rolling, d.amortisation_monitor,
      -- Cancellations
      d.cancellations, d.cancellation_count,
      d.cancellations_12m, d.cancellation_count_12m,
      d.cancellations_24m, d.cancellation_count_24m,
      d.cancellations_36m, d.cancellation_count_36m,
      d.cancellations_monthly_rolling, d.cancellation_count_monthly_rolling,
      d.cancellations_monitor, d.cancellation_count_monitor,
      -- Defaults (net of cures — negative means cures > new defaults, a BBL inflow)
      d.defaults, d.default_count,
      d.defaults_12m, d.default_count_12m,
      d.defaults_24m, d.default_count_24m,
      d.defaults_36m, d.default_count_36m,
      d.defaults_monthly_rolling, d.default_count_monthly_rolling,
      d.defaults_monitor, d.default_count_monitor,
      -- Per-term origination metrics
      d.aov_12m, d.aov_24m, d.aov_36m, d.aov_mr, d.aov_mon,
      d.mp_12m, d.mp_24m, d.mp_36m, d.mp_mr, d.mp_mon,
      d.rv_12m, d.rv_24m, d.rv_36m, d.rv_mr, d.rv_mon,
      d.yield_12m, d.yield_24m, d.yield_36m, d.yield_mr, d.yield_mon,
      -- Calendar
      EXTRACT(DAYOFWEEK FROM DATE_SUB(d.snapshot_date, INTERVAL 1 DAY)) IN (1, 7) AS is_weekend,
      EXTRACT(DAYOFWEEK FROM DATE_SUB(d.snapshot_date, INTERVAL 1 DAY)) - 1 AS day_of_week
    FROM decomp d
    ORDER BY d.snapshot_date
  `;

  // Use a higher bytes billed limit for the self-join decomposition query
  const bq = getBQClient();
  const [rows] = await bq.query({
    query: decompSql,
    params: { days },
    location: LOCATION,
    maximumBytesBilled: "20000000000", // 20 GB for self-join (includes principal_net_total_due)
  });

  const decomposed: DailyDecompositionRow[] = (rows as Record<string, unknown>[])
    .map((r) => ({
      snapshot_date: String(r.snapshot_date),
      bbl_total: toNumber(r.bbl_total),

      // Originations
      originations: toNumber(r.originations),
      originations_12m: toNumber(r.originations_12m),
      originations_24m: toNumber(r.originations_24m),
      originations_36m: toNumber(r.originations_36m),
      originations_monthly_rolling: toNumber(r.originations_monthly_rolling),
      originations_monitor: toNumber(r.originations_monitor),
      originations_standard: toNumber(r.originations_standard),
      originations_secondary: toNumber(r.originations_secondary),

      // Amortisation
      amortisation: toNumber(r.amortisation),
      amortisation_12m: toNumber(r.amortisation_12m),
      amortisation_24m: toNumber(r.amortisation_24m),
      amortisation_36m: toNumber(r.amortisation_36m),
      amortisation_monthly_rolling: toNumber(r.amortisation_monthly_rolling),
      amortisation_monitor: toNumber(r.amortisation_monitor),

      // Cancellations
      cancellations: toNumber(r.cancellations),
      cancellations_12m: toNumber(r.cancellations_12m),
      cancellations_24m: toNumber(r.cancellations_24m),
      cancellations_36m: toNumber(r.cancellations_36m),
      cancellations_monthly_rolling: toNumber(r.cancellations_monthly_rolling),
      cancellations_monitor: toNumber(r.cancellations_monitor),

      // Defaults
      defaults: toNumber(r.defaults),
      defaults_12m: toNumber(r.defaults_12m),
      defaults_24m: toNumber(r.defaults_24m),
      defaults_36m: toNumber(r.defaults_36m),
      defaults_monthly_rolling: toNumber(r.defaults_monthly_rolling),
      defaults_monitor: toNumber(r.defaults_monitor),

      // Calendar
      is_weekend: Boolean(r.is_weekend),
      day_of_week: toNumber(r.day_of_week),

      // Origination counts
      origination_count: toNumber(r.origination_count),
      origination_count_12m: toNumber(r.origination_count_12m),
      origination_count_24m: toNumber(r.origination_count_24m),
      origination_count_36m: toNumber(r.origination_count_36m),
      origination_count_monthly_rolling: toNumber(r.origination_count_monthly_rolling),
      origination_count_monitor: toNumber(r.origination_count_monitor),
      origination_count_standard: toNumber(r.origination_count_standard),
      origination_count_secondary: toNumber(r.origination_count_secondary),

      // Cancellation counts
      cancellation_count: toNumber(r.cancellation_count),
      cancellation_count_12m: toNumber(r.cancellation_count_12m),
      cancellation_count_24m: toNumber(r.cancellation_count_24m),
      cancellation_count_36m: toNumber(r.cancellation_count_36m),
      cancellation_count_monthly_rolling: toNumber(r.cancellation_count_monthly_rolling),
      cancellation_count_monitor: toNumber(r.cancellation_count_monitor),

      // Default counts
      default_count: toNumber(r.default_count),
      default_count_12m: toNumber(r.default_count_12m),
      default_count_24m: toNumber(r.default_count_24m),
      default_count_36m: toNumber(r.default_count_36m),
      default_count_monthly_rolling: toNumber(r.default_count_monthly_rolling),
      default_count_monitor: toNumber(r.default_count_monitor),

      // Per-term origination metrics
      term_metrics_12m: {
        aov: toNumber(r.aov_12m), monthly_payment: toNumber(r.mp_12m),
        device_rv: toNumber(r.rv_12m), yield_pct: toNumber(r.yield_12m),
      },
      term_metrics_24m: {
        aov: toNumber(r.aov_24m), monthly_payment: toNumber(r.mp_24m),
        device_rv: toNumber(r.rv_24m), yield_pct: toNumber(r.yield_24m),
      },
      term_metrics_36m: {
        aov: toNumber(r.aov_36m), monthly_payment: toNumber(r.mp_36m),
        device_rv: toNumber(r.rv_36m), yield_pct: toNumber(r.yield_36m),
      },
      term_metrics_monthly_rolling: {
        aov: toNumber(r.aov_mr), monthly_payment: toNumber(r.mp_mr),
        device_rv: toNumber(r.rv_mr), yield_pct: toNumber(r.yield_mr),
      },
      term_metrics_monitor: {
        aov: toNumber(r.aov_mon), monthly_payment: toNumber(r.mp_mon),
        device_rv: toNumber(r.rv_mon), yield_pct: toNumber(r.yield_mon),
      },
    }));

  return {
    rows: decomposed,
    latestDate: decomposed.length > 0 ? decomposed[decomposed.length - 1].snapshot_date : "",
  };
}

/**
 * Fetch Quilam PPR daily BBL totals — used as the "actual" line on the forecast
 * chart and as the starting point for the Monte Carlo roll-forward.
 */
export async function queryQuilamBBLHistory(): Promise<{ date: string; bbl: number }[]> {
  const sql = `
    SELECT
      FORMAT_DATE('%Y-%m-%d', _snapshot_date) AS snapshot_date,
      ROUND(SUM(borrowing_base_limit_retained_receivables + borrowing_base_limit_assetco_receivables), 2) AS bbl_total
    FROM ${PPR_TABLE}
    WHERE fundable_receivable_flag = 1
    GROUP BY _snapshot_date
    ORDER BY _snapshot_date
    LIMIT 500
  `;

  const rows = await runQuery<Record<string, unknown>>(sql);

  return rows.map((r) => ({
    date: String(r.snapshot_date),
    bbl: toNumber(r.bbl_total),
  }));
}

/**
 * Quilam-specific daily decomposition from PPR table.
 * Uses the same bridge classification logic (advance_rate for eligibility,
 * settled_date for cancellations) so values reconcile with the BB Bridge.
 */
export async function queryQuilamDecomposition(days: number = 500): Promise<ForecastTrainingDataResponse> {
  const sql = `
    WITH
      ppr AS (
        SELECT
          _snapshot_date,
          agreement_number,
          agreement_started_date,
          settled_date,
          loan_term_months,
          asset_category,
          COALESCE(advance_rate, 0) AS advance_rate,
          COALESCE(principal_net_total_due, 0) AS principal,
          COALESCE(original_principal_interest_installment_net, 0) AS monthly_payment,
          COALESCE(original_residual_value_amount, 0) AS device_rv,
          COALESCE(interest_rate, 0) AS yield_pct,
          CASE
            WHEN asset_category = 'Monitor' THEN 'monitor'
            WHEN loan_term_months = 1 THEN 'monthly_rolling'
            WHEN loan_term_months = 12 THEN 'standard_12m'
            WHEN loan_term_months = 24 THEN 'standard_24m'
            WHEN loan_term_months = 36 THEN 'standard_36m'
            ELSE 'standard_other'
          END AS vtype,
          COALESCE(borrowing_base_limit_retained_receivables, 0)
            + COALESCE(borrowing_base_limit_assetco_receivables, 0) AS bbl_value
        FROM ${PPR_TABLE}
        WHERE _snapshot_date >= DATE_SUB(CURRENT_DATE(), INTERVAL @days DAY)
      ),
      day_pairs AS (
        SELECT DISTINCT _snapshot_date FROM ppr ORDER BY _snapshot_date
      ),
      consecutive AS (
        SELECT
          _snapshot_date AS d2,
          LAG(_snapshot_date) OVER (ORDER BY _snapshot_date) AS d1
        FROM day_pairs
      ),
      paired AS (
        SELECT
          c.d2 AS snapshot_date,
          curr.agreement_number AS curr_agreement,
          prev.agreement_number AS prev_agreement,
          curr.settled_date AS curr_settled,
          prev.settled_date AS prev_settled,
          curr.bbl_value AS curr_bv,
          prev.bbl_value AS prev_bv,
          curr.advance_rate AS curr_ar,
          prev.advance_rate AS prev_ar,
          curr.vtype AS curr_vtype,
          prev.vtype AS prev_vtype,
          curr.principal AS curr_principal,
          curr.monthly_payment AS curr_monthly_payment,
          curr.device_rv AS curr_rv,
          curr.yield_pct AS curr_yield,
          curr.agreement_started_date AS curr_started,
          c.d1 AS prev_snapshot_date
        FROM consecutive c
        INNER JOIN ppr curr ON curr._snapshot_date = c.d2
        LEFT JOIN ppr prev ON prev._snapshot_date = c.d1 AND prev.agreement_number = curr.agreement_number
        WHERE c.d1 IS NOT NULL

        UNION ALL

        SELECT
          c.d2 AS snapshot_date,
          NULL AS curr_agreement,
          prev.agreement_number AS prev_agreement,
          NULL AS curr_settled,
          prev.settled_date AS prev_settled,
          NULL AS curr_bv,
          prev.bbl_value AS prev_bv,
          NULL AS curr_ar,
          prev.advance_rate AS prev_ar,
          NULL AS curr_vtype,
          prev.vtype AS prev_vtype,
          NULL AS curr_principal,
          NULL AS curr_monthly_payment,
          NULL AS curr_rv,
          NULL AS curr_yield,
          NULL AS curr_started,
          c.d1 AS prev_snapshot_date
        FROM consecutive c
        INNER JOIN ppr prev ON prev._snapshot_date = c.d1
        LEFT JOIN ppr curr ON curr._snapshot_date = c.d2 AND curr.agreement_number = prev.agreement_number
        WHERE c.d1 IS NOT NULL AND curr.agreement_number IS NULL
      ),
      decomp AS (
        SELECT
          snapshot_date,
          -- Originations: new agreements valued at principal_net_total_due (matches BB Bridge)
          -- Filter on curr_started >= prev_snapshot_date mirrors the bridge's agreement_started_date >= @date1
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date
                   THEN curr_principal ELSE 0 END) AS originations,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date) AS origination_count,
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m'
                   THEN curr_principal ELSE 0 END) AS originations_12m,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m') AS origination_count_12m,
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m'
                   THEN curr_principal ELSE 0 END) AS originations_24m,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m') AS origination_count_24m,
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m'
                   THEN curr_principal ELSE 0 END) AS originations_36m,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m') AS origination_count_36m,
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling'
                   THEN curr_principal ELSE 0 END) AS originations_monthly_rolling,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling') AS origination_count_monthly_rolling,
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor'
                   THEN curr_principal ELSE 0 END) AS originations_monitor,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor') AS origination_count_monitor,
          SUM(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype LIKE 'standard%'
                   THEN curr_principal ELSE 0 END) AS originations_standard,
          COUNTIF(prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype LIKE 'standard%') AS origination_count_standard,
          CAST(0 AS FLOAT64) AS originations_secondary,
          CAST(0 AS INT64) AS origination_count_secondary,

          -- AOV / metrics per term (at principal_net_total_due, matching bridge)
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m' THEN curr_principal END) AS aov_12m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m' THEN curr_principal END) AS aov_24m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m' THEN curr_principal END) AS aov_36m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_vtype = 'monthly_rolling' THEN curr_principal END) AS aov_mr,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor' THEN curr_principal END) AS aov_mon,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m' THEN curr_monthly_payment END) AS mp_12m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m' THEN curr_monthly_payment END) AS mp_24m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m' THEN curr_monthly_payment END) AS mp_36m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling' THEN curr_monthly_payment END) AS mp_mr,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor' THEN curr_monthly_payment END) AS mp_mon,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m' THEN curr_rv END) AS rv_12m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m' THEN curr_rv END) AS rv_24m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m' THEN curr_rv END) AS rv_36m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling' THEN curr_rv END) AS rv_mr,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor' THEN curr_rv END) AS rv_mon,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_12m' THEN curr_yield END) AS yield_12m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_24m' THEN curr_yield END) AS yield_24m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'standard_36m' THEN curr_yield END) AS yield_36m,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monthly_rolling' THEN curr_yield END) AS yield_mr,
          AVG(CASE WHEN prev_agreement IS NULL AND curr_settled IS NULL AND curr_started >= prev_snapshot_date AND curr_vtype = 'monitor' THEN curr_yield END) AS yield_mon,

          -- Amortisation: continuing, eligible, BBL decreased
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_ar = 1 AND curr_ar = 1
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_ar = 1 AND curr_ar = 1 AND COALESCE(curr_vtype, prev_vtype) = 'standard_12m'
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation_12m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_ar = 1 AND curr_ar = 1 AND COALESCE(curr_vtype, prev_vtype) = 'standard_24m'
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation_24m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_ar = 1 AND curr_ar = 1 AND COALESCE(curr_vtype, prev_vtype) = 'standard_36m'
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation_36m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_ar = 1 AND curr_ar = 1 AND COALESCE(curr_vtype, prev_vtype) = 'monthly_rolling'
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation_monthly_rolling,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NULL
                    AND prev_ar = 1 AND curr_ar = 1 AND COALESCE(curr_vtype, prev_vtype) = 'monitor'
                   THEN GREATEST(0, prev_bv - curr_bv) ELSE 0 END) AS amortisation_monitor,

          -- Cancellations: settled or disappeared
          SUM(CASE
                WHEN prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL THEN prev_bv
                WHEN prev_agreement IS NOT NULL AND curr_agreement IS NULL THEN prev_bv
                ELSE 0
              END) AS cancellations,
          COUNTIF(
            (prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
            OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL)
          ) AS cancellation_count,
          SUM(CASE WHEN ((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_12m'
                   THEN COALESCE(prev_bv, 0) ELSE 0 END) AS cancellations_12m,
          COUNTIF(((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_12m') AS cancellation_count_12m,
          SUM(CASE WHEN ((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_24m'
                   THEN COALESCE(prev_bv, 0) ELSE 0 END) AS cancellations_24m,
          COUNTIF(((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_24m') AS cancellation_count_24m,
          SUM(CASE WHEN ((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_36m'
                   THEN COALESCE(prev_bv, 0) ELSE 0 END) AS cancellations_36m,
          COUNTIF(((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'standard_36m') AS cancellation_count_36m,
          SUM(CASE WHEN ((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'monthly_rolling'
                   THEN COALESCE(prev_bv, 0) ELSE 0 END) AS cancellations_monthly_rolling,
          COUNTIF(((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'monthly_rolling') AS cancellation_count_monthly_rolling,
          SUM(CASE WHEN ((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'monitor'
                   THEN COALESCE(prev_bv, 0) ELSE 0 END) AS cancellations_monitor,
          COUNTIF(((prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
                    OR (prev_agreement IS NOT NULL AND curr_agreement IS NULL))
                    AND COALESCE(prev_vtype, curr_vtype) = 'monitor') AS cancellation_count_monitor,

          -- Defaults: advance_rate decreased (became ineligible), net of cures
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                   THEN prev_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                     THEN curr_bv ELSE 0 END) AS defaults,
          COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0)
          - COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1) AS default_count,
          -- Defaults by term
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_12m' THEN prev_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                      AND COALESCE(curr_vtype, prev_vtype) = 'standard_12m' THEN curr_bv ELSE 0 END) AS defaults_12m,
          COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                  AND COALESCE(curr_vtype, prev_vtype) = 'standard_12m')
          - COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_12m') AS default_count_12m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_24m' THEN prev_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                      AND COALESCE(curr_vtype, prev_vtype) = 'standard_24m' THEN curr_bv ELSE 0 END) AS defaults_24m,
          COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                  AND COALESCE(curr_vtype, prev_vtype) = 'standard_24m')
          - COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_24m') AS default_count_24m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_36m' THEN prev_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                      AND COALESCE(curr_vtype, prev_vtype) = 'standard_36m' THEN curr_bv ELSE 0 END) AS defaults_36m,
          COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                  AND COALESCE(curr_vtype, prev_vtype) = 'standard_36m')
          - COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                    AND COALESCE(curr_vtype, prev_vtype) = 'standard_36m') AS default_count_36m,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                    AND COALESCE(curr_vtype, prev_vtype) = 'monthly_rolling' THEN prev_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                      AND COALESCE(curr_vtype, prev_vtype) = 'monthly_rolling' THEN curr_bv ELSE 0 END) AS defaults_monthly_rolling,
          COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                  AND COALESCE(curr_vtype, prev_vtype) = 'monthly_rolling')
          - COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                    AND COALESCE(curr_vtype, prev_vtype) = 'monthly_rolling') AS default_count_monthly_rolling,
          SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                    AND COALESCE(curr_vtype, prev_vtype) = 'monitor' THEN prev_bv ELSE 0 END)
          - SUM(CASE WHEN prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                      AND COALESCE(curr_vtype, prev_vtype) = 'monitor' THEN curr_bv ELSE 0 END) AS defaults_monitor,
          COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 1 AND curr_ar = 0
                  AND COALESCE(curr_vtype, prev_vtype) = 'monitor')
          - COUNTIF(prev_agreement IS NOT NULL AND prev_ar = 0 AND curr_ar = 1
                    AND COALESCE(curr_vtype, prev_vtype) = 'monitor') AS default_count_monitor,

          -- BBL total (eligible agreements only)
          SUM(CASE WHEN curr_agreement IS NOT NULL AND curr_settled IS NULL AND curr_ar = 1
                   THEN curr_bv ELSE 0 END) AS bbl_total
        FROM paired
        GROUP BY snapshot_date
      )
    SELECT
      FORMAT_DATE('%Y-%m-%d', d.snapshot_date) AS snapshot_date,
      d.bbl_total,
      d.originations, d.origination_count,
      d.originations_12m, d.origination_count_12m,
      d.originations_24m, d.origination_count_24m,
      d.originations_36m, d.origination_count_36m,
      d.originations_monthly_rolling, d.origination_count_monthly_rolling,
      d.originations_monitor, d.origination_count_monitor,
      d.originations_standard, d.origination_count_standard,
      d.originations_secondary, d.origination_count_secondary,
      d.amortisation,
      d.amortisation_12m, d.amortisation_24m, d.amortisation_36m,
      d.amortisation_monthly_rolling, d.amortisation_monitor,
      d.cancellations, d.cancellation_count,
      d.cancellations_12m, d.cancellation_count_12m,
      d.cancellations_24m, d.cancellation_count_24m,
      d.cancellations_36m, d.cancellation_count_36m,
      d.cancellations_monthly_rolling, d.cancellation_count_monthly_rolling,
      d.cancellations_monitor, d.cancellation_count_monitor,
      d.defaults, d.default_count,
      d.defaults_12m, d.default_count_12m,
      d.defaults_24m, d.default_count_24m,
      d.defaults_36m, d.default_count_36m,
      d.defaults_monthly_rolling, d.default_count_monthly_rolling,
      d.defaults_monitor, d.default_count_monitor,
      d.aov_12m, d.aov_24m, d.aov_36m, d.aov_mr, d.aov_mon,
      d.mp_12m, d.mp_24m, d.mp_36m, d.mp_mr, d.mp_mon,
      d.rv_12m, d.rv_24m, d.rv_36m, d.rv_mr, d.rv_mon,
      d.yield_12m, d.yield_24m, d.yield_36m, d.yield_mr, d.yield_mon,
      EXTRACT(DAYOFWEEK FROM DATE_SUB(d.snapshot_date, INTERVAL 1 DAY)) IN (1, 7) AS is_weekend,
      EXTRACT(DAYOFWEEK FROM DATE_SUB(d.snapshot_date, INTERVAL 1 DAY)) - 1 AS day_of_week
    FROM decomp d
    ORDER BY d.snapshot_date
    LIMIT 500
  `;

  const bq = getBQClient();
  const [rows] = await bq.query({
    query: sql,
    params: { days },
    location: LOCATION,
    maximumBytesBilled: "10000000000",
  });

  const decomposed: DailyDecompositionRow[] = (rows as Record<string, unknown>[])
    .map((r) => ({
      snapshot_date: String(r.snapshot_date),
      bbl_total: toNumber(r.bbl_total),
      originations: toNumber(r.originations),
      originations_12m: toNumber(r.originations_12m),
      originations_24m: toNumber(r.originations_24m),
      originations_36m: toNumber(r.originations_36m),
      originations_monthly_rolling: toNumber(r.originations_monthly_rolling),
      originations_monitor: toNumber(r.originations_monitor),
      originations_standard: toNumber(r.originations_standard),
      originations_secondary: toNumber(r.originations_secondary),
      amortisation: toNumber(r.amortisation),
      amortisation_12m: toNumber(r.amortisation_12m),
      amortisation_24m: toNumber(r.amortisation_24m),
      amortisation_36m: toNumber(r.amortisation_36m),
      amortisation_monthly_rolling: toNumber(r.amortisation_monthly_rolling),
      amortisation_monitor: toNumber(r.amortisation_monitor),
      cancellations: toNumber(r.cancellations),
      cancellations_12m: toNumber(r.cancellations_12m),
      cancellations_24m: toNumber(r.cancellations_24m),
      cancellations_36m: toNumber(r.cancellations_36m),
      cancellations_monthly_rolling: toNumber(r.cancellations_monthly_rolling),
      cancellations_monitor: toNumber(r.cancellations_monitor),
      defaults: toNumber(r.defaults),
      defaults_12m: toNumber(r.defaults_12m),
      defaults_24m: toNumber(r.defaults_24m),
      defaults_36m: toNumber(r.defaults_36m),
      defaults_monthly_rolling: toNumber(r.defaults_monthly_rolling),
      defaults_monitor: toNumber(r.defaults_monitor),
      is_weekend: Boolean(r.is_weekend),
      day_of_week: toNumber(r.day_of_week),
      origination_count: toNumber(r.origination_count),
      origination_count_12m: toNumber(r.origination_count_12m),
      origination_count_24m: toNumber(r.origination_count_24m),
      origination_count_36m: toNumber(r.origination_count_36m),
      origination_count_monthly_rolling: toNumber(r.origination_count_monthly_rolling),
      origination_count_monitor: toNumber(r.origination_count_monitor),
      origination_count_standard: toNumber(r.origination_count_standard),
      origination_count_secondary: toNumber(r.origination_count_secondary),
      cancellation_count: toNumber(r.cancellation_count),
      cancellation_count_12m: toNumber(r.cancellation_count_12m),
      cancellation_count_24m: toNumber(r.cancellation_count_24m),
      cancellation_count_36m: toNumber(r.cancellation_count_36m),
      cancellation_count_monthly_rolling: toNumber(r.cancellation_count_monthly_rolling),
      cancellation_count_monitor: toNumber(r.cancellation_count_monitor),
      default_count: toNumber(r.default_count),
      default_count_12m: toNumber(r.default_count_12m),
      default_count_24m: toNumber(r.default_count_24m),
      default_count_36m: toNumber(r.default_count_36m),
      default_count_monthly_rolling: toNumber(r.default_count_monthly_rolling),
      default_count_monitor: toNumber(r.default_count_monitor),
      term_metrics_12m: {
        aov: toNumber(r.aov_12m), monthly_payment: toNumber(r.mp_12m),
        device_rv: toNumber(r.rv_12m), yield_pct: toNumber(r.yield_12m),
      },
      term_metrics_24m: {
        aov: toNumber(r.aov_24m), monthly_payment: toNumber(r.mp_24m),
        device_rv: toNumber(r.rv_24m), yield_pct: toNumber(r.yield_24m),
      },
      term_metrics_36m: {
        aov: toNumber(r.aov_36m), monthly_payment: toNumber(r.mp_36m),
        device_rv: toNumber(r.rv_36m), yield_pct: toNumber(r.yield_36m),
      },
      term_metrics_monthly_rolling: {
        aov: toNumber(r.aov_mr), monthly_payment: toNumber(r.mp_mr),
        device_rv: toNumber(r.rv_mr), yield_pct: toNumber(r.yield_mr),
      },
      term_metrics_monitor: {
        aov: toNumber(r.aov_mon), monthly_payment: toNumber(r.mp_mon),
        device_rv: toNumber(r.rv_mon), yield_pct: toNumber(r.yield_mon),
      },
    }));

  return {
    rows: decomposed,
    latestDate: decomposed.length > 0 ? decomposed[decomposed.length - 1].snapshot_date : "",
  };
}

// ─── 8. Decomposition Drill-Down ──────────────────────────────────────────────

export interface DecompositionAgreement {
  agreement_number: string;
  driver: string;
  amount: number;
  outstanding_principal: number;
  principal_and_interest_due: number;
}

/**
 * Fetch agreement-level decomposition for a specific date.
 * Returns individual agreements categorised by driver (origination, amortisation, cancellation, default).
 */
export async function queryDecompositionDrilldown(
  date: string
): Promise<DecompositionAgreement[]> {
  const sql = `
    WITH
      prev_date AS (
        SELECT MAX(_snapshot_date) AS d1
        FROM ${HB_TABLE}
        WHERE _snapshot_date < @target_date
      ),
      agreements AS (
        SELECT
          curr.agreement_number,
          curr.outstanding_principal_net AS curr_opn,
          prev.outstanding_principal_net AS prev_opn,
          curr.principal_net_total_due AS curr_pntd,
          curr.principal_and_interest_net_total_due AS curr_pi,
          curr.settled_date AS curr_settled,
          prev.settled_date AS prev_settled,
          prev.agreement_number AS prev_agreement,
          COALESCE(prev.current_default_status, 0) AS prev_default_status,
          COALESCE(curr.current_default_status, 0) AS curr_default_status
        FROM ${HB_TABLE} curr
        LEFT JOIN prev_date pd ON TRUE
        LEFT JOIN ${HB_TABLE} prev
          ON prev._snapshot_date = pd.d1
          AND prev.agreement_number = curr.agreement_number
        WHERE curr._snapshot_date = @target_date
      )
    -- Originations: new agreements (valued at principal_net_total_due per BB Bridge)
    SELECT
      agreement_number,
      'originations' AS driver,
      ROUND(curr_pntd, 2) AS amount,
      ROUND(curr_opn, 2) AS outstanding_principal,
      ROUND(curr_pi, 2) AS principal_and_interest_due
    FROM agreements
    WHERE prev_agreement IS NULL AND curr_settled IS NULL
    UNION ALL
    -- Amortisation: non-defaulted, outstanding_principal_net decreased
    SELECT
      agreement_number,
      'amortisation' AS driver,
      ROUND(GREATEST(0, prev_opn - curr_opn), 2) AS amount,
      ROUND(curr_opn, 2) AS outstanding_principal,
      ROUND(curr_pi, 2) AS principal_and_interest_due
    FROM agreements
    WHERE prev_agreement IS NOT NULL
      AND prev_settled IS NULL AND curr_settled IS NULL
      AND prev_default_status = 0 AND curr_default_status = 0
      AND prev_opn > curr_opn
    UNION ALL
    -- Cancellations: settled or left pool
    SELECT
      agreement_number,
      'cancellations' AS driver,
      ROUND(prev_opn, 2) AS amount,
      ROUND(COALESCE(curr_opn, 0), 2) AS outstanding_principal,
      ROUND(COALESCE(curr_pi, 0), 2) AS principal_and_interest_due
    FROM agreements
    WHERE (prev_agreement IS NOT NULL AND prev_settled IS NULL AND curr_settled IS NOT NULL)
    UNION ALL
    -- Defaults: 0→1 transitions
    SELECT
      agreement_number,
      'defaults' AS driver,
      ROUND(curr_opn, 2) AS amount,
      ROUND(curr_opn, 2) AS outstanding_principal,
      ROUND(curr_pi, 2) AS principal_and_interest_due
    FROM agreements
    WHERE prev_agreement IS NOT NULL
      AND prev_default_status = 0 AND curr_default_status = 1
    ORDER BY driver, amount DESC
    LIMIT 500
  `;

  const bq = getBQClient();
  const [rows] = await bq.query({
    query: sql,
    params: { target_date: date },
    location: LOCATION,
    maximumBytesBilled: "15000000000",
  });

  return (rows as Record<string, unknown>[]).map((r) => ({
    agreement_number: String(r.agreement_number),
    driver: String(r.driver),
    amount: toNumber(r.amount),
    outstanding_principal: toNumber(r.outstanding_principal),
    principal_and_interest_due: toNumber(r.principal_and_interest_due),
  }));
}

// ─── Monthly BBL Bridge ────────────────────────────────────────────────────────

export async function queryMonthlyBridge(): Promise<{
  rows: import("@/types").MonthlyBridgeRow[];
  totals: import("@/types").MonthlyBridgeTotals[];
}> {
  const sql = `
    WITH
    -- Last available snapshot date per calendar month
    month_ends AS (
      SELECT
        FORMAT_DATE('%Y-%m', _snapshot_date) AS month_key,
        MAX(_snapshot_date)                  AS snap_date
      FROM ${PPR_TABLE}
      GROUP BY 1
    ),
    -- Each month paired with the previous month's snap_date (for comparison)
    month_pairs AS (
      SELECT
        curr.month_key,
        curr.snap_date AS date2,
        prev.snap_date AS date1
      FROM month_ends curr
      LEFT JOIN month_ends prev
        ON prev.month_key = FORMAT_DATE('%Y-%m',
             DATE_SUB(DATE_TRUNC(DATE(CONCAT(curr.month_key, '-01')), MONTH), INTERVAL 1 MONTH))
      WHERE prev.snap_date IS NOT NULL
    ),
    -- d1: previous month-end snapshot (opening position)
    d1 AS (
      SELECT
        p.agreement_number,
        p.agreement_started_date,
        p.settled_date,
        p.advance_rate,
        p.for_business,
        p.non_enrolment_exclusion_flag,
        ROUND(
          COALESCE(p.borrowing_base_limit_retained_receivables, 0)
        + COALESCE(p.borrowing_base_limit_assetco_receivables, 0), 2) AS bbl,
        mp.month_key,
        mp.date1
      FROM ${PPR_TABLE} p
      JOIN month_pairs mp ON p._snapshot_date = mp.date1
    ),
    -- d2: current month-end snapshot (closing position)
    d2 AS (
      SELECT
        p.agreement_number,
        p.agreement_started_date,
        p.settled_date,
        p.advance_rate,
        p.for_business,
        p.non_enrolment_exclusion_flag,
        ROUND(
          COALESCE(p.borrowing_base_limit_retained_receivables, 0)
        + COALESCE(p.borrowing_base_limit_assetco_receivables, 0), 2) AS bbl,
        mp.month_key,
        mp.date1,
        mp.date2
      FROM ${PPR_TABLE} p
      JOIN month_pairs mp ON p._snapshot_date = mp.date2
    ),
    -- FULL OUTER JOIN across consecutive month-end snapshots
    combined AS (
      SELECT
        COALESCE(d2.month_key,            d1.month_key)            AS month_key,
        COALESCE(d2.date1,                d1.date1)                AS date1_val,
        d2.date2,
        d1.agreement_number IS NOT NULL                            AS d1_present,
        d2.agreement_number IS NOT NULL                            AS d2_present,
        COALESCE(d2.agreement_started_date, d1.agreement_started_date) AS agreement_started_date,
        d2.settled_date   AS settled_d2,
        d1.settled_date   AS settled_d1,
        COALESCE(d2.for_business,           d1.for_business)       AS for_business,
        COALESCE(d2.non_enrolment_exclusion_flag,
                 d1.non_enrolment_exclusion_flag, 0)               AS nee_flag,
        COALESCE(d1.advance_rate, 0)                               AS ar1,
        COALESCE(d2.advance_rate, 0)                               AS ar2,
        COALESCE(d1.bbl, 0)                                        AS old_bbl,
        COALESCE(d2.bbl, 0)                                        AS new_bbl
      FROM d2
      FULL OUTER JOIN d1
        ON  d1.agreement_number = d2.agreement_number
        AND d1.month_key        = d2.month_key
    ),
    -- Classify each agreement's movement using the same logic as queryBridge
    categorised AS (
      SELECT
        month_key,
        date1_val,
        date2,
        old_bbl,
        new_bbl,
        new_bbl - old_bbl AS bbl_change,
        CASE
          -- New agreement (not in d1), started this period, not settled, fully fundable
          WHEN NOT d1_present AND agreement_started_date >= date1_val AND settled_d2 IS NULL AND ar2 = 1
            THEN 'Origination - Eligible'
          -- New, ineligible, SME
          WHEN NOT d1_present AND agreement_started_date >= date1_val AND settled_d2 IS NULL AND ar2 = 0 AND for_business = TRUE
            THEN 'Ineligible Origination - SME'
          -- New, ineligible, consumer but non-enrolment exclusion
          WHEN NOT d1_present AND agreement_started_date >= date1_val AND settled_d2 IS NULL AND ar2 = 0
               AND (for_business IS FALSE OR for_business IS NULL) AND nee_flag = 0
            THEN 'Ineligible Origination - Non-SME Mandatory Enrolment'
          -- New, ineligible, other
          WHEN NOT d1_present AND agreement_started_date >= date1_val AND settled_d2 IS NULL AND ar2 = 0
            THEN 'Ineligible Origination - Other'
          -- New but already settled (cooling-off)
          WHEN NOT d1_present AND agreement_started_date >= date1_val AND settled_d2 IS NOT NULL
            THEN 'Cooling-off Cancellation'
          -- Backbook agreement that appeared (newly eligible)
          WHEN NOT d1_present AND agreement_started_date < date1_val AND ar2 = 1
            THEN 'Newly Eligible'
          WHEN NOT d1_present AND agreement_started_date < date1_val
            THEN 'Newly Eligible - Ineligible'
          -- Existing agreement that settled this month (backbook)
          WHEN d1_present AND settled_d1 IS NULL AND settled_d2 IS NOT NULL AND agreement_started_date < date1_val
            THEN 'Other Cancellation'
          -- Existing origination-month agreement that settled (cooling-off)
          WHEN d1_present AND settled_d1 IS NULL AND settled_d2 IS NOT NULL AND agreement_started_date >= date1_val
            THEN 'Cooling-off Cancellation'
          -- Cure where settled_date was removed
          WHEN d1_present AND settled_d2 IS NULL AND ar2 > ar1 AND settled_d1 IS NOT NULL
            THEN 'Cure - Settled Date Removal'
          -- Advance rate improved (cure)
          WHEN d1_present AND settled_d2 IS NULL AND ar2 > ar1
            THEN 'Cure'
          -- Advance rate worsened (default / became ineligible)
          WHEN d1_present AND settled_d2 IS NULL AND ar2 < ar1
            THEN 'Increase in Ineligibles'
          -- Stable backbook agreement (amortisation)
          WHEN d1_present AND settled_d1 IS NULL AND settled_d2 IS NULL
               AND ROUND(ar1, 4) = ROUND(ar2, 4) AND agreement_started_date < date1_val
            THEN 'Amortisation Backbook'
          -- Stable origination-month agreement (amortisation)
          WHEN d1_present AND settled_d1 IS NULL AND settled_d2 IS NULL
               AND ROUND(ar1, 4) = ROUND(ar2, 4) AND agreement_started_date >= date1_val
            THEN 'Amortisation Month N'
          ELSE 'No Movement'
        END AS bridge_category
      FROM combined
    )
    -- ── Movement rows (one per month × category, excluding No Movement)
    SELECT
      month_key,
      bridge_category,
      COUNT(*)                           AS agreement_count,
      ROUND(SUM(bbl_change), 2)         AS bbl_change,
      ROUND(SUM(old_bbl), 2)            AS opening_bbl_contribution,
      ROUND(SUM(new_bbl), 2)            AS closing_bbl_contribution
    FROM categorised
    WHERE bridge_category != 'No Movement'
    GROUP BY 1, 2

    UNION ALL

    -- ── Sentinel rows for opening/closing BBL totals (ALL agreements, incl. No Movement)
    SELECT month_key, '_opening_bbl', 0, 0, ROUND(SUM(old_bbl), 2), 0 FROM categorised GROUP BY 1
    UNION ALL
    SELECT month_key, '_closing_bbl', 0, 0, 0, ROUND(SUM(new_bbl), 2) FROM categorised GROUP BY 1

    ORDER BY month_key, bridge_category
  `;

  // Second query: snap_date and prev_snap_date per month for drilldown wiring
  const pairsSql = `
    WITH month_ends AS (
      SELECT FORMAT_DATE('%Y-%m', _snapshot_date) AS month_key, MAX(_snapshot_date) AS snap_date
      FROM ${PPR_TABLE} GROUP BY 1
    )
    SELECT
      curr.month_key,
      curr.snap_date,
      prev.snap_date AS prev_snap_date
    FROM month_ends curr
    LEFT JOIN month_ends prev
      ON prev.month_key = FORMAT_DATE('%Y-%m',
           DATE_SUB(DATE_TRUNC(DATE(CONCAT(curr.month_key, '-01')), MONTH), INTERVAL 1 MONTH))
    WHERE prev.snap_date IS NOT NULL
    ORDER BY curr.month_key
  `;

  const [rawRows, pairsRows] = await Promise.all([
    runQuery<Record<string, unknown>>(sql),
    runQuery<Record<string, unknown>>(pairsSql),
  ]);

  // Separate movement rows from sentinel totals
  const movementRows = rawRows.filter(
    (r) => r.bridge_category !== "_opening_bbl" && r.bridge_category !== "_closing_bbl"
  );
  const openingByMonth: Record<string, number> = {};
  const closingByMonth: Record<string, number> = {};
  for (const r of rawRows) {
    if (r.bridge_category === "_opening_bbl")
      openingByMonth[String(r.month_key)] = toNumber(r.opening_bbl_contribution);
    if (r.bridge_category === "_closing_bbl")
      closingByMonth[String(r.month_key)] = toNumber(r.closing_bbl_contribution);
  }

  const rows: import("@/types").MonthlyBridgeRow[] = movementRows.map((r) => ({
    month_key: String(r.month_key),
    bridge_category: String(r.bridge_category),
    agreement_count: toNumber(r.agreement_count),
    bbl_change: toNumber(r.bbl_change),
    opening_bbl_contribution: toNumber(r.opening_bbl_contribution),
    closing_bbl_contribution: toNumber(r.closing_bbl_contribution),
  }));

  const totals: import("@/types").MonthlyBridgeTotals[] = pairsRows.map((r) => {
    const mk = String(r.month_key);
    return {
      month_key: mk,
      snap_date: formatDate(r.snap_date),
      prev_snap_date: formatDate(r.prev_snap_date),
      opening_bbl: openingByMonth[mk] ?? 0,
      closing_bbl: closingByMonth[mk] ?? 0,
    };
  });

  return { rows, totals };
}

// ─── PPR Analytics ─────────────────────────────────────────────────────────────

export async function queryPPRAnalytics(
  snapDate: string,
  population: "all" | "total" | "eligible" | "exception" | "ineligible" = "all",
  book: "all" | "ar" | "assetco" | "retained" = "all",
  funder?: string,
  bizTypes?: string[],
  deviceType?: string,
  manufacturer?: string,
  agreementType?: string,
  settled: "all" | "settled" | "non-settled" = "all",
): Promise<import("@/types").PPRAnalyticsSnapshot> {
  let W = `_snapshot_date = @snapDate`;
  if (population !== "ineligible" && population !== "total") W += ` AND fundable_receivable_flag = 1`;
  if (population === "eligible")   W += ` AND eligible_receivable_flag = 1`;
  if (population === "exception")  W += ` AND exception_receivable_flag = 1`;
  if (population === "ineligible") W += ` AND ineligible_flag = 1`;
  if (book === "ar")       W += ` AND (assetco_receivable = 1 OR retained_receivable = 1)`;
  if (book === "assetco")  W += ` AND assetco_receivable = 1`;
  if (book === "retained") W += ` AND retained_receivable = 1`;
  const p: Record<string, unknown> = { snapDate };
  if (funder) { p.funder = funder; W += ` AND current_funder_name = @funder`; }
  if (bizTypes && bizTypes.length > 0 && bizTypes.length < 3) {
    const parts: string[] = [];
    if (bizTypes.includes("consumer"))  parts.push(`for_business IS NOT TRUE`);
    if (bizTypes.includes("sme_unreg")) parts.push(`(for_business = TRUE AND structure_type IN ('limited_company','limited_liability_partnership'))`);
    if (bizTypes.includes("sme_reg"))   parts.push(`(for_business = TRUE AND structure_type NOT IN ('limited_company','limited_liability_partnership'))`);
    if (parts.length) W += ` AND (${parts.join(" OR ")})`;
  }
  if (deviceType)     { p.deviceType = deviceType;         W += ` AND asset_category = @deviceType`; }
  if (manufacturer)   { p.manufacturer = manufacturer;     W += ` AND merchant_name = @manufacturer`; }
  if (agreementType)  { p.agreementType = agreementType;   W += ` AND agreement_type = @agreementType`; }
  if (settled === "settled")     W += ` AND settled_date IS NOT NULL`;
  if (settled === "non-settled") W += ` AND settled_date IS NULL`;

  // Wbook: same filters as W but without population/fundable constraint — used for query #8
  // (whole-book ineligibility reasons). Must reference all the same @params as p.
  let Wbook = `_snapshot_date = @snapDate`;
  if (book === "ar")       Wbook += ` AND (assetco_receivable = 1 OR retained_receivable = 1)`;
  if (book === "assetco")  Wbook += ` AND assetco_receivable = 1`;
  if (book === "retained") Wbook += ` AND retained_receivable = 1`;
  if (funder)       Wbook += ` AND current_funder_name = @funder`;
  if (bizTypes && bizTypes.length > 0 && bizTypes.length < 3) {
    const bparts: string[] = [];
    if (bizTypes.includes("consumer"))  bparts.push(`for_business IS NOT TRUE`);
    if (bizTypes.includes("sme_unreg")) bparts.push(`(for_business = TRUE AND structure_type IN ('limited_company','limited_liability_partnership'))`);
    if (bizTypes.includes("sme_reg"))   bparts.push(`(for_business = TRUE AND structure_type NOT IN ('limited_company','limited_liability_partnership'))`);
    if (bparts.length) Wbook += ` AND (${bparts.join(" OR ")})`;
  }
  if (deviceType)    Wbook += ` AND asset_category = @deviceType`;
  if (manufacturer)  Wbook += ` AND merchant_name = @manufacturer`;
  if (agreementType) Wbook += ` AND agreement_type = @agreementType`;
  if (settled === "settled")     Wbook += ` AND settled_date IS NOT NULL`;
  if (settled === "non-settled") Wbook += ` AND settled_date IS NULL`;

  const [tuRows, rayloRows, arrearsRows, eligRows, ineligRows, concRows, loanRows, bookRows] =
    await Promise.all([

      // 1. TU score bands
      runQuery<Record<string, unknown>>(`
        SELECT
          CASE
            WHEN transunion_score < 0 OR transunion_score > 900 THEN 'N/A'
            WHEN transunion_score < 551 THEN '< 551'
            WHEN transunion_score < 601 THEN '551–600'
            WHEN transunion_score < 651 THEN '601–650'
            WHEN transunion_score < 701 THEN '651–700'
            WHEN transunion_score < 751 THEN '701–750'
            ELSE '751+'
          END AS band,
          COUNT(*) AS count,
          ROUND(SUM(outstanding_principal_balance), 2) AS balance,
          ROUND(SUM(current_residual_value_net), 2) AS rv,
          ROUND(SUM(COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0)), 2) AS bb
        FROM ${PPR_TABLE}
        WHERE ${W}
        GROUP BY 1
        ORDER BY MIN(CASE
          WHEN transunion_score < 0 OR transunion_score > 900 THEN 0
          WHEN transunion_score < 551 THEN 1
          WHEN transunion_score < 601 THEN 2
          WHEN transunion_score < 651 THEN 3
          WHEN transunion_score < 701 THEN 4
          WHEN transunion_score < 751 THEN 5
          ELSE 6 END)
      `, p),

      // 2. Raylo score bands
      runQuery<Record<string, unknown>>(`
        SELECT
          CASE
            WHEN raylo_score IS NULL THEN 'No Score'
            WHEN raylo_score < 500 THEN '< 500'
            WHEN raylo_score < 550 THEN '500–549'
            WHEN raylo_score < 600 THEN '550–599'
            WHEN raylo_score < 650 THEN '600–649'
            ELSE '650+'
          END AS band,
          COUNT(*) AS count,
          ROUND(SUM(outstanding_principal_balance), 2) AS balance,
          ROUND(SUM(current_residual_value_net), 2) AS rv,
          ROUND(SUM(COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0)), 2) AS bb
        FROM ${PPR_TABLE}
        WHERE ${W}
        GROUP BY 1
        ORDER BY MIN(CASE
          WHEN raylo_score IS NULL THEN 0
          WHEN raylo_score < 500 THEN 1
          WHEN raylo_score < 550 THEN 2
          WHEN raylo_score < 600 THEN 3
          WHEN raylo_score < 650 THEN 4
          ELSE 5 END)
      `, p),

      // 3. Arrears buckets + summary totals
      runQuery<Record<string, unknown>>(`
        SELECT
          CASE
            WHEN payments_in_arrears = 0 THEN 'Current'
            WHEN payments_in_arrears = 1 THEN '1 Payment'
            WHEN payments_in_arrears = 2 THEN '2 Payments'
            ELSE '3+ Payments'
          END AS band,
          COUNT(*) AS count,
          ROUND(SUM(outstanding_principal_balance), 2) AS balance,
          ROUND(SUM(current_residual_value_net), 2) AS rv,
          ROUND(SUM(COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0)), 2) AS bb
        FROM ${PPR_TABLE}
        WHERE ${W}
        GROUP BY 1
        ORDER BY MIN(payments_in_arrears)
      `, p),

      // 4. Eligible / Ineligible split
      runQuery<Record<string, unknown>>(`
        SELECT
          CASE WHEN eligible_receivable_flag = 1 THEN 'Eligible' ELSE 'Ineligible' END AS band,
          COUNT(*) AS count,
          ROUND(SUM(outstanding_principal_balance), 2) AS balance,
          ROUND(SUM(current_residual_value_net), 2) AS rv,
          ROUND(SUM(COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0)), 2) AS bb
        FROM ${PPR_TABLE}
        WHERE ${W}
        GROUP BY 1
        ORDER BY 1 DESC
      `, p),

      // 5. Ineligibility reasons (flat COUNTIF — one row per flag, value = count of failures)
      runQuery<Record<string, unknown>>(`
        SELECT
          COUNTIF(not_defaulted_flag = 0)            AS defaulted,
          COUNTIF(not_greater_than_2_pia_flag = 0)   AS two_pia,
          COUNTIF(transunion_score_flag = 0)          AS tu_score,
          COUNTIF(raylo_score_flag = 0)               AS raylo_score,
          COUNTIF(asset_return_flag = 0)              AS asset_return,
          COUNTIF(is_settled_flag = 0)                AS settled,
          COUNTIF(max_original_term_36_flag = 0)      AS term_36,
          COUNTIF(non_remediated_nosias_flag = 0)     AS nosias,
          COUNTIF(deceased_flag = 0)                  AS deceased,
          COUNTIF(rgl_own_book_perch_flag = 0)        AS own_book,
          COUNTIF(eligible_fpc_provider_flag = 0)     AS fpc_provider,
          COUNTIF(eligible_ltd_company_flag = 0)      AS ltd_company,
          COUNTIF(origination_balance_max_flag = 0)   AS balance_max,
          COUNTIF(not_an_employee_flag = 0)            AS employee,
          COUNTIF(withdrawn_receivable_flag = 0)       AS withdrawn,
          COUNTIF(qualifying_equipment_type_flag = 1)  AS qualifying_equipment,
          SUM(outstanding_principal_balance)           AS total_balance,
          ROUND(SUM(COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0)), 2) AS total_bb,
          COUNTIF(eligible_receivable_flag = 1)        AS eligible_count,
          SUM(CASE WHEN eligible_receivable_flag = 1 THEN outstanding_principal_balance END) AS eligible_balance,
          COUNTIF(payments_in_arrears = 0)             AS current_count,
          ROUND(SUM(current_residual_value_net), 2)    AS total_rv,
          COUNT(*)                                     AS total_count
        FROM ${PPR_TABLE}
        WHERE ${W}
      `, p),

      // 6. Asset category + manufacturer (two result-sets via UNION ALL with type tag)
      runQuery<Record<string, unknown>>(`
        SELECT 'asset' AS type, asset_category AS band,
          COUNT(*) AS count,
          ROUND(SUM(outstanding_principal_balance), 2) AS balance,
          ROUND(SUM(current_residual_value_net), 2) AS rv,
          ROUND(SUM(COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0)), 2) AS bb
        FROM ${PPR_TABLE} WHERE ${W}
        GROUP BY 1, 2
        UNION ALL
        SELECT 'mfr' AS type, manufacturer AS band,
          COUNT(*) AS count,
          ROUND(SUM(outstanding_principal_balance), 2) AS balance,
          ROUND(SUM(current_residual_value_net), 2) AS rv,
          ROUND(SUM(COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0)), 2) AS bb
        FROM ${PPR_TABLE} WHERE ${W}
        GROUP BY 1, 2
        UNION ALL
        SELECT 'biz' AS type,
          CASE
            WHEN for_business IS NOT TRUE THEN 'Consumer'
            WHEN structure_type IN ('limited_company','limited_liability_partnership') THEN 'SME – Unregulated'
            ELSE 'SME – Regulated'
          END AS band,
          COUNT(*) AS count,
          ROUND(SUM(outstanding_principal_balance), 2) AS balance,
          ROUND(SUM(current_residual_value_net), 2) AS rv,
          ROUND(SUM(COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0)), 2) AS bb
        FROM ${PPR_TABLE} WHERE ${W}
        GROUP BY 1, 2
        ORDER BY type, count DESC
      `, p),

      // 7. Loan term + seasoning buckets (UNION ALL with type tag)
      runQuery<Record<string, unknown>>(`
        SELECT 'term' AS type,
          CAST(loan_term_months AS STRING) AS band,
          COUNT(*) AS count,
          ROUND(SUM(outstanding_principal_balance), 2) AS balance,
          ROUND(SUM(current_residual_value_net), 2) AS rv,
          ROUND(SUM(COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0)), 2) AS bb
        FROM ${PPR_TABLE} WHERE ${W}
        GROUP BY 1, loan_term_months
        UNION ALL
        SELECT 'season' AS type,
          CASE
            WHEN DATE_DIFF(@snapDate, agreement_started_date, MONTH) < 6    THEN '0–6m'
            WHEN DATE_DIFF(@snapDate, agreement_started_date, MONTH) < 12   THEN '6–12m'
            WHEN DATE_DIFF(@snapDate, agreement_started_date, MONTH) < 24   THEN '1–2y'
            WHEN DATE_DIFF(@snapDate, agreement_started_date, MONTH) < 36   THEN '2–3y'
            ELSE '3y+'
          END AS band,
          COUNT(*) AS count,
          ROUND(SUM(outstanding_principal_balance), 2) AS balance,
          ROUND(SUM(current_residual_value_net), 2) AS rv,
          ROUND(SUM(COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0)), 2) AS bb
        FROM ${PPR_TABLE} WHERE ${W}
        GROUP BY 1, 2
        ORDER BY type, CAST(band AS STRING)
      `, p),

      // 8. Whole-book ineligibility (no fundable filter) — counts + balance per flag
      runQuery<Record<string, unknown>>(`
        SELECT
          COUNTIF(not_defaulted_flag = 0)                     AS defaulted,
          COUNTIF(not_greater_than_2_pia_flag = 0)            AS two_pia,
          COUNTIF(transunion_score_flag = 0)                  AS tu_score,
          COUNTIF(raylo_score_flag = 0)                       AS raylo_score,
          COUNTIF(asset_return_flag = 0)                      AS asset_return,
          COUNTIF(is_settled_flag = 0)                        AS settled,
          COUNTIF(max_original_term_36_flag = 0)              AS term_36,
          COUNTIF(non_remediated_nosias_flag = 0)             AS nosias,
          COUNTIF(deceased_flag = 0)                          AS deceased,
          COUNTIF(rgl_own_book_perch_flag = 0)                AS own_book,
          COUNTIF(eligible_fpc_provider_flag = 0)             AS fpc_provider,
          COUNTIF(eligible_ltd_company_flag = 0)              AS ltd_company,
          COUNTIF(origination_balance_max_flag = 0)           AS balance_max,
          COUNTIF(not_an_employee_flag = 0)                   AS employee,
          COUNTIF(withdrawn_receivable_flag = 0)              AS withdrawn,
          COUNTIF(qualifying_equipment_type_flag = 1)         AS qualifying_equipment,
          SUM(CASE WHEN not_defaulted_flag = 0             THEN outstanding_principal_balance ELSE 0 END) AS defaulted_bal,
          SUM(CASE WHEN not_greater_than_2_pia_flag = 0    THEN outstanding_principal_balance ELSE 0 END) AS two_pia_bal,
          SUM(CASE WHEN transunion_score_flag = 0          THEN outstanding_principal_balance ELSE 0 END) AS tu_score_bal,
          SUM(CASE WHEN raylo_score_flag = 0               THEN outstanding_principal_balance ELSE 0 END) AS raylo_score_bal,
          SUM(CASE WHEN asset_return_flag = 0              THEN outstanding_principal_balance ELSE 0 END) AS asset_return_bal,
          SUM(CASE WHEN is_settled_flag = 0               THEN outstanding_principal_balance ELSE 0 END) AS settled_bal,
          SUM(CASE WHEN max_original_term_36_flag = 0      THEN outstanding_principal_balance ELSE 0 END) AS term_36_bal,
          SUM(CASE WHEN non_remediated_nosias_flag = 0     THEN outstanding_principal_balance ELSE 0 END) AS nosias_bal,
          SUM(CASE WHEN deceased_flag = 0                  THEN outstanding_principal_balance ELSE 0 END) AS deceased_bal,
          SUM(CASE WHEN rgl_own_book_perch_flag = 0        THEN outstanding_principal_balance ELSE 0 END) AS own_book_bal,
          SUM(CASE WHEN eligible_fpc_provider_flag = 0     THEN outstanding_principal_balance ELSE 0 END) AS fpc_provider_bal,
          SUM(CASE WHEN eligible_ltd_company_flag = 0      THEN outstanding_principal_balance ELSE 0 END) AS ltd_company_bal,
          SUM(CASE WHEN origination_balance_max_flag = 0   THEN outstanding_principal_balance ELSE 0 END) AS balance_max_bal,
          SUM(CASE WHEN not_an_employee_flag = 0           THEN outstanding_principal_balance ELSE 0 END) AS employee_bal,
          SUM(CASE WHEN withdrawn_receivable_flag = 0      THEN outstanding_principal_balance ELSE 0 END) AS withdrawn_bal,
          SUM(CASE WHEN qualifying_equipment_type_flag = 1 THEN outstanding_principal_balance ELSE 0 END) AS qualifying_equipment_bal,
          SUM(outstanding_principal_balance)                  AS book_total_balance,
          SUM(CASE WHEN not_defaulted_flag = 0             THEN current_residual_value_net ELSE 0 END) AS defaulted_rv,
          SUM(CASE WHEN not_greater_than_2_pia_flag = 0    THEN current_residual_value_net ELSE 0 END) AS two_pia_rv,
          SUM(CASE WHEN transunion_score_flag = 0          THEN current_residual_value_net ELSE 0 END) AS tu_score_rv,
          SUM(CASE WHEN raylo_score_flag = 0               THEN current_residual_value_net ELSE 0 END) AS raylo_score_rv,
          SUM(CASE WHEN asset_return_flag = 0              THEN current_residual_value_net ELSE 0 END) AS asset_return_rv,
          SUM(CASE WHEN is_settled_flag = 0                THEN current_residual_value_net ELSE 0 END) AS settled_rv,
          SUM(CASE WHEN max_original_term_36_flag = 0      THEN current_residual_value_net ELSE 0 END) AS term_36_rv,
          SUM(CASE WHEN non_remediated_nosias_flag = 0     THEN current_residual_value_net ELSE 0 END) AS nosias_rv,
          SUM(CASE WHEN deceased_flag = 0                  THEN current_residual_value_net ELSE 0 END) AS deceased_rv,
          SUM(CASE WHEN rgl_own_book_perch_flag = 0        THEN current_residual_value_net ELSE 0 END) AS own_book_rv,
          SUM(CASE WHEN eligible_fpc_provider_flag = 0     THEN current_residual_value_net ELSE 0 END) AS fpc_provider_rv,
          SUM(CASE WHEN eligible_ltd_company_flag = 0      THEN current_residual_value_net ELSE 0 END) AS ltd_company_rv,
          SUM(CASE WHEN origination_balance_max_flag = 0   THEN current_residual_value_net ELSE 0 END) AS balance_max_rv,
          SUM(CASE WHEN not_an_employee_flag = 0           THEN current_residual_value_net ELSE 0 END) AS employee_rv,
          SUM(CASE WHEN withdrawn_receivable_flag = 0      THEN current_residual_value_net ELSE 0 END) AS withdrawn_rv,
          SUM(CASE WHEN qualifying_equipment_type_flag = 1 THEN current_residual_value_net ELSE 0 END) AS qualifying_equipment_rv,
          SUM(current_residual_value_net)                       AS book_total_rv,
          SUM(CASE WHEN not_defaulted_flag = 0             THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS defaulted_bb,
          SUM(CASE WHEN not_greater_than_2_pia_flag = 0    THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS two_pia_bb,
          SUM(CASE WHEN transunion_score_flag = 0          THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS tu_score_bb,
          SUM(CASE WHEN raylo_score_flag = 0               THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS raylo_score_bb,
          SUM(CASE WHEN asset_return_flag = 0              THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS asset_return_bb,
          SUM(CASE WHEN is_settled_flag = 0               THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS settled_bb,
          SUM(CASE WHEN max_original_term_36_flag = 0      THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS term_36_bb,
          SUM(CASE WHEN non_remediated_nosias_flag = 0     THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS nosias_bb,
          SUM(CASE WHEN deceased_flag = 0                  THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS deceased_bb,
          SUM(CASE WHEN rgl_own_book_perch_flag = 0        THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS own_book_bb,
          SUM(CASE WHEN eligible_fpc_provider_flag = 0     THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS fpc_provider_bb,
          SUM(CASE WHEN eligible_ltd_company_flag = 0      THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS ltd_company_bb,
          SUM(CASE WHEN origination_balance_max_flag = 0   THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS balance_max_bb,
          SUM(CASE WHEN not_an_employee_flag = 0           THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS employee_bb,
          SUM(CASE WHEN withdrawn_receivable_flag = 0      THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS withdrawn_bb,
          SUM(CASE WHEN qualifying_equipment_type_flag = 1 THEN COALESCE(borrowing_base_limit_retained_receivables, 0) + COALESCE(borrowing_base_limit_assetco_receivables, 0) ELSE 0 END) AS qualifying_equipment_bb
        FROM ${PPR_TABLE}
        WHERE ${Wbook}
      `, p),
    ]);

  // ── Parse flat ineligibility COUNTIF row (fundable pool, for KPI summary) ──
  const ineligFlat = ineligRows[0] ?? {};

  // ── Whole-book ineligibility reasons ──────────────────────────────────────
  const bookFlat = bookRows[0] ?? {};
  const INELIG_LABELS: [string, string][] = [
    ["two_pia",              "2+ Payments in Arrears"],
    ["tu_score",             "TU Score"],
    ["raylo_score",          "Raylo Score"],
    ["asset_return",         "Asset Returned"],
    ["defaulted",            "Defaulted"],
    ["settled",              "Settled"],
    ["qualifying_equipment", "Non-Qualifying Equipment"],
    ["term_36",              "Term > 36m"],
    ["nosias",               "NOSIAS"],
    ["deceased",             "Deceased"],
    ["own_book",             "Own Book"],
    ["fpc_provider",         "FPC Provider"],
    ["ltd_company",          "Ltd Company Ineligible"],
    ["balance_max",          "Balance Max"],
    ["employee",             "Employee"],
    ["withdrawn",            "Withdrawn"],
  ];
  const ineligibleReasons = INELIG_LABELS
    .map(([key, label]) => ({
      band: label,
      count: toNumber(bookFlat[key]),
      balance: toNumber(bookFlat[`${key}_bal`]),
      rv: toNumber(bookFlat[`${key}_rv`]),
      bb: toNumber(bookFlat[`${key}_bb`]),
    }))
    .sort((a, b) => b.count - a.count);
  const bookTotalBalance = toNumber(bookFlat.book_total_balance);
  const bookTotalRv = toNumber(bookFlat.book_total_rv);

  // ── Split the UNION ALL results ───────────────────────────────────────────
  type TaggedRow = Record<string, unknown> & { type: unknown };
  const assetCategories = (concRows as TaggedRow[])
    .filter((r) => r.type === "asset")
    .map((r) => ({ band: String(r.band ?? ""), count: toNumber(r.count), balance: toNumber(r.balance), rv: toNumber(r.rv), bb: toNumber(r.bb) }));
  const manufacturers = (concRows as TaggedRow[])
    .filter((r) => r.type === "mfr")
    .map((r) => ({ band: String(r.band ?? ""), count: toNumber(r.count), balance: toNumber(r.balance), rv: toNumber(r.rv), bb: toNumber(r.bb) }));
  const businessSplit = (concRows as TaggedRow[])
    .filter((r) => r.type === "biz")
    .map((r) => ({ band: String(r.band ?? ""), count: toNumber(r.count), balance: toNumber(r.balance), rv: toNumber(r.rv), bb: toNumber(r.bb) }));

  const termDistribution = (loanRows as TaggedRow[])
    .filter((r) => r.type === "term")
    .sort((a, b) => toNumber(a.band) - toNumber(b.band))
    .map((r) => ({ band: `${r.band}m`, count: toNumber(r.count), balance: toNumber(r.balance), rv: toNumber(r.rv), bb: toNumber(r.bb) }));

  const SEASON_ORDER = ["0–6m", "6–12m", "1–2y", "2–3y", "3y+"];
  const seasoningBuckets = (loanRows as TaggedRow[])
    .filter((r) => r.type === "season")
    .sort((a, b) => SEASON_ORDER.indexOf(String(a.band)) - SEASON_ORDER.indexOf(String(b.band)))
    .map((r) => ({ band: String(r.band ?? ""), count: toNumber(r.count), balance: toNumber(r.balance), rv: toNumber(r.rv), bb: toNumber(r.bb) }));

  const toBands = (rows: Record<string, unknown>[]) =>
    rows.map((r) => ({ band: String(r.band ?? ""), count: toNumber(r.count), balance: toNumber(r.balance), rv: toNumber(r.rv), bb: toNumber(r.bb) }));

  return {
    snapDate,
    totalCount:       toNumber(ineligFlat.total_count),
    totalBalance:     toNumber(ineligFlat.total_balance),
    totalRv:          toNumber(ineligFlat.total_rv),
    bbTotal:          toNumber(ineligFlat.total_bb),
    eligibleCount:    toNumber(ineligFlat.eligible_count),
    eligibleBalance:  toNumber(ineligFlat.eligible_balance),
    currentCount:     toNumber(ineligFlat.current_count),
    bookTotalBalance,
    bookTotalRv,
    tuScoreBands:    toBands(tuRows),
    rayloScoreBands: toBands(rayloRows),
    arrearsBuckets:  toBands(arrearsRows),
    eligibilitySplit: toBands(eligRows),
    ineligibleReasons,
    businessSplit,
    assetCategories,
    manufacturers,
    termDistribution,
    seasoningBuckets,
  };
}

// ─── Originations Chart ──────────────────────────────────────────────────────

export async function queryOriginationsChart(
  snapDate: string,
  rangeStart: string,
  rangeEnd: string,
  book: "all" | "ar" | "assetco" | "retained" = "all",
  funder?: string,
  bizTypes?: string[],
  deviceType?: string,
  manufacturer?: string,
  agreementType?: string,
): Promise<import("@/types").OriginationsChartRow[]> {
  let W = `CAST(_snapshot_date AS DATE) = DATE_ADD(CAST(agreement_started_date AS DATE), INTERVAL 1 DAY) AND fundable_receivable_flag = 1 AND agreement_started_date IS NOT NULL AND CAST(agreement_started_date AS DATE) BETWEEN @rangeStart AND @rangeEnd`;
  if (book === "ar")       W += ` AND (assetco_receivable = 1 OR retained_receivable = 1)`;
  if (book === "assetco")  W += ` AND assetco_receivable = 1`;
  if (book === "retained") W += ` AND retained_receivable = 1`;
  const p: Record<string, unknown> = { rangeStart, rangeEnd };
  if (funder) { p.funder = funder; W += ` AND current_funder_name = @funder`; }
  if (bizTypes && bizTypes.length > 0 && bizTypes.length < 3) {
    const parts: string[] = [];
    if (bizTypes.includes("consumer"))  parts.push(`for_business IS NOT TRUE`);
    if (bizTypes.includes("sme_unreg")) parts.push(`(for_business = TRUE AND structure_type IN ('limited_company','limited_liability_partnership'))`);
    if (bizTypes.includes("sme_reg"))   parts.push(`(for_business = TRUE AND structure_type NOT IN ('limited_company','limited_liability_partnership'))`);
    if (parts.length) W += ` AND (${parts.join(" OR ")})`;
  }
  if (deviceType)    { p.deviceType = deviceType;         W += ` AND asset_category = @deviceType`; }
  if (manufacturer)  { p.manufacturer = manufacturer;     W += ` AND merchant_name = @manufacturer`; }
  if (agreementType) { p.agreementType = agreementType;   W += ` AND agreement_type = @agreementType`; }

  const rows = await runQuery<Record<string, unknown>>(`
    SELECT
      CAST(agreement_started_date AS STRING) AS date,
      COUNTIF(ineligible_flag = 0) AS eligible,
      COUNTIF(ineligible_flag = 1) AS ineligible
    FROM ${PPR_TABLE}
    WHERE ${W}
    GROUP BY agreement_started_date
    ORDER BY agreement_started_date
  `, p);

  return rows.map((r) => ({
    date: String(r.date ?? ""),
    eligible: toNumber(r.eligible),
    ineligible: toNumber(r.ineligible),
  }));
}

export async function queryOriginationsMonthly(
  snapDate: string,
  rangeStart: string,
  rangeEnd: string,
  book: "all" | "ar" | "assetco" | "retained" = "all",
  funder?: string,
  bizTypes?: string[],
  deviceType?: string,
  manufacturer?: string,
  agreementType?: string,
): Promise<{ month: string; agreement_type: string; count: number }[]> {
  void snapDate;
  // No fundable_receivable_flag filter — include all agreements with a start date (cancellations, non-fundable, etc.)
  let W = `CAST(_snapshot_date AS DATE) = DATE_ADD(CAST(agreement_started_date AS DATE), INTERVAL 1 DAY) AND agreement_started_date IS NOT NULL AND CAST(agreement_started_date AS DATE) BETWEEN @rangeStart AND @rangeEnd`;
  if (book === "ar")       W += ` AND (assetco_receivable = 1 OR retained_receivable = 1)`;
  if (book === "assetco")  W += ` AND assetco_receivable = 1`;
  if (book === "retained") W += ` AND retained_receivable = 1`;
  const p: Record<string, unknown> = { rangeStart, rangeEnd };
  if (funder) { p.funder = funder; W += ` AND current_funder_name = @funder`; }
  if (bizTypes && bizTypes.length > 0 && bizTypes.length < 3) {
    const parts: string[] = [];
    if (bizTypes.includes("consumer"))  parts.push(`for_business IS NOT TRUE`);
    if (bizTypes.includes("sme_unreg")) parts.push(`(for_business = TRUE AND structure_type IN ('limited_company','limited_liability_partnership'))`);
    if (bizTypes.includes("sme_reg"))   parts.push(`(for_business = TRUE AND structure_type NOT IN ('limited_company','limited_liability_partnership'))`);
    if (parts.length) W += ` AND (${parts.join(" OR ")})`;
  }
  if (deviceType)    { p.deviceType = deviceType;         W += ` AND asset_category = @deviceType`; }
  if (manufacturer)  { p.manufacturer = manufacturer;     W += ` AND merchant_name = @manufacturer`; }
  if (agreementType) { p.agreementType = agreementType;   W += ` AND agreement_type = @agreementType`; }

  const rows = await runQuery<Record<string, unknown>>(`
    SELECT
      FORMAT_DATE('%Y-%m', CAST(agreement_started_date AS DATE)) AS month,
      COALESCE(agreement_type, 'Unknown') AS agreement_type,
      COUNT(*) AS count
    FROM ${PPR_TABLE}
    WHERE ${W}
    GROUP BY month, agreement_type
    ORDER BY month, agreement_type
  `, p);

  return rows.map((r) => ({
    month: String(r.month ?? ""),
    agreement_type: String(r.agreement_type ?? "Unknown"),
    count: toNumber(r.count),
  }));
}

// ─── Ineligible Originations Daily (Data Quality) ────────────────────────────

export async function queryIneligibleOriginationsDaily(
  days: number,
): Promise<{ date: string; count: number }[]> {
  const rows = await runQuery<Record<string, unknown>>(`
    SELECT
      CAST(agreement_started_date AS STRING) AS date,
      COUNT(*) AS count
    FROM ${PPR_TABLE}
    WHERE CAST(_snapshot_date AS DATE) = DATE_ADD(CAST(agreement_started_date AS DATE), INTERVAL 1 DAY)
      AND fundable_receivable_flag = 1
      AND ineligible_flag = 1
      AND CAST(agreement_started_date AS DATE) >= GREATEST(DATE_SUB(CURRENT_DATE(), INTERVAL @days DAY), DATE '2026-01-31')
    GROUP BY agreement_started_date
    ORDER BY agreement_started_date
  `, { days });

  return rows.map((r) => ({
    date: String(r.date ?? ""),
    count: toNumber(r.count),
  }));
}

export async function queryOriginationsDrilldown(
  snapDate: string,
  agreementDate: string,
  eligibility: "eligible" | "ineligible" | "all" = "all",
  book: "all" | "ar" | "assetco" | "retained" = "all",
  funder?: string,
  bizTypes?: string[],
  deviceType?: string,
  manufacturer?: string,
  narrow = true, // true = drilldown columns (JSON); false = SELECT * (CSV)
  agreementType?: string,
): Promise<Record<string, unknown>[]> {
  let W = `CAST(_snapshot_date AS DATE) = DATE_ADD(@agreementDate, INTERVAL 1 DAY) AND fundable_receivable_flag = 1 AND CAST(agreement_started_date AS DATE) = @agreementDate`;
  if (eligibility === "eligible")   W += ` AND ineligible_flag = 0`;
  if (eligibility === "ineligible") W += ` AND ineligible_flag = 1`;
  if (book === "ar")       W += ` AND (assetco_receivable = 1 OR retained_receivable = 1)`;
  if (book === "assetco")  W += ` AND assetco_receivable = 1`;
  if (book === "retained") W += ` AND retained_receivable = 1`;
  const p: Record<string, unknown> = { agreementDate };
  if (funder) { p.funder = funder; W += ` AND current_funder_name = @funder`; }
  if (bizTypes && bizTypes.length > 0 && bizTypes.length < 3) {
    const parts: string[] = [];
    if (bizTypes.includes("consumer"))  parts.push(`for_business IS NOT TRUE`);
    if (bizTypes.includes("sme_unreg")) parts.push(`(for_business = TRUE AND structure_type IN ('limited_company','limited_liability_partnership'))`);
    if (bizTypes.includes("sme_reg"))   parts.push(`(for_business = TRUE AND structure_type NOT IN ('limited_company','limited_liability_partnership'))`);
    if (parts.length) W += ` AND (${parts.join(" OR ")})`;
  }
  if (deviceType)    { p.deviceType = deviceType;         W += ` AND asset_category = @deviceType`; }
  if (manufacturer)  { p.manufacturer = manufacturer;     W += ` AND merchant_name = @manufacturer`; }
  if (agreementType) { p.agreementType = agreementType;   W += ` AND agreement_type = @agreementType`; }

  const selectCols = narrow
    ? `agreement_number, display_name, merchant_name, asset_category, for_business,
       outstanding_principal_balance, loan_term_months, transunion_score,
       current_funder_name, eligible_receivable_flag,
       CAST(agreement_started_date AS STRING) AS agreement_started_date`
    : `*`;
  const limitRows = narrow ? 500 : 25000;

  const rows = await runQuery<Record<string, unknown>>(`
    SELECT ${selectCols}
    FROM ${PPR_TABLE}
    WHERE ${W}
    ORDER BY outstanding_principal_balance DESC
    LIMIT ${limitRows}
  `, p);

  if (!narrow) return rows;

  return rows.map((r) => ({
    agreement_number: String(r.agreement_number ?? ""),
    display_name: String(r.display_name ?? ""),
    merchant_name: String(r.merchant_name ?? ""),
    asset_category: String(r.asset_category ?? ""),
    for_business: Boolean(r.for_business),
    outstanding_principal_balance: toNumber(r.outstanding_principal_balance),
    loan_term_months: toNumber(r.loan_term_months),
    transunion_score: r.transunion_score != null ? toNumber(r.transunion_score) : null,
    current_funder_name: String(r.current_funder_name ?? ""),
    eligible_receivable_flag: toNumber(r.eligible_receivable_flag),
    agreement_started_date: String(r.agreement_started_date ?? ""),
  }));
}

// ─── Covenant PPR export ────────────────────────────────────────────────────────

export async function queryCovenantPPRExport(covenant: string, date: string): Promise<Record<string, unknown>[]> {
  const ctes: string[] = [];

  if (needsTopVendorCTE(covenant)) {
    ctes.push(`top_vendor AS (
      SELECT merchant_name
      FROM ${PPR_TABLE}
      WHERE _snapshot_date = @date AND fundable_receivable_flag = 1 AND merchant_name != 'Raylo'
      GROUP BY merchant_name
      ORDER BY SUM(fundable_receivables_balance) DESC
      LIMIT 1
    )`);
  }

  if (needsDealCountCTE(covenant)) {
    ctes.push(`deal_counts AS (
      SELECT customer_number, COUNT(*) AS deal_count
      FROM ${PPR_TABLE}
      WHERE _snapshot_date = @date AND fundable_receivable_flag = 1 AND for_business = TRUE
      GROUP BY customer_number
    )`);
  }

  const filter = getDrilldownFilter(covenant);
  ctes.push(`covenant_agreements AS (
    SELECT agreement_number
    FROM ${PPR_TABLE}
    WHERE _snapshot_date = @date AND ${filter}
  )`);

  const sql = `
    WITH ${ctes.join(",\n")}
    SELECT p.*
    FROM ${PPR_TABLE} p
    INNER JOIN covenant_agreements ca ON p.agreement_number = ca.agreement_number
    WHERE p._snapshot_date = @date
    ORDER BY p.agreement_number
    LIMIT 25000
  `;

  return runQuery<Record<string, unknown>>(sql, { date });
}

// ─── Analytics PPR export ───────────────────────────────────────────────────────

const ANALYTICS_BAND_FILTERS: Record<string, Record<string, string>> = {
  tu_score: {
    "< 551":   "(transunion_score >= 0 AND transunion_score <= 900 AND transunion_score < 551)",
    "551–600": "(transunion_score >= 551 AND transunion_score < 601)",
    "601–650": "(transunion_score >= 601 AND transunion_score < 651)",
    "651–700": "(transunion_score >= 651 AND transunion_score < 701)",
    "701–750": "(transunion_score >= 701 AND transunion_score < 751)",
    "751+":    "(transunion_score >= 751 AND NOT (transunion_score < 0 OR transunion_score > 900))",
    "N/A":     "(transunion_score < 0 OR transunion_score > 900)",
  },
  raylo_score: {
    "No Score": "raylo_score IS NULL",
    "< 500":    "(raylo_score IS NOT NULL AND raylo_score < 500)",
    "500–549":  "(raylo_score >= 500 AND raylo_score < 550)",
    "550–599":  "(raylo_score >= 550 AND raylo_score < 600)",
    "600–649":  "(raylo_score >= 600 AND raylo_score < 650)",
    "650+":     "raylo_score >= 650",
  },
  arrears: {
    "Current":     "payments_in_arrears = 0",
    "1 Payment":   "payments_in_arrears = 1",
    "2 Payments":  "payments_in_arrears = 2",
    "3+ Payments": "payments_in_arrears >= 3",
  },
  eligibility: {
    "Eligible":   "eligible_receivable_flag = 1",
    "Ineligible": "eligible_receivable_flag = 0",
  },
  business: {
    "Consumer":          "for_business IS NOT TRUE",
    "SME \u2013 Unregulated": "for_business IS TRUE AND structure_type IN ('limited_company','limited_liability_partnership')",
    "SME \u2013 Regulated":   "for_business IS TRUE AND structure_type NOT IN ('limited_company','limited_liability_partnership')",
  },
  inelig_reason: {
    "2+ Payments in Arrears":  "not_greater_than_2_pia_flag = 0",
    "TU Score":                "transunion_score_flag = 0",
    "Raylo Score":             "raylo_score_flag = 0",
    "Asset Returned":          "asset_return_flag = 0",
    "Defaulted":               "not_defaulted_flag = 0",
    "Settled":                 "is_settled_flag = 0",
    "Non-Qualifying Equipment":"qualifying_equipment_type_flag = 1",
    "Term > 36m":              "max_original_term_36_flag = 0",
    "NOSIAS":                  "non_remediated_nosias_flag = 0",
    "Deceased":                "deceased_flag = 0",
    "Own Book":                "rgl_own_book_perch_flag = 0",
    "FPC Provider":            "eligible_fpc_provider_flag = 0",
    "Ltd Company Ineligible":  "eligible_ltd_company_flag = 0",
    "Balance Max":             "origination_balance_max_flag = 0",
    "Employee":                "not_an_employee_flag = 0",
    "Withdrawn":               "withdrawn_receivable_flag = 0",
  },
  seasoning: {
    "0–6m": "DATE_DIFF(PARSE_DATE('%Y-%m-%d', @date), agreement_started_date, MONTH) < 6",
    "6–12m": "(DATE_DIFF(PARSE_DATE('%Y-%m-%d', @date), agreement_started_date, MONTH) >= 6 AND DATE_DIFF(PARSE_DATE('%Y-%m-%d', @date), agreement_started_date, MONTH) < 12)",
    "1–2y":  "(DATE_DIFF(PARSE_DATE('%Y-%m-%d', @date), agreement_started_date, MONTH) >= 12 AND DATE_DIFF(PARSE_DATE('%Y-%m-%d', @date), agreement_started_date, MONTH) < 24)",
    "2–3y":  "(DATE_DIFF(PARSE_DATE('%Y-%m-%d', @date), agreement_started_date, MONTH) >= 24 AND DATE_DIFF(PARSE_DATE('%Y-%m-%d', @date), agreement_started_date, MONTH) < 36)",
    "3y+":   "DATE_DIFF(PARSE_DATE('%Y-%m-%d', @date), agreement_started_date, MONTH) >= 36",
  },
};

export async function queryAnalyticsPPRExport(
  date: string,
  population: string,
  chart?: string,
  band?: string,
  book?: string,
  funder?: string,
  bizTypes?: string[],
  deviceType?: string,
  manufacturer?: string,
  narrow = false, // true = drilldown columns only (JSON); false = SELECT * (CSV)
  agreementType?: string,
): Promise<Record<string, unknown>[]> {
  const queryParams: Record<string, unknown> = { date };
  let W = `_snapshot_date = @date`;
  // inelig_reason chart counts from the whole book (no fundable filter), so skip population filters
  if (chart !== "inelig_reason") {
    if (population !== "ineligible" && population !== "total") W += ` AND fundable_receivable_flag = 1`;
    if (population === "eligible")   W += ` AND eligible_receivable_flag = 1`;
    if (population === "exception")  W += ` AND exception_receivable_flag = 1`;
    if (population === "ineligible") W += ` AND ineligible_flag = 1`;
  }
  if (book === "ar")       W += ` AND (assetco_receivable = 1 OR retained_receivable = 1)`;
  if (book === "assetco")  W += ` AND assetco_receivable = 1`;
  if (book === "retained") W += ` AND retained_receivable = 1`;
  if (funder) { queryParams.funder = funder; W += ` AND current_funder_name = @funder`; }
  if (bizTypes && bizTypes.length > 0 && bizTypes.length < 3) {
    const parts: string[] = [];
    if (bizTypes.includes("consumer"))  parts.push(`for_business IS NOT TRUE`);
    if (bizTypes.includes("sme_unreg")) parts.push(`(for_business = TRUE AND structure_type IN ('limited_company','limited_liability_partnership'))`);
    if (bizTypes.includes("sme_reg"))   parts.push(`(for_business = TRUE AND structure_type NOT IN ('limited_company','limited_liability_partnership'))`);
    if (parts.length) W += ` AND (${parts.join(" OR ")})`;
  }
  if (deviceType)        { queryParams.deviceType = deviceType;         W += ` AND asset_category = @deviceType`; }
  if (manufacturer)      { queryParams.manufacturer = manufacturer;     W += ` AND merchant_name = @manufacturer`; }
  if (agreementType)     { queryParams.agreementType = agreementType;   W += ` AND agreement_type = @agreementType`; }

  if (chart && band) {
    const staticMap = ANALYTICS_BAND_FILTERS[chart];
    if (staticMap) {
      const filter = staticMap[band];
      if (filter) W += ` AND ${filter}`;
    } else if (chart === "asset_category") {
      queryParams.band = band;
      W += ` AND asset_category = @band`;
    } else if (chart === "manufacturer") {
      queryParams.band = band;
      W += ` AND manufacturer = @band`;
    } else if (chart === "term") {
      const termNum = parseInt(band.replace(/m$/i, ""), 10);
      if (!isNaN(termNum)) {
        queryParams.termNum = termNum;
        W += ` AND loan_term_months = @termNum`;
      }
    }
  }

  const selectCols = narrow
    ? `agreement_number, display_name, merchant_name, asset_category, for_business,
       outstanding_principal_balance, current_residual_value_net, advance_rate,
       transunion_score, current_funder_name`
    : `*`;

  const sql = `
    SELECT ${selectCols}
    FROM ${PPR_TABLE}
    WHERE ${W}
    ORDER BY agreement_number
    LIMIT 25000
  `;

  return runQuery<Record<string, unknown>>(sql, queryParams);
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

/** BQ returns NUMERIC as strings and DATE as { value: "YYYY-MM-DD" }. Normalise. */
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

// ─── Staleness check ───────────────────────────────────────────────────────────

export async function queryLatestSnapshotDate(): Promise<string> {
  const sql = `
    SELECT FORMAT_DATE('%Y-%m-%d', MAX(_snapshot_date)) AS latest_date
    FROM ${PPR_TABLE}
  `;
  const rows = await runQuery<{ latest_date: string }>(sql);
  return rows[0]?.latest_date ?? "";
}
