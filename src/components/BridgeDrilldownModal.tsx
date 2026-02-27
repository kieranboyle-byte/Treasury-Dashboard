"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { BridgeDrilldownResponse, BridgeBucketRow } from "@/types";
import { formatCurrencyDecimal, formatPercent } from "@/lib/formatters";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import ErrorBanner from "@/components/ErrorBanner";
import { Spinner } from "@/components/Spinner";
import { ModalPortal } from "./ModalPortal";

interface BridgeDrilldownModalProps {
  sort: number;
  bucketName: string;
  date1: string;
  date2: string;
  onClose: () => void;
}

type SortField =
  | "agreement_number"
  | "bbl_change"
  | "principal"
  | "d1_bbl_total"
  | "d2_bbl_total"
  | "d1_advance_rate"
  | "d2_advance_rate";
type SortDir = "asc" | "desc";
type ViewMode = "agreements" | "summary";

type EligFilter =
  | "all"
  | "fundable" | "not_fundable"
  | "eligible" | "not_eligible"
  | "exception"
  | "tu_fail" | "raylo_fail"
  | "defaulted" | "term_over_36"
  | "ineligible_equip" | "qualifying_equip"
  | "over_2_pia" | "balance_max"
  | "is_employee" | "not_rgl_perch"
  | "ineligible_fpc" | "ineligible_ltd"
  | "settled" | "nee" | "mandatory_fpa"
  | "nosias" | "deceased" | "asset_return"
  | "withdrawn" | "designated_inel";

// ── Flag definitions ──────────────────────────────────────────────────────────

interface FlagDef {
  key: keyof BridgeBucketRow;
  badge: string;
  label: string;
  description: string;
  failWhen: 0 | 1;
  group: "status" | "score" | "rule" | "exception";
  badgeStyle: string;
  /** EligFilter that isolates agreements failing this criterion */
  eligFilter: EligFilter;
  /**
   * true = this flag is DERIVED from individual criteria (e.g. eligible_receivable_flag
   * is set to 0 whenever any individual rule fails). Exclude from exclusive count so
   * that single-criterion failures are not always blocked by this co-occurring flag.
   */
  excludeFromExclusive?: boolean;
}

const FLAG_DEFS: FlagDef[] = [
  // ── Status
  {
    key: "eligible_receivable_flag", badge: "INEL", label: "Ineligible Receivable",
    description: "Derived summary flag — set to 0 whenever any individual eligibility criterion fails. Not itself a criterion; excluded from exclusive counts.",
    failWhen: 0, group: "status", badgeStyle: "bg-red-900/40 text-red-400", eligFilter: "not_eligible",
    excludeFromExclusive: true,
  },
  {
    key: "exception_receivable_flag", badge: "EXC", label: "Exception Receivable",
    description: "Counts towards the exception receivables covenant (Covenant H ≤ 5%)",
    failWhen: 1, group: "status", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "exception",
  },
  {
    key: "is_settled_flag", badge: "SETL", label: "Settled",
    description: "Agreement has settled / been paid off — excluded from the pool",
    failWhen: 1, group: "status", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "settled",
  },
  {
    key: "designated_ineligible_flag", badge: "DESIG", label: "Designated Ineligible",
    description: "Manually designated as ineligible by the servicer",
    failWhen: 1, group: "status", badgeStyle: "bg-red-900/40 text-red-400", eligFilter: "designated_inel",
  },
  {
    key: "withdrawn_receivable_flag", badge: "WDN", label: "Withdrawn Receivable",
    description: "Receivable has been withdrawn from the pool",
    failWhen: 1, group: "status", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "withdrawn",
  },
  {
    key: "asset_return_flag", badge: "RET", label: "Asset Return",
    description: "Asset has been returned — agreement excluded from borrowing base",
    failWhen: 1, group: "status", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "asset_return",
  },
  // ── Score checks
  {
    key: "transunion_score_flag", badge: "TU✗", label: "TU Score Fail",
    description: "TransUnion credit score below minimum threshold for the applicable covenant",
    failWhen: 0, group: "score", badgeStyle: "bg-red-900/40 text-red-400", eligFilter: "tu_fail",
  },
  {
    key: "raylo_score_flag", badge: "RS✗", label: "Raylo Score Fail",
    description: "Internal Raylo risk score below required threshold",
    failWhen: 0, group: "score", badgeStyle: "bg-red-900/40 text-red-400", eligFilter: "raylo_fail",
  },
  // ── Eligibility rule fails
  {
    key: "not_defaulted_flag", badge: "DEF", label: "Defaulted",
    description: "Agreement is in default status (not_defaulted_flag = 0)",
    failWhen: 0, group: "rule", badgeStyle: "bg-red-900/40 text-red-400", eligFilter: "defaulted",
  },
  {
    key: "max_original_term_36_flag", badge: "T>36", label: "Term > 36 months",
    description: "Original loan term exceeds the 36-month maximum eligibility rule",
    failWhen: 0, group: "rule", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "term_over_36",
  },
  {
    key: "eligible_equipment_type_flag", badge: "EQ✗", label: "Ineligible Equipment",
    description: "Asset category is not an eligible equipment type (phones, tablets, laptops, consoles, TVs)",
    failWhen: 0, group: "rule", badgeStyle: "bg-red-900/40 text-red-400", eligFilter: "ineligible_equip",
  },
  {
    key: "qualifying_equipment_type_flag", badge: "QEQ✗", label: "Non-Qualifying Equipment",
    description: "Asset does not qualify as standard equipment (counts against Covenant J ≤ 7.5%)",
    failWhen: 0, group: "rule", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "qualifying_equip",
  },
  {
    key: "not_greater_than_2_pia_flag", badge: ">2P", label: "Over 2 Payments in Arrears",
    description: "Agreement has more than 2 payments in arrears (criterion W)",
    failWhen: 0, group: "rule", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "over_2_pia",
  },
  {
    key: "origination_balance_max_flag", badge: "OBM✗", label: "Origination Balance Max",
    description: "Origination balance exceeds the maximum allowed at origination",
    failWhen: 0, group: "rule", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "balance_max",
  },
  {
    key: "not_an_employee_flag", badge: "EMP", label: "Is Employee",
    description: "Customer is a Raylo employee — excluded from borrowing base",
    failWhen: 0, group: "rule", badgeStyle: "bg-red-900/40 text-red-400", eligFilter: "is_employee",
  },
  {
    key: "rgl_own_book_perch_flag", badge: "RGL✗", label: "Non-RGL / Perch",
    description: "Agreement not originated on Raylo's own book or via Perch",
    failWhen: 0, group: "rule", badgeStyle: "bg-red-900/40 text-red-400", eligFilter: "not_rgl_perch",
  },
  {
    key: "eligible_fpc_provider_flag", badge: "FPC✗", label: "Ineligible FPC Provider",
    description: "First payment collection provider is not on the approved list",
    failWhen: 0, group: "rule", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "ineligible_fpc",
  },
  {
    key: "eligible_ltd_company_flag", badge: "LTD✗", label: "Ineligible Ltd Company",
    description: "SME customer is a limited company that does not meet eligibility criteria",
    failWhen: 0, group: "rule", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "ineligible_ltd",
  },
  // ── Exception / problem flags
  {
    key: "non_enrolment_exclusion_flag", badge: "NEE", label: "Non-Enrolment Exclusion",
    description: "Consumer agreement excluded due to mandatory enrolment rules",
    failWhen: 1, group: "exception", badgeStyle: "bg-orange-900/40 text-orange-400", eligFilter: "nee",
  },
  {
    key: "mandatory_fpa_notification_flag", badge: "FPA", label: "Mandatory FPA Notification",
    description: "Requires mandatory first payment advance notification",
    failWhen: 1, group: "exception", badgeStyle: "bg-amber-900/40 text-amber-400", eligFilter: "mandatory_fpa",
  },
  {
    key: "non_remediated_nosias_flag", badge: "NOS", label: "Non-Remediated NOSIAS",
    description: "Has a non-remediated Notice of Sums in Arrears (NOSIAS)",
    failWhen: 1, group: "exception", badgeStyle: "bg-red-900/40 text-red-400", eligFilter: "nosias",
  },
  {
    key: "deceased_flag", badge: "DEC", label: "Deceased Customer",
    description: "Customer has been flagged as deceased",
    failWhen: 1, group: "exception", badgeStyle: "bg-red-900/40 text-red-400", eligFilter: "deceased",
  },
];

