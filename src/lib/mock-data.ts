import { CovenantSnapshot, BridgeRow, DrilldownRow, KPIListingRow, AgreementSnapshotRow, DataQualityRow } from "@/types";

// Real data points from the brief (4 snapshots)
const ANCHOR_POINTS: CovenantSnapshot[] = [
  {"_snapshot_date":"2026-02-19","total_fundable_opb":83837861,"total_discounted_rv":35423975,"sme_fundable":3099201,"largest_vendor":"Sony PlayStation Flex","c_pct":3.2,"e_pct":110.22,"a_pct":4.98,"b_pct":21.26,"f_pct":41.47,"g_pct":42.25,"h_pct":0.6,"i_pct":51.58,"j_pct":4.2,"k_pct":1.32,"l_pct":1.99,"m_pct":14.49,"n_pct":0.11,"o_pct":3.7,"p_pct":8.56,"q_pct":18.67,"r_pct":29.32,"s_pct":10.65,"bb_limit_retained":5550990,"bb_limit_assetco":77625163,"retained_total_ineligible":609862,"assetco_total_ineligible":5812496},
  {"_snapshot_date":"2026-02-18","total_fundable_opb":83719498,"total_discounted_rv":35372643,"sme_fundable":3093665,"largest_vendor":"Sony PlayStation Flex","c_pct":3.19,"e_pct":110.51,"a_pct":4.97,"b_pct":21.26,"f_pct":41.48,"g_pct":42.25,"h_pct":0.6,"i_pct":51.47,"j_pct":4.2,"k_pct":1.32,"l_pct":1.99,"m_pct":14.49,"n_pct":0.1,"o_pct":3.7,"p_pct":8.56,"q_pct":18.67,"r_pct":29.35,"s_pct":10.68,"bb_limit_retained":5335296,"bb_limit_assetco":77737532,"retained_total_ineligible":602923,"assetco_total_ineligible":5755725},
  {"_snapshot_date":"2026-02-17","total_fundable_opb":83604495,"total_discounted_rv":35311713,"sme_fundable":3086997,"largest_vendor":"Sony PlayStation Flex","c_pct":3.18,"e_pct":110.77,"a_pct":4.98,"b_pct":21.27,"f_pct":41.46,"g_pct":42.24,"h_pct":0.59,"i_pct":51.39,"j_pct":4.2,"k_pct":1.33,"l_pct":1.98,"m_pct":14.47,"n_pct":0.1,"o_pct":3.69,"p_pct":8.59,"q_pct":18.7,"r_pct":29.24,"s_pct":10.54,"bb_limit_retained":5145998,"bb_limit_assetco":77808068,"retained_total_ineligible":599347,"assetco_total_ineligible":5758080},
  {"_snapshot_date":"2026-01-31","total_fundable_opb":81935332,"total_discounted_rv":34682839,"sme_fundable":2934557,"largest_vendor":"Sony PlayStation Flex","c_pct":3.11,"e_pct":116.01,"a_pct":4.88,"b_pct":21.28,"f_pct":41.26,"g_pct":42.33,"h_pct":0.52,"i_pct":50.45,"j_pct":4.21,"k_pct":1.33,"l_pct":2.0,"m_pct":14.33,"n_pct":0.06,"o_pct":3.58,"p_pct":8.79,"q_pct":18.86,"r_pct":28.92,"s_pct":10.06,"bb_limit_retained":1432258,"bb_limit_assetco":79908008,"retained_total_ineligible":531326,"assetco_total_ineligible":5245743},
];

const NUMERIC_KEYS: (keyof CovenantSnapshot)[] = [
  "total_fundable_opb", "total_discounted_rv", "sme_fundable",
  "c_pct", "e_pct", "a_pct", "b_pct", "f_pct", "g_pct", "h_pct",
  "i_pct", "j_pct", "k_pct", "l_pct", "m_pct", "n_pct", "o_pct",
  "p_pct", "q_pct", "r_pct", "s_pct",
  "bb_limit_retained", "bb_limit_assetco",
  "retained_total_ineligible", "assetco_total_ineligible",
];

