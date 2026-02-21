export interface CovenantDef {
  code: string;
  name: string;
  key: string;
  threshold: number;
  type: "Max";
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
  for_business: string;
  transunion_score: number | null;
  asset_category: string;
  display_name: string;
  merchant_name: string;
  fpc_provider: string;
  advance_rate: number;
  fundable_receivable_flag: number;
  eligible_receivable_flag: number;
  qualifying_receivable_flag: number;
  exception_receivable_flag: number;
  ineligible_flag: number;
  fundable_receivables_balance: number;
  bbl_retained: number;
  bbl_assetco: number;
  bbl_total: number;
  discounted_rv: number;
  retained_receivable: number;
  assetco_receivable: number;
  // Eligibility flags
  is_settled_flag: number;
  rgl_own_book_perch_flag: number;
  not_greater_than_2_pia_flag: number;
  not_defaulted_flag: number;
  transunion_score_flag: number;
  raylo_score_flag: number;
  eligible_equipment_type_flag: number;
  qualifying_equipment_type_flag: number;
  mandatory_fpa_notification_flag: number;
  non_enrolment_exclusion_flag: number;
  max_original_term_36_flag: number;
  origination_balance_max_flag: number;
  not_an_employee_flag: number;
  non_remediated_nosias_flag: number;
  deceased_flag: number;
  eligible_fpc_provider_flag: number;
  eligible_ltd_company_flag: number;
  asset_return_flag: number;
  withdrawn_receivable_flag: number;
  designated_ineligible_flag: number;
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
  principal: number;
  for_business: boolean | null;
  non_enrolment_exclusion_flag: number;
  asset_category: string;
  merchant_name: string;
  transunion_score: number | null;
  bbl_change: number;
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

export interface DataQualityRow {
  _snapshot_date: string;
  [testColumn: string]: number | string;
}

export type DQSeverity = "green" | "amber" | "red";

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
} from "@/lib/forecast-types";