const PAGE_SIZE = 50;

function formatAR(val: number): string { return formatPercent(val * 100); }
function formatFlag(val: number): string { return val === 1 ? "\u2713" : "\u2717"; }
function formatFlagClass(val: number): string { return val === 1 ? "text-green-400" : "text-red-400"; }
function formatDate(dateStr: string): string {
  if (!dateStr) return "\u2014";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" });
}

function applyEligFilter(row: BridgeBucketRow, filter: EligFilter): boolean {
  switch (filter) {
    case "fundable":          return row.fundable_receivable_flag === 1;
    case "not_fundable":      return row.fundable_receivable_flag === 0;
    case "eligible":          return row.eligible_receivable_flag === 1;
    case "not_eligible":      return row.eligible_receivable_flag === 0;
    case "exception":         return row.exception_receivable_flag === 1;
    case "tu_fail":           return row.transunion_score_flag === 0;
    case "raylo_fail":        return row.raylo_score_flag === 0;
    case "defaulted":         return row.not_defaulted_flag === 0;
    case "term_over_36":      return row.max_original_term_36_flag === 0;
    case "ineligible_equip":  return row.eligible_equipment_type_flag === 0;
    case "qualifying_equip":  return row.qualifying_equipment_type_flag === 0;
    case "over_2_pia":        return row.not_greater_than_2_pia_flag === 0;
    case "balance_max":       return row.origination_balance_max_flag === 0;
    case "is_employee":       return row.not_an_employee_flag === 0;
    case "not_rgl_perch":     return row.rgl_own_book_perch_flag === 0;
    case "ineligible_fpc":    return row.eligible_fpc_provider_flag === 0;
    case "ineligible_ltd":    return row.eligible_ltd_company_flag === 0;
    case "settled":           return row.is_settled_flag === 1;
    case "nee":               return row.non_enrolment_exclusion_flag === 1;
    case "mandatory_fpa":     return row.mandatory_fpa_notification_flag === 1;
    case "nosias":            return row.non_remediated_nosias_flag === 1;
    case "deceased":          return row.deceased_flag === 1;
    case "asset_return":      return row.asset_return_flag === 1;
    case "withdrawn":         return row.withdrawn_receivable_flag === 1;
    case "designated_inel":   return row.designated_ineligible_flag === 1;
    default:                  return true;
  }
}

function rowFailsFlag(row: BridgeBucketRow, def: FlagDef): boolean {
  return (row[def.key] as number) === def.failWhen;
}

interface EligSummaryRow {
  def: FlagDef;
  count: number;
  totalPrincipal: number;
  totalBblChange: number;
  totalD2Bbl: number;
  avgD2AdvanceRate: number;
  // exclusive = fails ONLY this criterion, passes all others in FLAG_DEFS
  exclusiveCount: number;
  exclusivePrincipal: number;
  exclusiveBblChange: number;
}