function interpolateSnapshots(): CovenantSnapshot[] {
  const jan31 = ANCHOR_POINTS[3]; // 2026-01-31
  const feb17 = ANCHOR_POINTS[2]; // 2026-02-17

  const interpolated: CovenantSnapshot[] = [];

  // Generate Feb 1 through Feb 16 by interpolating between Jan 31 and Feb 17
  for (let day = 1; day <= 16; day++) {
    const t = day / 17; // 1/17 for Feb 1, 16/17 for Feb 16
    const dateStr = `2026-02-${String(day).padStart(2, "0")}`;

    const snapshot: Record<string, unknown> = {
      _snapshot_date: dateStr,
      largest_vendor: "Sony PlayStation Flex",
    };

    for (const key of NUMERIC_KEYS) {
      const v0 = jan31[key] as number;
      const v1 = feb17[key] as number;
      const interpolatedValue = v0 + (v1 - v0) * t;

      // Round percentages to 2dp, large numbers to whole
      if (key.endsWith("_pct")) {
        snapshot[key] = Math.round(interpolatedValue * 100) / 100;
      } else {
        snapshot[key] = Math.round(interpolatedValue);
      }
    }

    interpolated.push(snapshot as unknown as CovenantSnapshot);
  }

  return interpolated;
}

// Build full 20-day dataset, most recent first
export const MOCK_COVENANT_DATA: CovenantSnapshot[] = [
  ANCHOR_POINTS[0], // Feb 19
  ANCHOR_POINTS[1], // Feb 18
  ANCHOR_POINTS[2], // Feb 17
  ...interpolateSnapshots().reverse(), // Feb 16 down to Feb 1
  ANCHOR_POINTS[3], // Jan 31
];

