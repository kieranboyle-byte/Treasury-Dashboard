export interface CovenantDef {
  code: string;
  name: string;
  key: string;
  threshold: number;
  type: "Max";
  denominator: "total_fundable_opb" | "total_discounted_rv" | "sme_fundable" | null;
}

export interface CovenantSnapshot {
  _snapshot_date: string;
  total_fundable_opb: number;
  total_discounted_rv: number;
  sme_fundable: number;
  largest_vendor: string;
  c_pct: number;
  e_pct: number;
  a_pct: number;
  b_pct: number;
  f_pct: number;
  g_pct: number;
  h_pct: number;
  i_pct: number;
  j_pct: number;
  k_pct: number;
  l_pct: number;
  m_pct: number;
  n_pct: number;
  o_pct: number;
  p_pct: number;
  q_pct: number;
  r_pct: number;
  s_pct: number;
  bb_limit_retained: number;
  bb_limit_assetco: number;
  retained_total_ineligible: number;
  assetco_total_ineligible: number;
}

export type CovenantStatus = "BREACH" | "TIGHT" | "OK";

export interface CovenantRow {
  code: string;
  name: string;
  actual: number;
  threshold: number;
  headroom: number;
  status: CovenantStatus;
  sparklineData: { date: string; value: number }[];
  excessGbp: number | null; // £ value of excess when in breach
}

export interface DrilldownRow {
  agreement_number: string;
  customer_number: string;
  transunion_score: number | null;
  asset_category: string;
  merchant_name: string;
  display_name: string;
  for_business: boolean;
  fundable_receivables_balance: number;
  total_bbl: number;
  advance_rate: number;
}

export interface DrilldownResponse {
  covenant: string;
  date: string;
  rows: DrilldownRow[];
  totalCount: number;
  totalBalance: number;
}

export interface BridgeRow {
  sort: number;
  line: string;
  retained_bbl: number | null;
  assetco_bbl: number | null;
  total_bbl: number | null;
  cnt: number | null;
  avg_bbl: number | null;
}

export interface KPICardData {
  kpiKey: string;
  label: string;
  value: number;
  prefix?: string;
}

export interface KPIListingRow {
  agreement_number: string;
  customer_number: string;
  transunion_score: number | null;
  asset_category: string;
  merchant_name: string;
  display_name: string;
  for_business: boolean;
  fundable_receivables_balance: number;
  bbl_retained: number;
  bbl_assetco: number;
  bbl_total: number;
  discounted_rv: number;
  advance_rate: number;
}

export interface KPIListingResponse {
  kpi: string;
  date: string;
  rows: KPIListingRow[];
  totalCount: number;
  totalValue: number;
}

// --- Agreement Timeline ---

export interface AgreementSnapshotRow {
  _snapshot_date: string;
  agreement_number: string;
  current_funder_name: string;
  agreement_started_date: string;
  settled_date: string | null;
  principal_net_total_due: number;
  loan_term_months: number;
  for_business: boolean;
  transunion_score: number | null;
  asset_category: string;
  display_name: string;
  merchant_name: string;
  fpc_provider: string;
  advance_rate: number;
  /** 0 | 1 flag — whether the agreement is fundable */
  fundable_receivable_flag: number;
  /** 0 | 1 flag — whether the agreement is eligible */
  eligible_receivable_flag: number;
  /** 0 | 1 flag — whether the agreement is qualifying */
  qualifying_receivable_flag: number;
  /** 0 | 1 flag — whether the agreement has an exception */
  exception_receivable_flag: number;
  /** 0 | 1 flag — whether the agreement is ineligible */
  ineligible_flag: number;
  fundable_receivables_balance: number;
  bbl_retained: number;
  bbl_assetco: number;
  bbl_total: number;
  discounted_rv: number;
  retained_receivable: number;
  assetco_receivable: number;
  // Eligibility flags (all 0 | 1 from BigQuery INT64)
  /** 0 | 1 flag */ is_settled_flag: number;
  /** 0 | 1 flag */ rgl_own_book_perch_flag: number;
  /** 0 | 1 flag */ not_greater_than_2_pia_flag: number;
  /** 0 | 1 flag */ not_defaulted_flag: number;
  /** 0 | 1 flag */ transunion_score_flag: number;
  /** 0 | 1 flag */ raylo_score_flag: number;
  /** 0 | 1 flag */ eligible_equipment_type_flag: number;
  /** 0 | 1 flag */ qualifying_equipment_type_flag: number;
  /** 0 | 1 flag */ mandatory_fpa_notification_flag: number;
  /** 0 | 1 flag */ non_enrolment_exclusion_flag: number;
  /** 0 | 1 flag */ max_original_term_36_flag: number;
  /** 0 | 1 flag */ origination_balance_max_flag: number;
  /** 0 | 1 flag */ not_an_employee_flag: number;
  /** 0 | 1 flag */ non_remediated_nosias_flag: number;
  /** 0 | 1 flag */ deceased_flag: number;
  /** 0 | 1 flag */ eligible_fpc_provider_flag: number;
  /** 0 | 1 flag */ eligible_ltd_company_flag: number;
  /** 0 | 1 flag */ asset_return_flag: number;
  /** 0 | 1 flag */ withdrawn_receivable_flag: number;
  /** 0 | 1 flag */ designated_ineligible_flag: number;
}