// The individual criteria flags — excludeFromExclusive flags are NOT counted in the exclusive tally
const EXCLUSIVE_DEFS = FLAG_DEFS.filter((d) => !d.excludeFromExclusive);

function buildEligibilitySummary(rows: BridgeBucketRow[]): EligSummaryRow[] {
  // Pre-compute which NON-DERIVED flags each agreement fails (for exclusive calc)
  const failingCriteriaPerRow = new Map<string, Set<string>>();
  for (const r of rows) {
    const s = new Set<string>();
    for (const def of EXCLUSIVE_DEFS) {
      if (rowFailsFlag(r, def)) s.add(def.key as string);
    }
    failingCriteriaPerRow.set(r.agreement_number, s);
  }

  // Also pre-compute ALL failing flags (for count/bbl totals regardless of derived status)
  const failingAllPerRow = new Map<string, Set<string>>();
  for (const r of rows) {
    const s = new Set<string>();
    for (const def of FLAG_DEFS) {
      if (rowFailsFlag(r, def)) s.add(def.key as string);
    }
    failingAllPerRow.set(r.agreement_number, s);
  }

  return FLAG_DEFS.map((def) => {
    const keyStr = def.key as string;
    const failing = rows.filter((r) => failingAllPerRow.get(r.agreement_number)!.has(keyStr));
    // Exclusive: fails ONLY this criterion among non-derived criteria
    const exclusive = def.excludeFromExclusive
      ? [] // derived flags have no "exclusive" concept
      : failing.filter((r) => {
          const criteria = failingCriteriaPerRow.get(r.agreement_number)!;
          return criteria.size === 1 && criteria.has(keyStr);
        });

    if (failing.length === 0) return null;

    return {
      def,
      count: failing.length,
      totalPrincipal: failing.reduce((s, r) => s + r.principal, 0),
      totalBblChange: failing.reduce((s, r) => s + r.bbl_change, 0),
      totalD2Bbl: failing.reduce((s, r) => s + r.d2_bbl_total, 0),
      avgD2AdvanceRate: failing.reduce((s, r) => s + r.d2_advance_rate, 0) / failing.length,
      exclusiveCount: exclusive.length,
      exclusivePrincipal: exclusive.reduce((s, r) => s + r.principal, 0),
      exclusiveBblChange: exclusive.reduce((s, r) => s + r.bbl_change, 0),
    };
  })
    .filter((r): r is EligSummaryRow => r !== null)
    .sort((a, b) => Math.abs(b.totalBblChange) - Math.abs(a.totalBblChange));
}