// Bridge data (Jan 31 -> Feb 18), verified real output
export const MOCK_BRIDGE_DATA: BridgeRow[] = [
  {"sort":1,"line":"Opening BBL","retained_bbl":1432257.79,"assetco_bbl":79908007.82,"total_bbl":81340265.60,"cnt":null,"avg_bbl":null},
  {"sort":2,"line":"(+) Month N Originations","retained_bbl":null,"assetco_bbl":null,"total_bbl":4317573.81,"cnt":7301,"avg_bbl":591.37},
  {"sort":3,"line":"(-) Cooling-off Cancellations","retained_bbl":null,"assetco_bbl":null,"total_bbl":-149797.02,"cnt":235,"avg_bbl":637.43},
  {"sort":4,"line":"(-) Other Cancellations","retained_bbl":null,"assetco_bbl":null,"total_bbl":-661443.00,"cnt":2166,"avg_bbl":305.36},
  {"sort":5,"line":"(-) Amortisation Backbook","retained_bbl":null,"assetco_bbl":null,"total_bbl":-1212782.42,"cnt":205837,"avg_bbl":-5.89},
  {"sort":6,"line":"(-) Amortisation Month N Cohort","retained_bbl":null,"assetco_bbl":null,"total_bbl":-74682.16,"cnt":6921,"avg_bbl":null},
  {"sort":7,"line":"(-) Ineligible Originations","retained_bbl":null,"assetco_bbl":null,"total_bbl":-93819.78,"cnt":145,"avg_bbl":647.03},
  {"sort":8,"line":"    SME Ineligible","retained_bbl":null,"assetco_bbl":null,"total_bbl":-24920.79,"cnt":30,"avg_bbl":null},
  {"sort":9,"line":"    Other Ineligible","retained_bbl":null,"assetco_bbl":null,"total_bbl":-68898.99,"cnt":115,"avg_bbl":null},
  {"sort":10,"line":"    Non-SME Mandatory Enrolment","retained_bbl":null,"assetco_bbl":null,"total_bbl":-2585.65,"cnt":5,"avg_bbl":null},
  {"sort":11,"line":"(+) Decrease in Ineligibles (cures)","retained_bbl":null,"assetco_bbl":null,"total_bbl":133798.63,"cnt":601,"avg_bbl":222.63},
  {"sort":12,"line":"    Cures from settled date removal","retained_bbl":null,"assetco_bbl":null,"total_bbl":81550.51,"cnt":454,"avg_bbl":null},
  {"sort":13,"line":"(-) Increase in Ineligibles","retained_bbl":null,"assetco_bbl":null,"total_bbl":-541055.47,"cnt":2091,"avg_bbl":258.76},
  {"sort":14,"line":"(+) Newly Eligible (Not Month N)","retained_bbl":null,"assetco_bbl":null,"total_bbl":14769.42,"cnt":24,"avg_bbl":null},
  {"sort":15,"line":"Closing BBL","retained_bbl":5335295.85,"assetco_bbl":77737531.76,"total_bbl":83072827.61,"cnt":null,"avg_bbl":null},
  {"sort":21,"line":"Month N Originations","retained_bbl":null,"assetco_bbl":null,"total_bbl":null,"cnt":7301,"avg_bbl":null},
  {"sort":22,"line":"Live Book (no settled)","retained_bbl":null,"assetco_bbl":null,"total_bbl":null,"cnt":7090,"avg_bbl":null},
  {"sort":23,"line":"Total Cancellations","retained_bbl":null,"assetco_bbl":null,"total_bbl":null,"cnt":2401,"avg_bbl":null},
  {"sort":24,"line":"Cures","retained_bbl":null,"assetco_bbl":null,"total_bbl":null,"cnt":601,"avg_bbl":null},
  {"sort":25,"line":"Defaults","retained_bbl":null,"assetco_bbl":null,"total_bbl":null,"cnt":2091,"avg_bbl":null},
  {"sort":26,"line":"Cooling-off Cancellations","retained_bbl":null,"assetco_bbl":null,"total_bbl":null,"cnt":235,"avg_bbl":null},
  {"sort":31,"line":"Avg. Origination (BBL)","retained_bbl":null,"assetco_bbl":null,"total_bbl":578.02,"cnt":null,"avg_bbl":null},
  {"sort":32,"line":"Avg. Amortisation (BBL)","retained_bbl":null,"assetco_bbl":null,"total_bbl":-5.89,"cnt":null,"avg_bbl":null},
  {"sort":33,"line":"Avg. Cancellation (BBL)","retained_bbl":null,"assetco_bbl":null,"total_bbl":305.36,"cnt":null,"avg_bbl":null},
  {"sort":34,"line":"Avg. Cure (BBL)","retained_bbl":null,"assetco_bbl":null,"total_bbl":222.63,"cnt":null,"avg_bbl":null},
  {"sort":35,"line":"Avg. Default (BBL)","retained_bbl":null,"assetco_bbl":null,"total_bbl":258.76,"cnt":null,"avg_bbl":null},
  {"sort":36,"line":"Avg. Cooling-off","retained_bbl":null,"assetco_bbl":null,"total_bbl":637.43,"cnt":null,"avg_bbl":null},
  {"sort":37,"line":"Cooling-off %","retained_bbl":null,"assetco_bbl":null,"total_bbl":9.79,"cnt":null,"avg_bbl":null},
];

export const MOCK_DATES: string[] = MOCK_COVENANT_DATA.map((d) => d._snapshot_date);

const ASSET_CATEGORIES = ["Phone", "Console", "TV", "Tablet", "Wearable", "Laptop"];
const MERCHANTS = ["Sony PlayStation Flex", "Samsung Direct", "Raylo Direct", "Apple via Raylo"];
const SME_COVENANTS = new Set(["O", "P", "Q", "R", "S"]);

export function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807 + 0) % 2147483647;
    return s / 2147483647;
  };
}

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function generateMockDrilldown(covenant: string, date: string): DrilldownRow[] {
  const rand = seededRandom(hashCode(`${covenant}-${date}`));
  const isSme = SME_COVENANTS.has(covenant);
  const rows: DrilldownRow[] = [];

  for (let i = 0; i < 50; i++) {
    const tuScore = Math.round(400 + rand() * 300);
    const balance = Math.round((200 + rand() * 1300) * 100) / 100;
    const ar = rand() > 0.3 ? 1.0 : rand() > 0.5 ? 0.1 : 0;
    const bbl = balance * ar;

    rows.push({
      agreement_number: `AGR-2024-${String(10000 + Math.round(rand() * 89999)).slice(0, 5)}`,
      customer_number: `CUST-${String(10000 + Math.round(rand() * 89999)).slice(0, 5)}`,
      transunion_score: tuScore,
      asset_category: ASSET_CATEGORIES[Math.floor(rand() * ASSET_CATEGORIES.length)],
      merchant_name: MERCHANTS[Math.floor(rand() * MERCHANTS.length)],
      display_name: `Customer ${i + 1}`,
      for_business: isSme ? true : rand() > 0.85,
      fundable_receivables_balance: balance,
      total_bbl: Math.round(bbl * 100) / 100,
      advance_rate: ar,
    });
  }

  return rows;
}