export type MovementType =
  | "New Origination"
  | "Entered Pool"
  | "Cooling-off Cancellation"
  | "Other Cancellation"
  | "Settlement Removed"
  | "Cure"
  | "Default"
  | "Amortisation"
  | "No Change";

export interface EligibilityChange {
  flag: string;
  label: string;
  from: number;
  to: number;
  /** true if this change is good for eligibility (e.g. becoming fundable, curing a default) */
  positive: boolean;
}

export interface TimelineDay {
  snapshot: AgreementSnapshotRow;
  movement: MovementType;
  movementDetail: string;
  bblDelta: number | null;
  eligibilityChanges: EligibilityChange[];
}

export interface AgreementTimelineResponse {
  rows: AgreementSnapshotRow[];
}

export interface TimelineSummary {
  daysInRange: number;
  daysFundable: number;
  totalAmortisation: number;
  netBblChange: number;
  statusChanges: number;
}

// --- Bridge Drilldown ---

export interface BridgeBucketRow {
  agreement_number: string;
  agreement_started_date: string;
  bridge_category: string;
  // d1 (start date) values
  d1_settled_date: string | null;
  d1_advance_rate: number;
  d1_bbl_total: number;
  d1_fundable_flag: number;
  // d2 (end date) values
  d2_settled_date: string | null;
  d2_advance_rate: number;
  d2_bbl_total: number;
  d2_fundable_flag: number;
  // context
  customer_number: string;
  display_name: string;
  fpc_provider: string;
  principal: number;
  fundable_receivables_balance: number;
  bbl_retained: number;
  bbl_assetco: number;
  discounted_rv: number;
  retained_receivable: number;
  assetco_receivable: number;
  for_business: boolean | null;
  non_enrolment_exclusion_flag: number;
  asset_category: string;
  merchant_name: string;
  current_funder_name: string;
  loan_term_months: number | null;
  transunion_score: number | null;
  bbl_change: number;
  // eligibility flags (from d2, or d1 if agreement exited by date2)
  fundable_receivable_flag: number;
  eligible_receivable_flag: number;
  exception_receivable_flag: number;
  transunion_score_flag: number;
  raylo_score_flag: number;
  not_defaulted_flag: number;
  max_original_term_36_flag: number;
  eligible_equipment_type_flag: number;
  // additional PPR eligibility flags
  is_settled_flag: number;
  rgl_own_book_perch_flag: number;
  not_greater_than_2_pia_flag: number;
  qualifying_equipment_type_flag: number;
  mandatory_fpa_notification_flag: number;
  origination_balance_max_flag: number;
  not_an_employee_flag: number;
  non_remediated_nosias_flag: number;
  deceased_flag: number;
  eligible_fpc_provider_flag: number;
  eligible_ltd_company_flag: number;
  asset_return_flag: number;
  withdrawn_receivable_flag: number;
  designated_ineligible_flag: number;
  qualifying_receivable_flag: number;
  ineligible_flag: number;
}

export interface BridgeDrilldownResponse {
  bucket: string;
  date1: string;
  date2: string;
  rows: BridgeBucketRow[];
  totalCount: number;
  totalBblChange: number;
}

// --- Data Quality ---

/**
 * Data quality row from BigQuery. Columns are dynamic — each test produces
 * a column with an integer failure count. The index signature is intentional
 * to accommodate the variable set of test columns returned by the query.
 */
export interface DataQualityRow {
  _snapshot_date: string;
  [testColumn: string]: number | string;
}

export type DQSeverity = "green" | "amber" | "red";

// --- Search ---

export interface SearchFilters {
  mode: "snapshot" | "movements";
  date1: string;
  date2?: string;
  movement?: string;
  assetCategory?: string;
  loanTerm?: string;
  forBusiness?: string;
  fundable?: string;
  merchant?: string;
  groupBy?: string;
}

export interface SearchRow {
  agreement_number: string;
  customer_number: string;
  asset_category: string;
  merchant_name: string;
  display_name: string;
  for_business: boolean;
  loan_term_months: number;
  advance_rate: number;
  fundable_flag: number;
  bbl_total: number;
  principal: number;
  transunion_score: number | null;
  movement_category?: string;
  bbl_change?: number;
}

