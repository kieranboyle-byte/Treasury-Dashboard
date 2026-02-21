import { DataQualityRow, DQSeverity } from "@/types";

// ─── Dashboard Columns (the 15 key tests shown as charts) ──────────────────

/** The 15 key tests shown as charts on the main dashboard view */
export const DASHBOARD_COLUMNS: string[] = [
  "transunion_score",
  "tu_score_below_530",
  "missing_business_info",
  "asset_graded_not_settled_greater_than_30_days",
  "asset_returned_not_graded",
  "asset_returned_not_graded_within_7_days",
  "asset_graded_not_returned",
  "asset_graded_8_plus_days_post_return",
  "asset_graded_before_returned",
  "quilam_origination_bal_test",
  "hb_origination_bal_test",
  "quilam_r_score_test",
  "agreement_type",
  "loan_term_months",
  "nuts1",
];

// ─── Column Categories ──────────────────────────────────────────────────────

export interface DQCategory {
  id: string;
  name: string;
  columns: string[];
}

export const DQ_CATEGORIES: DQCategory[] = [
  {
    id: "quilam",
    name: "Quilam Tests",
    columns: [
      "interest_rate_50_plus",
      "hb_quilam_asset",
      "tu_score_below_530",
      "hb_origination_bal_test",
      "quilam_r_score_test",
      "quilam_origination_bal_test",
      "secondary_rental_end_30_days",
    ],
  },
  {
    id: "core",
    name: "Core Data",
    columns: [
      "customer_number",
      "raylo_customer_id",
      "servicer_name",
      "backup_servicer_name",
      "originator",
      "current_funder_name",
      "credit_bureau",
      "income_verification",
      "origination_date",
      "agreement_started_date",
      "first_payment_date",
      "maturation_date",
      "loan_term_months",
      "due_day",
      "agreement_currency",
    ],
  },
  {
    id: "financial",
    name: "Financial",
    columns: [
      "agreement_amount_net_total_due",
      "principal_and_interest_net_total_due",
      "principal_net_total_due",
      "interest_net_total_due",
      "fees_net_total_due",
      "insurance",
      "original_principal_interest_installment_net",
      "total_amount_net_paid",
      "principal_interest_net_paid",
      "principal_net_paid",
      "interest_net_paid",
      "fees_net_paid",
      "outstanding_principal_interest_net",
      "outstanding_principal_net",
      "outstanding_interest_net",
      "outstanding_fees_net",
      "current_residual_value_net_a",
      "current_residual_value_net_b",
      "number_of_installments_paid",
      "rebate_principal_interest_net",
      "rebate_principal_net",
      "rebate_interest_net",
      "rebate_fees_net",
      "principal_interest_net_paid_this_month",
      "principal_net_paid_this_month",
      "interest_net_paid_this_month",
      "fees_net_paid_this_month",
      "fees_late_payment_net_paid_this_month",
    ],
  },
  {
    id: "agreement",
    name: "Agreement",
    columns: [
      "scheduled_frequency",
      "amortisation_type",
      "interest_rate",
      "interest_rate_basis",
      "current_payment_method",
      "display_name",
      "manufacturer_code",
      "origination_channel",
      "customer_type",
      "product_type",
      "agreement_type",
      "raylo_score",
      "asset_category",
      "merchant_name",
      "risk_based_price",
      "monthly_installment_gross",
    ],
  },
  {
    id: "arrears",
    name: "Arrears & Default",
    columns: [
      "arrears_history",
      "agreement_has_been_in_arrears",
      "payments_in_arrears",
      "arrears_total_amount_net",
      "arrears_principal_and_interest_net",
      "arrears_principal_net",
      "arrears_interest_net",
      "arrears_fees_net",
      "total_write_off_principal",
      "total_write_off_interest",
      "current_default_status",
      "fraud",
      "bankruptcy_IVA",
      "borrower_defaulted_other",
      "accrued_interest",
      "agreement_ever_funded_by_RGL_quilam_or_hb",
      "agreement_ever_funded_by_honey_bear",
      "EPD",
      "EPD_outstanding_principal_net",
      "EPD_cooling_off_agreement",
      "defaulted_on_ref_date",
      "outstanding_principal_ref_date",
      "monthly_rolling_financed_outstanding_principal_net",
    ],
  },
  {
    id: "geography",
    name: "Geography",
    columns: ["transunion_score", "nuts1", "nuts2", "settled_date"],
  },
  {
    id: "sme",
    name: "SME",
    columns: ["missing_business_info"],
  },
  {
    id: "asset",
    name: "Asset Lifecycle",
    columns: [
      "asset_graded_not_settled",
      "asset_graded_not_settled_greater_than_30_days",
      "asset_graded_not_returned",
      "asset_returned_not_graded",
      "asset_returned_not_graded_within_7_days",
      "asset_graded_before_returned",
      "asset_graded_8_plus_days_post_return",
      "asset_returned_not_settled",
    ],
  },
];

// Reverse lookup: column → category name
const _columnToCategory = new Map<string, string>();
for (const cat of DQ_CATEGORIES) {
  for (const col of cat.columns) {
    _columnToCategory.set(col, cat.name);
  }
}