export function generateMockKPIListing(kpiKey: string, date: string): KPIListingRow[] {
  const rand = seededRandom(hashCode(`kpi-${kpiKey}-${date}`));
  const rows: KPIListingRow[] = [];

  for (let i = 0; i < 50; i++) {
    const balance = Math.round((200 + rand() * 1300) * 100) / 100;
    const ar = rand() > 0.3 ? 1.0 : rand() > 0.5 ? 0.1 : 0;
    const bblTotal = Math.round(balance * ar * 100) / 100;
    const retainedRatio = rand() * 0.15;

    rows.push({
      agreement_number: `AGR-2024-${String(10000 + Math.round(rand() * 89999)).slice(0, 5)}`,
      customer_number: `CUST-${String(10000 + Math.round(rand() * 89999)).slice(0, 5)}`,
      transunion_score: Math.round(400 + rand() * 300),
      asset_category: ASSET_CATEGORIES[Math.floor(rand() * ASSET_CATEGORIES.length)],
      merchant_name: MERCHANTS[Math.floor(rand() * MERCHANTS.length)],
      display_name: `Customer ${i + 1}`,
      for_business: rand() > 0.85,
      fundable_receivables_balance: balance,
      bbl_retained: Math.round(bblTotal * retainedRatio * 100) / 100,
      bbl_assetco: Math.round(bblTotal * (1 - retainedRatio) * 100) / 100,
      bbl_total: bblTotal,
      discounted_rv: Math.round(balance * 0.42 * 100) / 100,
      advance_rate: ar,
    });
  }

  return rows;
}

// --- Agreement Timeline Mock Data ---

function makeBaseFlags(): Record<string, number> {
  return {
    is_settled_flag: 0,
    rgl_own_book_perch_flag: 1,
    not_greater_than_2_pia_flag: 1,
    not_defaulted_flag: 1,
    transunion_score_flag: 1,
    raylo_score_flag: 1,
    eligible_equipment_type_flag: 1,
    qualifying_equipment_type_flag: 0,
    mandatory_fpa_notification_flag: 1,
    non_enrolment_exclusion_flag: 0,
    max_original_term_36_flag: 1,
    origination_balance_max_flag: 1,
    not_an_employee_flag: 1,
    non_remediated_nosias_flag: 0,
    deceased_flag: 0,
    eligible_fpc_provider_flag: 1,
    eligible_ltd_company_flag: 1,
    asset_return_flag: 0,
    withdrawn_receivable_flag: 0,
    designated_ineligible_flag: 0,
  };
}