function downloadCSV(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

function exportSummaryCSV(summary: EligSummaryRow[], bucketName: string, date1: string, date2: string) {
  const header = [
    "Criterion", "Badge", "Group",
    "All Failing", "Total Principal (£)", "Net Δ BBL (£)", "d2 BBL (£)", "Avg d2 AR (%)",
    "Exclusive Count", "Excl. Principal (£)", "Excl. Net Δ BBL (£)",
  ].join(",");
  const rows = summary.map((r) =>
    [
      `"${r.def.label}"`, r.def.badge, r.def.group,
      r.count, r.totalPrincipal.toFixed(2), r.totalBblChange.toFixed(2), r.totalD2Bbl.toFixed(2),
      (r.avgD2AdvanceRate * 100).toFixed(1),
      r.exclusiveCount, r.exclusivePrincipal.toFixed(2), r.exclusiveBblChange.toFixed(2),
    ].join(",")
  );
  downloadCSV(
    `bridge_eligibility_summary_${bucketName.replace(/\s+/g, "_")}_${date1}_to_${date2}.csv`,
    [header, ...rows].join("\n")
  );
}

export default function BridgeDrilldownModal({
  sort, bucketName, date1, date2, onClose,
}: BridgeDrilldownModalProps) {
  const [data, setData] = useState<BridgeDrilldownResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [sortField, setSortField] = useState<SortField>("bbl_change");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>("agreements");
  const [showLegend, setShowLegend] = useState(false);

  // Filters
  const [filterAsset, setFilterAsset] = useState("all");
  const [filterMerchant, setFilterMerchant] = useState("all");
  const [filterFunder, setFilterFunder] = useState("all");
  const [filterElig, setFilterElig] = useState<EligFilter>("all");
  /** When set: Agreements view shows only agreements failing EXCLUSIVELY this flag */
  const [exclusiveDef, setExclusiveDef] = useState<FlagDef | null>(null);
  /** When true + a specific eligFilter is set: only show agreements failing ONLY that criterion */
  const [filterExclusiveOnly, setFilterExclusiveOnly] = useState(false);

  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  useEscapeKey(onClose);

  const doFetch = useCallback(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setFetchError(null);
    fetch(`/api/bridge-drilldown?${new URLSearchParams({ date1, date2, sort: String(sort) })}`, { signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d: BridgeDrilldownResponse) => { setData(d); setIsLoading(false); })
      .catch((err) => { if (err.name === "AbortError") return; setFetchError(err.message || "Failed to load"); setIsLoading(false); });
    return controller;
  }, [sort, date1, date2]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    const controller = doFetch();
    return () => controller.abort();
  }, [doFetch]);

  useEffect(() => { setPage(0); }, [filterAsset, filterMerchant, filterFunder, filterElig, exclusiveDef, filterExclusiveOnly]);
  // Reset exclusive-only when eligibility filter is cleared
  useEffect(() => { if (filterElig === "all") setFilterExclusiveOnly(false); }, [filterElig]);

  const handleSort = (field: SortField) => {
    if (field === sortField) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortField(field); setSortDir("desc"); }
    setPage(0);
  };

  const assetOptions = useMemo(() => data ? [...new Set(data.rows.map((r) => r.asset_category).filter(Boolean))].sort() : [], [data]);
  const merchantOptions = useMemo(() => data ? [...new Set(data.rows.map((r) => r.merchant_name).filter(Boolean))].sort() : [], [data]);
  const funderOptions = useMemo(() => data ? [...new Set(data.rows.map((r) => r.current_funder_name).filter(Boolean))].sort() : [], [data]);

  const sortedRows = useMemo(
    () => data ? [...data.rows].sort((a, b) => {
      const av = a[sortField]; const bv = b[sortField];
      if (av == null) return 1; if (bv == null) return -1;
      if (typeof av === "string" && typeof bv === "string")
        return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      const diff = Number(av) - Number(bv);
      return sortDir === "asc" ? diff : -diff;
    }) : [],
    [data, sortField, sortDir]
  );

  // baseRows: applies asset/merchant/funder/elig filters but NOT the exclusive filter
  // This is what the Eligibility Summary tab always shows (full population per filter)
  const baseRows = useMemo(
    () => sortedRows.filter((row) => {
      if (filterAsset !== "all" && row.asset_category !== filterAsset) return false;
      if (filterMerchant !== "all" && row.merchant_name !== filterMerchant) return false;
      if (filterFunder !== "all" && row.current_funder_name !== filterFunder) return false;
      if (!applyEligFilter(row, filterElig)) return false;
      return true;
    }),
    [sortedRows, filterAsset, filterMerchant, filterFunder, filterElig]
  );

  // filteredRows: also applies exclusive filter (used for Agreements tab)
  // Two paths: (a) drill-through from summary table via exclusiveDef, (b) filter-bar "Excl. only" checkbox
  const filteredRows = useMemo(() => {
    // (a) drill-through from Eligibility Summary tab
    if (exclusiveDef !== null) {
      return baseRows.filter((row) => {
        if (!rowFailsFlag(row, exclusiveDef)) return false;
        // Only non-derived criteria count against the "no other fails" constraint
        if (EXCLUSIVE_DEFS.some((d) => d.key !== exclusiveDef.key && rowFailsFlag(row, d))) return false;
        return true;
      });
    }
    // (b) filter-bar checkbox: baseRows already filtered to the chosen criterion;
    //     additionally require NO other non-derived criterion is failing
    if (filterExclusiveOnly && filterElig !== "all") {
      const matchDef = EXCLUSIVE_DEFS.find((d) => d.eligFilter === filterElig);
      if (matchDef) {
        return baseRows.filter(
          (row) => !EXCLUSIVE_DEFS.some((d) => d.key !== matchDef.key && rowFailsFlag(row, d))
        );
      }
    }
    return baseRows;
  }, [baseRows, exclusiveDef, filterExclusiveOnly, filterElig]);

  // Summary always computed from baseRows so it stays stable when exclusive mode is active
  const eligibilitySummary = useMemo(
    () => baseRows.length > 0 ? buildEligibilitySummary(baseRows) : [],
    [baseRows]
  );

  const totalPages = Math.ceil(filteredRows.length / PAGE_SIZE);
  const pagedRows = filteredRows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  // Drill into a summary row → switch to Agreements view with appropriate filter
  const drillIntoAll = (def: FlagDef) => {
    setFilterElig(def.eligFilter);
    setExclusiveDef(null);
    setViewMode("agreements");
    setPage(0);
  };

  const drillIntoExclusive = (def: FlagDef) => {
    setFilterElig("all");
    setExclusiveDef(def);
    setViewMode("agreements");
    setPage(0);
  };

  const resetAllFilters = () => {
    setFilterAsset("all"); setFilterMerchant("all");
    setFilterFunder("all"); setFilterElig("all");
    setExclusiveDef(null); setFilterExclusiveOnly(false);
  };

  const handleExportAgreementsCSV = () => {
    window.location.href = `/api/bridge-drilldown?${new URLSearchParams({ date1, date2, sort: String(sort), format: "csv" })}`;
  };
  const handleExportSummaryCSV = () => exportSummaryCSV(eligibilitySummary, bucketName, date1, date2);

  const sortArrow = (f: SortField) => sortField === f ? (sortDir === "asc" ? " ▲" : " ▼") : "";
  const hasFilters = filterAsset !== "all" || filterMerchant !== "all" || filterFunder !== "all" || filterElig !== "all" || exclusiveDef !== null || filterExclusiveOnly;

  const selectClass = "bg-slate-800 border border-slate-600 text-slate-200 text-xs rounded px-2 py-1 focus:outline-none focus:border-slate-400";
  const btnBase = "px-3 py-1.5 text-xs font-medium rounded transition-colors";
  const btnActive = "bg-blue-600 text-white";
  const btnInactive = "bg-slate-800 border border-slate-600 text-slate-300 hover:bg-slate-700";

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={focusTrapRef}
        role="dialog" aria-modal="true" aria-label={`Bridge drilldown: ${bucketName}`}
        className="bg-slate-900 border border-slate-700 rounded-lg shadow-xl max-w-[95vw] w-full max-h-[90vh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700">
          <div>
            <h2 className="text-lg font-bold text-white">{bucketName}</h2>
            <p className="text-sm text-slate-400">
              {formatDate(date1)} → {formatDate(date2)}
              {data && ` | ${data.totalCount.toLocaleString()} agreements | Net BBL: ${formatCurrencyDecimal(data.totalBblChange)}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {data && data.rows.length > 0 && (
              <>
                <button
                  onClick={() => setShowLegend((v) => !v)}
                  className={`px-2.5 py-1.5 text-xs font-bold rounded border transition-colors ${showLegend ? "bg-slate-600 border-slate-500 text-white" : "bg-slate-800 border-slate-600 text-slate-400 hover:text-slate-200"}`}
                >
                  ? Flags
                </button>
                <button
                  onClick={viewMode === "agreements" ? handleExportAgreementsCSV : handleExportSummaryCSV}
                  className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-600 transition-colors"
                >
                  Export CSV
                </button>
              </>
            )}
            <button onClick={onClose} aria-label="Close drilldown" className="text-slate-500 hover:text-slate-300 text-2xl leading-none ml-1">&times;</button>
          </div>
        </div>

        {/* Tab bar — prominent, full-width */}
        {data && data.rows.length > 0 && (
          <div className="flex border-b border-slate-700 bg-slate-900">
            <button
              onClick={() => setViewMode("agreements")}
              className={`px-6 py-3 text-sm font-semibold border-b-2 transition-colors ${
                viewMode === "agreements"
                  ? "border-blue-500 text-blue-400 bg-slate-800/40"
                  : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/20"
              }`}
            >
              📋 Agreements
              {filteredRows.length !== (data?.totalCount ?? 0) && (
                <span className="ml-2 px-1.5 py-0.5 rounded-full text-[10px] bg-blue-900/50 text-blue-300">
                  {filteredRows.length.toLocaleString()}
                </span>
              )}
            </button>
            <button
              onClick={() => setViewMode("summary")}
              className={`px-6 py-3 text-sm font-semibold border-b-2 transition-colors ${
                viewMode === "summary"
                  ? "border-violet-500 text-violet-400 bg-slate-800/40"
                  : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/20"
              }`}
            >
              📊 Eligibility Summary
              {eligibilitySummary.length > 0 && (
                <span className="ml-2 px-1.5 py-0.5 rounded-full text-[10px] bg-violet-900/50 text-violet-300">
                  {eligibilitySummary.length} criteria
                </span>
              )}
            </button>
          </div>
        )}

        {/* Flag Legend Panel */}
        {showLegend && (
          <div className="px-6 py-4 bg-slate-800/60 border-b border-slate-700">
            <p className="text-xs font-semibold text-slate-300 uppercase tracking-wide mb-3">Flag Definitions</p>
            {(["status", "score", "rule", "exception"] as const).map((group) => {
              const groupFlags = FLAG_DEFS.filter((f) => f.group === group);
              const groupLabel: Record<string, string> = { status: "Status", score: "Score Checks", rule: "Eligibility Rules", exception: "Exception / Problem" };
              return (
                <div key={group} className="mb-3">
                  <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-1.5">{groupLabel[group]}</p>
                  <div className="flex flex-wrap gap-2">
                    {group === "status" && (
                      <div className="flex items-start gap-1.5 min-w-[200px] max-w-[280px]">
                        <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium shrink-0 bg-purple-900/40 text-purple-400">SME</span>
                        <div><span className="text-[11px] text-slate-200 font-medium">SME Agreement</span><p className="text-[10px] text-slate-500 leading-tight">Business customer (for_business = true)</p></div>
                      </div>
                    )}
                    {groupFlags.map((f) => (
                      <div key={f.key as string} className="flex items-start gap-1.5 min-w-[200px] max-w-[280px]">
                        <span className={`inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium shrink-0 ${f.badgeStyle}`}>{f.badge}</span>
                        <div><span className="text-[11px] text-slate-200 font-medium">{f.label}</span><p className="text-[10px] text-slate-500 leading-tight">{f.description}</p></div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-auto px-6 py-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-20"><Spinner /></div>
          ) : fetchError ? (
            <div className="py-10"><ErrorBanner message={`Drilldown failed: ${fetchError}`} onRetry={doFetch} /></div>
          ) : data && data.rows.length > 0 ? (
            <>
              {/* Filter bar */}
              <div className="flex flex-wrap items-center gap-2 mb-3 pb-3 border-b border-slate-700">
                <div className="flex items-center gap-1">
                  <span className="text-xs text-slate-500 uppercase tracking-wide">Asset</span>
                  <select value={filterAsset} onChange={(e) => setFilterAsset(e.target.value)} className={selectClass}>
                    <option value="all">All</option>
                    {assetOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-xs text-slate-500 uppercase tracking-wide">Merchant</span>
                  <select value={filterMerchant} onChange={(e) => setFilterMerchant(e.target.value)} className={selectClass}>
                    <option value="all">All</option>
                    {merchantOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                {funderOptions.length > 1 && (
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-500 uppercase tracking-wide">Funder</span>
                    <select value={filterFunder} onChange={(e) => setFilterFunder(e.target.value)} className={selectClass}>
                      <option value="all">All</option>
                      {funderOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </div>
                )}
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-xs text-slate-500 uppercase tracking-wide">Eligibility</span>
                  <select value={filterElig} onChange={(e) => { setFilterElig(e.target.value as EligFilter); setExclusiveDef(null); setFilterExclusiveOnly(false); }} className={selectClass}>
                    <option value="all">All</option>
                    <optgroup label="── Status ──">
                      <option value="fundable">Fundable</option>
                      <option value="not_fundable">Not Fundable</option>
                      <option value="eligible">Eligible</option>
                      <option value="not_eligible">Not Eligible</option>
                      <option value="exception">Exception Receivable</option>
                    </optgroup>
                    <optgroup label="── Score Checks ──">
                      <option value="tu_fail">TU Score Fail</option>
                      <option value="raylo_fail">Raylo Score Fail</option>
                    </optgroup>
                    <optgroup label="── Eligibility Rule Fails ──">
                      <option value="defaulted">Defaulted</option>
                      <option value="term_over_36">Term &gt; 36m</option>
                      <option value="ineligible_equip">Ineligible Equipment</option>
                      <option value="qualifying_equip">Non-Qualifying Equipment</option>
                      <option value="over_2_pia">Over 2 PIAs</option>
                      <option value="balance_max">Origination Balance Max</option>
                      <option value="is_employee">Is Employee</option>
                      <option value="not_rgl_perch">Non-RGL / Perch</option>
                      <option value="ineligible_fpc">Ineligible FPC Provider</option>
                      <option value="ineligible_ltd">Ineligible Ltd Company</option>
                    </optgroup>
                    <optgroup label="── Exception / Problem Flags ──">
                      <option value="settled">Settled</option>
                      <option value="nee">Non-Enrolment Exclusion</option>
                      <option value="mandatory_fpa">Mandatory FPA Notification</option>
                      <option value="nosias">Non-Remediated NOSIAS</option>
                      <option value="deceased">Deceased</option>
                      <option value="asset_return">Asset Return</option>
                      <option value="withdrawn">Withdrawn Receivable</option>
                      <option value="designated_inel">Designated Ineligible</option>
                    </optgroup>
                  </select>
                  {/* Excl. only checkbox — only available when a specific criterion is selected */}
                  {filterElig !== "all" && EXCLUSIVE_DEFS.find((d) => d.eligFilter === filterElig) && (
                    <label
                      className={`flex items-center gap-1.5 cursor-pointer select-none ml-1 px-2 py-1 rounded border transition-colors ${
                        filterExclusiveOnly
                          ? "bg-violet-900/40 border-violet-600 text-violet-300"
                          : "bg-slate-800 border-slate-600 text-slate-400 hover:text-slate-200"
                      }`}
                      title="Show only agreements where this is the ONLY failing criterion"
                    >
                      <input
                        type="checkbox"
                        checked={filterExclusiveOnly}
                        onChange={(e) => setFilterExclusiveOnly(e.target.checked)}
                        className="w-3 h-3 accent-violet-500"
                      />
                      <span className="text-xs font-medium whitespace-nowrap">Excl. only</span>
                    </label>
                  )}
                </div>

                {/* Exclusive mode indicator (from summary drill-through) */}
                {exclusiveDef && (
                  <div className="flex items-center gap-1 px-2 py-1 bg-violet-900/40 border border-violet-700 rounded text-xs text-violet-300">
                    <span className={`inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium ${exclusiveDef.badgeStyle}`}>{exclusiveDef.badge}</span>
                    <span className="font-medium">Exclusive: {exclusiveDef.label} only</span>
                    <button onClick={() => setExclusiveDef(null)} className="ml-1 text-violet-400 hover:text-violet-200 font-bold" title="Clear exclusive filter">×</button>
                  </div>
                )}

                {hasFilters && (
                  <button onClick={resetAllFilters} className="text-xs text-slate-500 hover:text-slate-300 underline ml-1">Reset all</button>
                )}
                <span className="ml-auto text-xs text-slate-500">
                  {(exclusiveDef || filterExclusiveOnly)
                    ? `${filteredRows.length.toLocaleString()} exclusive of ${baseRows.length.toLocaleString()} agreements`
                    : hasFilters
                    ? `${baseRows.length.toLocaleString()} of ${data.totalCount.toLocaleString()} agreements`
                    : `${data.totalCount.toLocaleString()} agreements`}
                </span>
              </div>

              {/* ── AGREEMENTS VIEW ── */}
              {viewMode === "agreements" && (
                <>
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-700 text-xs">
                      <thead className="bg-slate-800">
                        <tr>
                          <th onClick={() => handleSort("agreement_number")} className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200 whitespace-nowrap">Agreement{sortArrow("agreement_number")}</th>
                          <th className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Category</th>
                          <th className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Started</th>
                          <th className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Asset</th>
                          <th className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Merchant</th>
                          <th className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Funder</th>
                          <th className="px-2 py-2 text-center font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Term</th>
                          <th className="px-2 py-2 text-right font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">TU Score</th>
                          <th className="px-2 py-2 text-center font-medium text-blue-400 uppercase tracking-wider border-l border-slate-600 whitespace-nowrap">d1 Settled</th>
                          <th onClick={() => handleSort("d1_advance_rate")} className="px-2 py-2 text-right font-medium text-blue-400 uppercase tracking-wider cursor-pointer hover:text-blue-200 whitespace-nowrap">d1 AR{sortArrow("d1_advance_rate")}</th>
                          <th className="px-2 py-2 text-center font-medium text-blue-400 uppercase tracking-wider whitespace-nowrap">d1 Fund</th>
                          <th onClick={() => handleSort("d1_bbl_total")} className="px-2 py-2 text-right font-medium text-blue-400 uppercase tracking-wider cursor-pointer hover:text-blue-200 whitespace-nowrap">d1 BBL{sortArrow("d1_bbl_total")}</th>
                          <th className="px-2 py-2 text-center font-medium text-emerald-400 uppercase tracking-wider border-l border-slate-600 whitespace-nowrap">d2 Settled</th>
                          <th onClick={() => handleSort("d2_advance_rate")} className="px-2 py-2 text-right font-medium text-emerald-400 uppercase tracking-wider cursor-pointer hover:text-emerald-200 whitespace-nowrap">d2 AR{sortArrow("d2_advance_rate")}</th>
                          <th className="px-2 py-2 text-center font-medium text-emerald-400 uppercase tracking-wider whitespace-nowrap">d2 Fund</th>
                          <th onClick={() => handleSort("d2_bbl_total")} className="px-2 py-2 text-right font-medium text-emerald-400 uppercase tracking-wider cursor-pointer hover:text-emerald-200 whitespace-nowrap">d2 BBL{sortArrow("d2_bbl_total")}</th>
                          <th onClick={() => handleSort("bbl_change")} className="px-2 py-2 text-right font-medium text-amber-400 uppercase tracking-wider border-l border-slate-600 cursor-pointer hover:text-amber-200 whitespace-nowrap">Δ BBL{sortArrow("bbl_change")}</th>
                          <th onClick={() => handleSort("principal")} className="px-2 py-2 text-right font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200 whitespace-nowrap">Principal{sortArrow("principal")}</th>
                          <th className="px-2 py-2 text-center font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Flags</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-700">
                        {pagedRows.map((row) => <BucketRow key={row.agreement_number} row={row} />)}
                      </tbody>
                    </table>
                  </div>
                  {filteredRows.length === 0 && (
                    <p className="text-center py-8 text-slate-500 text-sm">No agreements match the selected filters.</p>
                  )}
                  {totalPages > 1 && (
                    <div className="flex items-center justify-between mt-4">
                      <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0} className="px-3 py-1 text-sm border border-slate-600 text-slate-300 rounded-md disabled:opacity-40 hover:bg-slate-800">Previous</button>
                      <span className="text-sm text-slate-100">Page {page + 1} of {totalPages} ({filteredRows.length.toLocaleString()} records)</span>
                      <button onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1} className="px-3 py-1 text-sm border border-slate-600 text-slate-300 rounded-md disabled:opacity-40 hover:bg-slate-800">Next</button>
                    </div>
                  )}
                </>
              )}

              {/* ── ELIGIBILITY SUMMARY VIEW ── */}
              {viewMode === "summary" && (
                <div className="overflow-x-auto">
                  <p className="text-xs text-slate-500 mb-3">
                    Click <span className="text-blue-400 font-medium">All ↗</span> to see every agreement failing a criterion.
                    Click <span className="text-violet-400 font-medium">Excl. only ↗</span> to see agreements failing <em>only</em> that criterion (no overlap with others).
                    Tip: use the <span className="text-violet-400 font-medium">Excl. only</span> checkbox in the filter bar to directly filter to exclusive failures.
                    Computed from {baseRows.length.toLocaleString()} agreement{baseRows.length !== 1 ? "s" : ""} matching current filters.
                  </p>
                  {eligibilitySummary.length === 0 ? (
                    <p className="text-center py-8 text-slate-500 text-sm">No eligibility issues in this bucket.</p>
                  ) : (
                    <table className="min-w-full divide-y divide-slate-700 text-xs">
                      <thead className="bg-slate-800">
                        <tr>
                          <th className="px-3 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Criterion</th>
                          <th className="px-3 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Badge</th>
                          <th className="px-3 py-2 text-center font-medium text-blue-400 uppercase tracking-wider whitespace-nowrap">All ↗</th>
                          <th className="px-3 py-2 text-center font-medium text-violet-400 uppercase tracking-wider whitespace-nowrap">Excl. only ↗</th>
                          <th className="px-3 py-2 text-right font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Principal (All)</th>
                          <th className="px-3 py-2 text-right font-medium text-violet-400 uppercase tracking-wider whitespace-nowrap">Principal (Excl.)</th>
                          <th className="px-3 py-2 text-right font-medium text-amber-400 uppercase tracking-wider whitespace-nowrap">Net Δ BBL (All)</th>
                          <th className="px-3 py-2 text-right font-medium text-violet-400 uppercase tracking-wider whitespace-nowrap">Net Δ BBL (Excl.)</th>
                          <th className="px-3 py-2 text-right font-medium text-emerald-400 uppercase tracking-wider whitespace-nowrap">d2 BBL</th>
                          <th className="px-3 py-2 text-right font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">Avg AR</th>
                          <th className="px-3 py-2 text-left font-medium text-slate-400 uppercase tracking-wider">Description</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-700">
                        {eligibilitySummary.map((row) => (
                          <tr key={row.def.key as string} className="hover:bg-slate-800/60">
                            <td className="px-3 py-2 text-slate-200 whitespace-nowrap font-medium">{row.def.label}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${row.def.badgeStyle}`}>{row.def.badge}</span>
                            </td>
                            {/* All count — clickable pill button */}
                            <td className="px-3 py-2 text-center whitespace-nowrap">
                              <button
                                onClick={() => drillIntoAll(row.def)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-900/40 text-blue-300 border border-blue-700 hover:bg-blue-800/60 hover:text-white transition-colors tabular-nums"
                                title={`View all ${row.count} agreements failing ${row.def.label}`}
                              >
                                {row.count.toLocaleString()} <span className="text-[10px]">↗</span>
                              </button>
                            </td>
                            {/* Exclusive count — clickable pill button */}
                            <td className="px-3 py-2 text-center whitespace-nowrap">
                              {row.exclusiveCount > 0 ? (
                                <button
                                  onClick={() => drillIntoExclusive(row.def)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-violet-900/40 text-violet-300 border border-violet-700 hover:bg-violet-800/60 hover:text-white transition-colors tabular-nums"
                                  title={`View ${row.exclusiveCount} agreements failing ONLY ${row.def.label}`}
                                >
                                  {row.exclusiveCount.toLocaleString()} <span className="text-[10px]">↗</span>
                                </button>
                              ) : (
                                <span className="text-slate-600 tabular-nums text-xs">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-300">{formatCurrencyDecimal(row.totalPrincipal)}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-violet-300">{formatCurrencyDecimal(row.exclusivePrincipal)}</td>
                            <td className={`px-3 py-2 text-right tabular-nums font-medium ${row.totalBblChange >= 0 ? "text-green-400" : "text-red-400"}`}>
                              {row.totalBblChange >= 0 ? "+" : ""}{formatCurrencyDecimal(row.totalBblChange)}
                            </td>
                            <td className={`px-3 py-2 text-right tabular-nums font-medium ${row.exclusiveBblChange >= 0 ? "text-violet-300" : "text-violet-400"}`}>
                              {row.exclusiveBblChange >= 0 ? "+" : ""}{formatCurrencyDecimal(row.exclusiveBblChange)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-emerald-400">{formatCurrencyDecimal(row.totalD2Bbl)}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-300">{formatAR(row.avgD2AdvanceRate)}</td>
                            <td className="px-3 py-2 text-slate-500 text-[11px] max-w-[280px]">{row.def.description}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t border-slate-600 bg-slate-800/50">
                        <tr>
                          <td colSpan={4} className="px-3 py-2 text-xs text-slate-400 font-medium">
                            Actual net movement — {eligibilitySummary.length} criteria active (All columns overlap; Excl. columns are non-overlapping)
                          </td>
                          <td className="px-3 py-2 text-right text-xs text-slate-400">—</td>
                          <td className="px-3 py-2 text-right text-xs text-slate-400">—</td>
                          <td className="px-3 py-2 text-right text-xs font-medium text-amber-400 tabular-nums">
                            {(() => { const t = baseRows.reduce((s, r) => s + r.bbl_change, 0); return `${t >= 0 ? "+" : ""}${formatCurrencyDecimal(t)}`; })()}
                          </td>
                          <td colSpan={4} />
                        </tr>
                      </tfoot>
                    </table>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="text-center py-10 text-slate-500">No agreements in this bucket.</p>
          )}
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

function BucketRow({ row }: { row: BridgeBucketRow }) {
  const arChanged = row.d1_advance_rate !== row.d2_advance_rate;
  const fundChanged = row.d1_fundable_flag !== row.d2_fundable_flag;
  const settledChanged = (row.d1_settled_date == null) !== (row.d2_settled_date == null);
  return (
    <tr className="hover:bg-slate-800">
      <td className="px-2 py-1.5 text-slate-100 font-mono whitespace-nowrap">{row.agreement_number}</td>
      <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap">
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-700 text-slate-300">{row.bridge_category}</span>
      </td>
      <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap">{formatDate(row.agreement_started_date)}</td>
      <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap">{row.asset_category}</td>
      <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap max-w-[120px] truncate">{row.merchant_name}</td>
      <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap max-w-[100px] truncate">{row.current_funder_name || "—"}</td>
      <td className="px-2 py-1.5 text-center text-slate-300 whitespace-nowrap">{row.loan_term_months != null ? `${row.loan_term_months}m` : "—"}</td>
      <td className="px-2 py-1.5 text-right text-slate-300">{row.transunion_score ?? "—"}</td>
      {/* d1 */}
      <td className={`px-2 py-1.5 text-center border-l border-slate-700 ${settledChanged ? "font-bold" : ""}`}>
        {row.d1_settled_date ? <span className="text-red-400 text-[10px]">{formatDate(row.d1_settled_date)}</span> : <span className="text-slate-600">—</span>}
      </td>
      <td className={`px-2 py-1.5 text-right ${arChanged ? "font-bold text-amber-400" : "text-slate-300"}`}>{formatAR(row.d1_advance_rate)}</td>
      <td className={`px-2 py-1.5 text-center ${fundChanged ? "font-bold" : ""}`}>
        <span className={formatFlagClass(row.d1_fundable_flag)}>{formatFlag(row.d1_fundable_flag)}</span>
      </td>
      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums">{formatCurrencyDecimal(row.d1_bbl_total)}</td>
      {/* d2 */}
      <td className={`px-2 py-1.5 text-center border-l border-slate-700 ${settledChanged ? "font-bold" : ""}`}>
        {row.d2_settled_date ? <span className="text-red-400 text-[10px]">{formatDate(row.d2_settled_date)}</span> : <span className="text-slate-600">—</span>}
      </td>
      <td className={`px-2 py-1.5 text-right ${arChanged ? "font-bold text-amber-400" : "text-slate-300"}`}>{formatAR(row.d2_advance_rate)}</td>
      <td className={`px-2 py-1.5 text-center ${fundChanged ? "font-bold" : ""}`}>
        <span className={formatFlagClass(row.d2_fundable_flag)}>{formatFlag(row.d2_fundable_flag)}</span>
      </td>
      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums">{formatCurrencyDecimal(row.d2_bbl_total)}</td>
      {/* delta */}
      <td className={`px-2 py-1.5 text-right font-medium tabular-nums border-l border-slate-700 ${row.bbl_change > 0 ? "text-green-400" : row.bbl_change < 0 ? "text-red-400" : "text-slate-500"}`}>
        {row.bbl_change > 0 ? "+" : ""}{formatCurrencyDecimal(row.bbl_change)}
      </td>
      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums">{formatCurrencyDecimal(row.principal)}</td>
      {/* Flags */}
      <td className="px-2 py-1.5 text-center whitespace-nowrap">
        <div className="flex flex-wrap gap-0.5 justify-center">
          {row.for_business && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-purple-900/40 text-purple-400" title="SME Agreement">SME</span>
          )}
          {FLAG_DEFS.map((def) =>
            rowFailsFlag(row, def) ? (
              <span key={def.key as string} className={`inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium ${def.badgeStyle}`} title={def.label}>
                {def.badge}
              </span>
            ) : null
          )}
        </div>
      </td>
    </tr>
  );
}