export interface SearchGroupRow {
  group: string;
  count: number;
  totalBbl: number;
  avgBbl: number;
}

export interface SearchResponse {
  mode: "snapshot" | "movements";
  rows: SearchRow[];
  groups: SearchGroupRow[];
  totalCount: number;
  totalBbl: number;
}

// --- Forecast ---

export type {
  DailyDecompositionRow,
  DailyDriverPrediction,
  DriverName,
  ModelPhase,
  DriverConfig,
  FeatureRow,
  FittedDriver,
  ForecastPoint,
  ComponentForecast,
  ForecastDiagnostics,
  ForecastResult,
  VarianceRow,
  BacktestMetrics,
  BacktestResult,
  ThresholdBreachProbability,
  ReforecastVarianceRow,
  ForecastRunResponse,
  ForecastTrainingDataResponse,
  ForecastAccuracyRow,
} from "@/lib/forecast-types";

// ─── Monthly BBL Bridge ────────────────────────────────────────────────────────

export interface MonthlyBridgeRow {
  /** Calendar month, e.g. "2025-03" */
  month_key: string;
  bridge_category: string;
  agreement_count: number;
  /** Net BBL change for this category in this month */
  bbl_change: number;
  opening_bbl_contribution: number;
  closing_bbl_contribution: number;
}

export interface MonthlyBridgeTotals {
  /** Calendar month, e.g. "2025-03" */
  month_key: string;
  /** Actual PPR snapshot date used as month-end, e.g. "2025-03-31" */
  snap_date: string;
  /** Previous month's snap_date (= date1 for drilldown) */
  prev_snap_date: string;
  /** Sum of all agreements' BBL at prev month-end */
  opening_bbl: number;
  /** Sum of all agreements' BBL at this month-end */
  closing_bbl: number;
}

export interface MonthlyBridgeResponse {
  rows: MonthlyBridgeRow[];
  /** One entry per calendar month, sorted ascending */
  totals: MonthlyBridgeTotals[];
}

// ─── PPR Analytics ──────────────────────────────────────────────────────────

export interface PPRBand {
  band: string;
  count: number;
  balance: number; // outstanding principal balance £
  rv?: number;     // discounted residual value £
  bb?: number;     // borrowing base limit £
}

export interface PPRAnalyticsSnapshot {
  snapDate: string;
  totalCount: number;
  totalBalance: number;
  totalRv: number;
  eligibleCount: number;
  eligibleBalance: number;
  currentCount: number; // payments_in_arrears = 0
  bookTotalBalance: number; // whole-book OPB denominator for ineligibility % OPB
  bookTotalRv: number;     // whole-book RV denominator for ineligibility % RV
  bbTotal: number;         // total borrowing base limit £
  // Credit Quality
  tuScoreBands: PPRBand[];
  rayloScoreBands: PPRBand[];
  arrearsBuckets: PPRBand[];
  // Pool Eligibility
  eligibilitySplit: PPRBand[];  // Eligible / Ineligible
  ineligibleReasons: PPRBand[]; // one row per failing flag, count desc
  businessSplit: PPRBand[];     // Consumer / SME – Unregulated / SME – Regulated
  // Concentration
  assetCategories: PPRBand[];
  manufacturers: PPRBand[];
  // Loan Characteristics
  termDistribution: PPRBand[];
  seasoningBuckets: PPRBand[];
}

export interface PPRAnalyticsResponse {
  date1: PPRAnalyticsSnapshot;
  date2?: PPRAnalyticsSnapshot;
}

// ─── Analytics Drilldown ─────────────────────────────────────────────────────

export interface AnalyticsDrilldownRow {
  agreement_number: string;
  display_name: string;
  merchant_name: string;
  asset_category: string;
  for_business: boolean;
  outstanding_principal_balance: number;
  current_residual_value_net: number;
  advance_rate: number;
  transunion_score: number | null;
  current_funder_name: string;
}

// ─── Originations Chart ───────────────────────────────────────────────────────

export interface OriginationsMonthlyRow {
  month: string;           // "2026-01"
  agreement_type: string;
  count: number;
}

export interface OriginationsChartRow {
  date: string;        // YYYY-MM-DD
  eligible: number;
  ineligible: number;
}

export interface OriginationsDrilldownRow {
  agreement_number: string;
  display_name: string;
  merchant_name: string;
  asset_category: string;
  for_business: boolean;
  outstanding_principal_balance: number;
  loan_term_months: number;
  transunion_score: number | null;
  current_funder_name: string;
  eligible_receivable_flag: number;
  agreement_started_date: string;
}