export function generateMockTimeline(
  agreementNumber: string,
  _date1: string,
  _date2: string
): AgreementSnapshotRow[] {
  // Always return the canonical mock agreement for "AGR-2025-00001"
  // For any other agreement, return a simpler 20-day amortisation
  const isCanonical = agreementNumber === "AGR-2025-00001";

  const rows: AgreementSnapshotRow[] = [];
  const dates = MOCK_DATES.slice().reverse(); // chronological: Jan 31 -> Feb 19

  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    const dayNum = i + 1;
    const flags = makeBaseFlags();

    let advanceRate: number;
    let bblTotal: number;
    let fundable: number;
    const settledDate: string | null = null;

    if (isCanonical) {
      // Days 1-10: Fundable, AR=100%, BBL amortising from £550 to £520
      // Day 11: Default — AR drops to 0%, not_defaulted_flag 1→0
      // Days 12-15: Ineligible, AR=0%, BBL=£0
      // Day 16: Cure — AR back to 100%, not_defaulted_flag 0→1, BBL=£505
      // Days 17-20: Fundable, amortising from £505 to £495
      if (dayNum <= 10) {
        advanceRate = 1.0;
        bblTotal = 550 - (dayNum - 1) * 3.33;
        fundable = 1;
      } else if (dayNum === 11) {
        advanceRate = 0;
        bblTotal = 0;
        fundable = 0;
        flags.not_defaulted_flag = 0;
        flags.not_greater_than_2_pia_flag = 0;
      } else if (dayNum >= 12 && dayNum <= 15) {
        advanceRate = 0;
        bblTotal = 0;
        fundable = 0;
        flags.not_defaulted_flag = 0;
        flags.not_greater_than_2_pia_flag = 0;
      } else if (dayNum === 16) {
        advanceRate = 1.0;
        bblTotal = 505;
        fundable = 1;
      } else {
        advanceRate = 1.0;
        bblTotal = 505 - (dayNum - 16) * 2.5;
        fundable = 1;
      }
    } else {
      // Generic: simple amortisation
      advanceRate = 1.0;
      bblTotal = 600 - i * 3;
      fundable = 1;
    }

    bblTotal = Math.round(bblTotal * 100) / 100;

    rows.push({
      _snapshot_date: date,
      agreement_number: agreementNumber,
      current_funder_name: "Quilam Securitisation",
      agreement_started_date: "2025-11-15",
      settled_date: settledDate,
      principal_net_total_due: 599.99,
      loan_term_months: 24,
      for_business: false,
      transunion_score: 652,
      asset_category: isCanonical ? "Console" : "Phone",
      display_name: isCanonical ? "Sony PlayStation 5" : "iPhone 15 Pro",
      merchant_name: isCanonical ? "Sony PlayStation Flex" : "Apple via Raylo",
      fpc_provider: "MTR",
      advance_rate: advanceRate,
      fundable_receivable_flag: fundable,
      eligible_receivable_flag: fundable,
      qualifying_receivable_flag: 0,
      exception_receivable_flag: 0,
      ineligible_flag: fundable === 1 ? 0 : 1,
      fundable_receivables_balance: fundable === 1 ? 599.99 : 0,
      bbl_retained: 0,
      bbl_assetco: bblTotal,
      bbl_total: bblTotal,
      discounted_rv: 180.0,
      retained_receivable: 0,
      assetco_receivable: 1,
      ...flags,
    } as AgreementSnapshotRow);
  }

  return rows;
}

// ─── Data Quality Mock Data ─────────────────────────────────────────────────