export function getCategoryForColumn(col: string): string {
  return _columnToCategory.get(col) ?? "Uncategorised";
}

// ─── Column Name Formatting ─────────────────────────────────────────────────

const SPECIAL_NAMES: Record<string, string> = {
  transunion_score: "TransUnion Score Over 710 Below 0",
  interest_rate_50_plus: "Interest Rate > 50%",
  tu_score_below_530: "TU Score Below 530 Not Renewal",
  hb_quilam_asset: "HB / Quilam Asset",
  hb_origination_bal_test: "HB Origination Balance",
  quilam_r_score_test: "Quilam R-Score Test",
  quilam_origination_bal_test: "Quilam Origination Balance",
  secondary_rental_end_30_days: "Secondary Rental End (30 Days)",
  asset_graded_not_settled: "Asset Graded Not Settled",
  asset_graded_not_settled_greater_than_30_days:
    "Asset Graded Not Settled (>30 Days)",
  asset_graded_not_returned: "Asset Graded Not Returned",
  asset_returned_not_graded: "Asset Returned Not Graded",
  asset_returned_not_graded_within_7_days:
    "Asset Returned Not Graded (7 Days)",
  asset_graded_before_returned: "Asset Graded Before Returned",
  asset_graded_8_plus_days_post_return: "Asset Graded >8 Days Post Return",
  asset_returned_not_settled: "Asset Returned Not Settled",
  missing_business_info: "Missing Business Info",
  EPD: "EPD",
  EPD_outstanding_principal_net: "EPD Outstanding Principal",
  EPD_cooling_off_agreement: "EPD Cooling-off Agreement",
  bankruptcy_IVA: "Bankruptcy / IVA",
  agreement_ever_funded_by_RGL_quilam_or_hb: "Ever Funded by RGL / Quilam / HB",
  agreement_ever_funded_by_honey_bear: "Ever Funded by Honey Bear",
  current_residual_value_net_a: "Current Residual Value (A)",
  current_residual_value_net_b: "Current Residual Value (B)",
};

export function formatColumnName(col: string): string {
  if (SPECIAL_NAMES[col]) return SPECIAL_NAMES[col];

  return col
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bSme\b/g, "SME")
    .replace(/\bBbl\b/g, "BBL")
    .replace(/\bTu\b/g, "TU")
    .replace(/\bRv\b/g, "RV")
    .replace(/\bOpb\b/g, "OPB")
    .replace(/\bFpc\b/g, "FPC")
    .replace(/\bPia\b/g, "PIA")
    .replace(/\bEpd\b/g, "EPD")
    .replace(/\bIva\b/g, "IVA")
    .replace(/\bRgl\b/g, "RGL")
    .replace(/\bHb\b/g, "HB");
}

// ─── Severity Logic ─────────────────────────────────────────────────────────

/** Line color based on latest failure count */
export function getLineSeverity(latestValue: number): DQSeverity {
  if (latestValue === 0) return "green";
  if (latestValue <= 50) return "amber";
  return "red";
}

/** Badge color (tighter thresholds) */
export function getBadgeSeverity(latestValue: number): DQSeverity {
  if (latestValue === 0) return "green";
  if (latestValue <= 10) return "amber";
  return "red";
}

export const SEVERITY_COLORS: Record<DQSeverity, string> = {
  green: "#4ade80",
  amber: "#fbbf24",
  red: "#f87171",
};

export const BADGE_STYLES: Record<DQSeverity, string> = {
  green: "bg-green-900/40 text-green-400 border-green-800",
  amber: "bg-amber-900/40 text-amber-400 border-amber-800",
  red: "bg-red-900/40 text-red-400 border-red-800",
};

// ─── KPI Computation ────────────────────────────────────────────────────────

export interface DQKPISummary {
  totalTests: number;
  testsWithFailures: number;
  testsAtZero: number;
  biggestMover: { column: string; delta: number } | null;
}

export function computeDQKPIs(
  data: DataQualityRow[],
  testColumns: string[]
): DQKPISummary {
  const totalTests = testColumns.length;

  if (data.length === 0) {
    return {
      totalTests,
      testsWithFailures: 0,
      testsAtZero: totalTests,
      biggestMover: null,
    };
  }

  const latest = data[0];
  // Only count columns that actually exist in the data
  const validColumns = testColumns.filter((col) => col in latest);
  let testsWithFailures = 0;
  let testsAtZero = 0;

  for (const col of validColumns) {
    const val = Number(latest[col]) || 0;
    if (val > 0) testsWithFailures++;
    else testsAtZero++;
  }
  // Columns missing from data are counted as "at zero" (no failures)
  testsAtZero += testColumns.length - validColumns.length;

  let biggestMover: { column: string; delta: number } | null = null;
  if (data.length >= 2) {
    const previous = data[1];
    let maxAbsDelta = 0;
    for (const col of validColumns) {
      const curr = Number(latest[col]) || 0;
      const prev = Number(previous[col]) || 0;
      const delta = curr - prev;
      if (Math.abs(delta) > maxAbsDelta) {
        maxAbsDelta = Math.abs(delta);
        biggestMover = { column: col, delta };
      }
    }
  }

  return { totalTests, testsWithFailures, testsAtZero, biggestMover };
}