/** [columnName, baseMagnitude] — real values from BQ snapshot 2026-02-19 */
const MOCK_DQ_COLUMNS: [string, number][] = [
  // Quilam-Specific
  ["interest_rate_50_plus", 268],
  ["hb_quilam_asset", 207179],
  ["tu_score_below_530", 312],
  ["hb_origination_bal_test", 4],
  ["quilam_r_score_test", 356],
  ["quilam_origination_bal_test", 20],
  ["secondary_rental_end_30_days", 5302],
  // Core Data Completeness
  ["customer_number", 0],
  ["raylo_customer_id", 0],
  ["servicer_name", 0],
  ["backup_servicer_name", 0],
  ["originator", 0],
  ["current_funder_name", 0],
  ["transunion_score", 54],
  ["credit_bureau", 0],
  ["income_verification", 0],
  ["origination_date", 0],
  ["agreement_started_date", 0],
  ["first_payment_date", 0],
  ["maturation_date", 0],
  ["loan_term_months", 3],
  ["due_day", 0],
  ["agreement_currency", 0],
  // Financial Data
  ["agreement_amount_net_total_due", 0],
  ["principal_and_interest_net_total_due", 0],
  ["principal_net_total_due", 0],
  ["interest_net_total_due", 0],
  ["fees_net_total_due", 72],
  ["insurance", 0],
  ["original_principal_interest_installment_net", 0],
  ["total_amount_net_paid", 0],
  ["principal_interest_net_paid", 0],
  ["principal_net_paid", 0],
  ["interest_net_paid", 0],
  ["fees_net_paid", 0],
  ["outstanding_principal_interest_net", 0],
  ["outstanding_principal_net", 0],
  ["outstanding_interest_net", 0],
  ["outstanding_fees_net", 0],
  ["current_residual_value_net_a", 0],
  ["current_residual_value_net_b", 0],
  ["number_of_installments_paid", 0],
  ["rebate_principal_interest_net", 0],
  ["rebate_principal_net", 0],
  ["rebate_interest_net", 0],
  ["rebate_fees_net", 0],
  ["principal_interest_net_paid_this_month", 0],
  ["principal_net_paid_this_month", 0],
  ["interest_net_paid_this_month", 0],
  ["fees_net_paid_this_month", 0],
  ["fees_late_payment_net_paid_this_month", 0],
  // Agreement Details
  ["scheduled_frequency", 0],
  ["amortisation_type", 0],
  ["interest_rate", 0],
  ["interest_rate_basis", 0],
  ["current_payment_method", 0],
  ["display_name", 3],
  ["manufacturer_code", 3],
  ["origination_channel", 0],
  ["customer_type", 0],
  ["product_type", 0],
  ["agreement_type", 3],
  ["raylo_score", 0],
  ["asset_category", 3],
  ["merchant_name", 3],
  ["risk_based_price", 3],
  ["monthly_installment_gross", 0],
  // Arrears & Default
  ["arrears_history", 6493],
  ["agreement_has_been_in_arrears", 0],
  ["payments_in_arrears", 0],
  ["arrears_total_amount_net", 0],
  ["arrears_principal_and_interest_net", 0],
  ["arrears_principal_net", 0],
  ["arrears_interest_net", 0],
  ["arrears_fees_net", 0],
  ["total_write_off_principal", 0],
  ["total_write_off_interest", 0],
  ["current_default_status", 0],
  ["fraud", 0],
  ["bankruptcy_IVA", 0],
  ["borrower_defaulted_other", 0],
  ["accrued_interest", 0],
  ["agreement_ever_funded_by_RGL_quilam_or_hb", 0],
  ["agreement_ever_funded_by_honey_bear", 0],
  ["EPD", 0],
  ["EPD_outstanding_principal_net", 44482],
  ["EPD_cooling_off_agreement", 0],
  ["defaulted_on_ref_date", 0],
  ["outstanding_principal_ref_date", 44482],
  ["monthly_rolling_financed_outstanding_principal_net", 0],
  // Geography
  ["nuts1", 1081],
  ["nuts2", 1081],
  ["settled_date", 0],
  // SME
  ["missing_business_info", 2],
  // Asset Lifecycle
  ["asset_graded_not_settled", 6398],
  ["asset_graded_not_settled_greater_than_30_days", 3943],
  ["asset_graded_not_returned", 0],
  ["asset_returned_not_graded", 90],
  ["asset_returned_not_graded_within_7_days", 10],
  ["asset_graded_before_returned", 0],
  ["asset_graded_8_plus_days_post_return", 51],
  ["asset_returned_not_settled", 6488],
];

export function generateMockDataQuality(days: number): DataQualityRow[] {
  const rand = seededRandom(hashCode("dq-mock-v1"));
  const rows: DataQualityRow[] = [];
  const cap = Math.min(days, 60);

  for (let i = 0; i < cap; i++) {
    const utc = new Date(Date.UTC(2026, 1, 19 - i));
    const dateStr = utc.toISOString().slice(0, 10);

    const row: DataQualityRow = { _snapshot_date: dateStr };

    for (const [col, base] of MOCK_DQ_COLUMNS) {
      if (base === 0) {
        row[col] = rand() < 0.03 ? Math.floor(rand() * 3) : 0;
      } else if (base <= 10) {
        row[col] = Math.max(0, Math.round(base + (rand() - 0.5) * 2));
      } else if (base <= 1000) {
        const noise = (rand() - 0.5) * base * 0.1;
        const trend = i * base * 0.002;
        row[col] = Math.max(0, Math.round(base + noise + trend));
      } else {
        const noise = (rand() - 0.5) * base * 0.04;
        const trend = i * base * 0.001;
        row[col] = Math.max(0, Math.round(base + noise + trend));
      }
    }

    rows.push(row);
  }

  return rows;
}
