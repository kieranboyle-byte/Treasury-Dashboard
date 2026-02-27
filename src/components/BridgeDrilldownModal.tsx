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

type EligFilter =
  | "all"
  // status
  | "fundable"
  | "not_fundable"
  | "eligible"
  | "not_eligible"
  | "exception"
  // score checks
  | "tu_fail"
  | "raylo_fail"
  // eligibility rule fails (flag=0 means fail)
  | "defaulted"
  | "term_over_36"
  | "ineligible_equip"
  | "qualifying_equip"
  | "over_2_pia"
  | "balance_max"
  | "is_employee"
  | "not_rgl_perch"
  | "ineligible_fpc"
  | "ineligible_ltd"
  // exception / problem flags (flag=1 means problem)
  | "settled"
  | "nee"
  | "mandatory_fpa"
  | "nosias"
  | "deceased"
  | "asset_return"
  | "withdrawn"
  | "designated_inel";

const PAGE_SIZE = 50;

function formatAR(val: number): string {
  return formatPercent(val * 100);
}

function formatFlag(val: number): string {
  return val === 1 ? "\u2713" : "\u2717";
}

function formatFlagClass(val: number): string {
  return val === 1 ? "text-green-400" : "text-red-400";
}

function formatDate(dateStr: string): string {
  if (!dateStr) return "\u2014";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" });
}

function applyEligFilter(row: BridgeBucketRow, filter: EligFilter): boolean {
  switch (filter) {
    // status
    case "fundable":          return row.fundable_receivable_flag === 1;
    case "not_fundable":      return row.fundable_receivable_flag === 0;
    case "eligible":          return row.eligible_receivable_flag === 1;
    case "not_eligible":      return row.eligible_receivable_flag === 0;
    case "exception":         return row.exception_receivable_flag === 1;
    // score checks
    case "tu_fail":           return row.transunion_score_flag === 0;
    case "raylo_fail":        return row.raylo_score_flag === 0;
    // eligibility rule fails (0 = fail)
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
    // problem flags (1 = problem)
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

export default function BridgeDrilldownModal({
  sort,
  bucketName,
  date1,
  date2,
  onClose,
}: BridgeDrilldownModalProps) {
  const [data, setData] = useState<BridgeDrilldownResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [sortField, setSortField] = useState<SortField>("bbl_change");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(0);

  // Filters
  const [filterAsset, setFilterAsset] = useState("all");
  const [filterMerchant, setFilterMerchant] = useState("all");
  const [filterFunder, setFilterFunder] = useState("all");
  const [filterElig, setFilterElig] = useState<EligFilter>("all");

  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  useEscapeKey(onClose);

  const doFetch = useCallback(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setFetchError(null);
    const fetchParams = new URLSearchParams({ date1, date2, sort: String(sort) });
    fetch(
      `/api/bridge-drilldown?${fetchParams.toString()}`,
      { signal: controller.signal }
    )
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: BridgeDrilldownResponse) => {
        setData(d);
        setIsLoading(false);
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        setFetchError(err.message || "Failed to load");
        setIsLoading(false);
      });
    return controller;
  }, [sort, date1, date2]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching external data is the intended use of effects
    const controller = doFetch();
    return () => controller.abort();
  }, [doFetch]);

  // Reset page when filters change
  useEffect(() => { setPage(0); }, [filterAsset, filterMerchant, filterFunder, filterElig]);

  const handleSort = (field: SortField) => {
    if (field === sortField) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("desc");
    }
    setPage(0);
  };

  // Distinct options for dropdowns (derived from data)
  const assetOptions = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.rows.map((r) => r.asset_category).filter(Boolean))).sort();
  }, [data]);

  const merchantOptions = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.rows.map((r) => r.merchant_name).filter(Boolean))).sort();
  }, [data]);

  const funderOptions = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.rows.map((r) => r.current_funder_name).filter(Boolean))).sort();
  }, [data]);

  const sortedRows = useMemo(
    () =>
      data
        ? [...data.rows].sort((a, b) => {
            const aVal = a[sortField];
            const bVal = b[sortField];
            if (aVal === null || aVal === undefined) return 1;
            if (bVal === null || bVal === undefined) return -1;
            if (typeof aVal === "string" && typeof bVal === "string") {
              return sortDir === "asc" ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
            }
            const aNum = Number(aVal);
            const bNum = Number(bVal);
            if (isNaN(aNum)) return 1;
            if (isNaN(bNum)) return -1;
            const diff = aNum - bNum;
            return sortDir === "asc" ? diff : -diff;
          })
        : [],
    [data, sortField, sortDir]
  );

  const filteredRows = useMemo(
    () =>
      sortedRows.filter((row) => {
        if (filterAsset !== "all" && row.asset_category !== filterAsset) return false;
        if (filterMerchant !== "all" && row.merchant_name !== filterMerchant) return false;
        if (filterFunder !== "all" && row.current_funder_name !== filterFunder) return false;
        if (!applyEligFilter(row, filterElig)) return false;
        return true;
      }),
    [sortedRows, filterAsset, filterMerchant, filterFunder, filterElig]
  );

  const totalPages = Math.ceil(filteredRows.length / PAGE_SIZE);
  const pagedRows = filteredRows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const handleExportCSV = () => {
    const params = new URLSearchParams({ date1, date2, sort: String(sort), format: "csv" });
    window.location.href = `/api/bridge-drilldown?${params.toString()}`;
  };

  const sortArrow = (field: SortField) =>
    sortField === field ? (sortDir === "asc" ? " \u25B2" : " \u25BC") : "";

  const hasFilters = filterAsset !== "all" || filterMerchant !== "all" || filterFunder !== "all" || filterElig !== "all";

  const selectClass = "bg-slate-800 border border-slate-600 text-slate-200 text-xs rounded px-2 py-1 focus:outline-none focus:border-slate-400";

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label={`Bridge drilldown: ${bucketName}`} className="bg-slate-900 border border-slate-700 rounded-lg shadow-xl max-w-[95vw] w-full max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700">
          <div>
            <h2 className="text-lg font-bold text-white">{bucketName}</h2>
            <p className="text-sm text-slate-400">
              {formatDate(date1)} &rarr; {formatDate(date2)}
              {data && ` | ${data.totalCount.toLocaleString()} agreements | Net BBL: ${formatCurrencyDecimal(data.totalBblChange)}`}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {data && data.rows.length > 0 && (
              <button
                onClick={handleExportCSV}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-500 transition-colors"
              >
                Export CSV
              </button>
            )}
            <button
              onClick={onClose}
              aria-label="Close drilldown"
              className="text-slate-500 hover:text-slate-300 text-2xl leading-none"
            >
              &times;
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto px-6 py-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-20">
              <Spinner />
            </div>
          ) : fetchError ? (
            <div className="py-10">
              <ErrorBanner message={`Drilldown failed: ${fetchError}`} onRetry={doFetch} />
            </div>
          ) : data && data.rows.length > 0 ? (
            <>
              {/* Filter bar */}
              <div className="flex flex-wrap items-center gap-2 mb-3 pb-3 border-b border-slate-700">
                {/* Asset */}
                <div className="flex items-center gap-1">
                  <span className="text-xs text-slate-500 uppercase tracking-wide">Asset</span>
                  <select value={filterAsset} onChange={(e) => setFilterAsset(e.target.value)} className={selectClass}>
                    <option value="all">All</option>
                    {assetOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                {/* Merchant */}
                <div className="flex items-center gap-1">
                  <span className="text-xs text-slate-500 uppercase tracking-wide">Merchant</span>
                  <select value={filterMerchant} onChange={(e) => setFilterMerchant(e.target.value)} className={selectClass}>
                    <option value="all">All</option>
                    {merchantOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                {/* Funder */}
                {funderOptions.length > 1 && (
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-500 uppercase tracking-wide">Funder</span>
                    <select value={filterFunder} onChange={(e) => setFilterFunder(e.target.value)} className={selectClass}>
                      <option value="all">All</option>
                      {funderOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </div>
                )}
                {/* Eligibility */}
                <div className="flex items-center gap-1">
                  <span className="text-xs text-slate-500 uppercase tracking-wide">Eligibility</span>
                  <select value={filterElig} onChange={(e) => setFilterElig(e.target.value as EligFilter)} className={selectClass}>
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
                </div>
                {/* Reset */}
                {hasFilters && (
                  <button
                    onClick={() => { setFilterAsset("all"); setFilterMerchant("all"); setFilterFunder("all"); setFilterElig("all"); }}
                    className="text-xs text-slate-500 hover:text-slate-300 underline ml-1"
                  >
                    Reset filters
                  </button>
                )}
                {/* Count */}
                <span className="ml-auto text-xs text-slate-500">
                  {hasFilters
                    ? `Showing ${filteredRows.length.toLocaleString()} of ${data.totalCount.toLocaleString()} agreements`
                    : `${data.totalCount.toLocaleString()} agreements`}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-700 text-xs">
                  <thead className="bg-slate-800">
                    <tr>
                      <th
                        onClick={() => handleSort("agreement_number")}
                        className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200 whitespace-nowrap"
                      >
                        Agreement{sortArrow("agreement_number")}
                      </th>
                      <th className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">
                        Category
                      </th>
                      <th className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">
                        Started
                      </th>
                      <th className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">
                        Asset
                      </th>
                      <th className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">
                        Merchant
                      </th>
                      <th className="px-2 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">
                        Funder
                      </th>
                      <th className="px-2 py-2 text-center font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">
                        Term
                      </th>
                      <th className="px-2 py-2 text-right font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">
                        TU Score
                      </th>
                      {/* d1 columns */}
                      <th className="px-2 py-2 text-center font-medium text-blue-400 uppercase tracking-wider border-l border-slate-600 whitespace-nowrap">
                        d1 Settled
                      </th>
                      <th
                        onClick={() => handleSort("d1_advance_rate")}
                        className="px-2 py-2 text-right font-medium text-blue-400 uppercase tracking-wider cursor-pointer hover:text-blue-200 whitespace-nowrap"
                      >
                        d1 AR{sortArrow("d1_advance_rate")}
                      </th>
                      <th className="px-2 py-2 text-center font-medium text-blue-400 uppercase tracking-wider whitespace-nowrap">
                        d1 Fund
                      </th>
                      <th
                        onClick={() => handleSort("d1_bbl_total")}
                        className="px-2 py-2 text-right font-medium text-blue-400 uppercase tracking-wider cursor-pointer hover:text-blue-200 whitespace-nowrap"
                      >
                        d1 BBL{sortArrow("d1_bbl_total")}
                      </th>
                      {/* d2 columns */}
                      <th className="px-2 py-2 text-center font-medium text-emerald-400 uppercase tracking-wider border-l border-slate-600 whitespace-nowrap">
                        d2 Settled
                      </th>
                      <th
                        onClick={() => handleSort("d2_advance_rate")}
                        className="px-2 py-2 text-right font-medium text-emerald-400 uppercase tracking-wider cursor-pointer hover:text-emerald-200 whitespace-nowrap"
                      >
                        d2 AR{sortArrow("d2_advance_rate")}
                      </th>
                      <th className="px-2 py-2 text-center font-medium text-emerald-400 uppercase tracking-wider whitespace-nowrap">
                        d2 Fund
                      </th>
                      <th
                        onClick={() => handleSort("d2_bbl_total")}
                        className="px-2 py-2 text-right font-medium text-emerald-400 uppercase tracking-wider cursor-pointer hover:text-emerald-200 whitespace-nowrap"
                      >
                        d2 BBL{sortArrow("d2_bbl_total")}
                      </th>
                      {/* delta */}
                      <th
                        onClick={() => handleSort("bbl_change")}
                        className="px-2 py-2 text-right font-medium text-amber-400 uppercase tracking-wider border-l border-slate-600 cursor-pointer hover:text-amber-200 whitespace-nowrap"
                      >
                        &Delta; BBL{sortArrow("bbl_change")}
                      </th>
                      <th
                        onClick={() => handleSort("principal")}
                        className="px-2 py-2 text-right font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200 whitespace-nowrap"
                      >
                        Principal{sortArrow("principal")}
                      </th>
                      <th className="px-2 py-2 text-center font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">
                        Flags
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700">
                    {pagedRows.map((row) => (
                      <BucketRow key={row.agreement_number} row={row} />
                    ))}
                  </tbody>
                </table>
              </div>

              {filteredRows.length === 0 && (
                <p className="text-center py-8 text-slate-500 text-sm">No agreements match the selected filters.</p>
              )}

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between mt-4">
                  <button
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={page === 0}
                    className="px-3 py-1 text-sm border border-slate-600 text-slate-300 rounded-md disabled:opacity-40 hover:bg-slate-800"
                  >
                    Previous
                  </button>
                  <span className="text-sm text-slate-100">
                    Page {page + 1} of {totalPages} ({filteredRows.length.toLocaleString()} records)
                  </span>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    disabled={page >= totalPages - 1}
                    className="px-3 py-1 text-sm border border-slate-600 text-slate-300 rounded-md disabled:opacity-40 hover:bg-slate-800"
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="text-center py-10 text-slate-500">
              No agreements in this bucket.
            </p>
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
  const settledChanged =
    (row.d1_settled_date == null) !== (row.d2_settled_date == null);

  return (
    <tr className="hover:bg-slate-800">
      <td className="px-2 py-1.5 text-slate-100 font-mono whitespace-nowrap">
        {row.agreement_number}
      </td>
      <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap">
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-700 text-slate-300">
          {row.bridge_category}
        </span>
      </td>
      <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap">
        {formatDate(row.agreement_started_date)}
      </td>
      <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap">
        {row.asset_category}
      </td>
      <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap max-w-[120px] truncate">
        {row.merchant_name}
      </td>
      <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap max-w-[100px] truncate">
        {row.current_funder_name || "\u2014"}
      </td>
      <td className="px-2 py-1.5 text-center text-slate-300 whitespace-nowrap">
        {row.loan_term_months != null ? `${row.loan_term_months}m` : "\u2014"}
      </td>
      <td className="px-2 py-1.5 text-right text-slate-300">
        {row.transunion_score ?? "\u2014"}
      </td>
      {/* d1 */}
      <td className={`px-2 py-1.5 text-center border-l border-slate-700 ${settledChanged ? "font-bold" : ""}`}>
        {row.d1_settled_date ? (
          <span className="text-red-400 text-[10px]">{formatDate(row.d1_settled_date)}</span>
        ) : (
          <span className="text-slate-600">&mdash;</span>
        )}
      </td>
      <td className={`px-2 py-1.5 text-right ${arChanged ? "font-bold text-amber-400" : "text-slate-300"}`}>
        {formatAR(row.d1_advance_rate)}
      </td>
      <td className={`px-2 py-1.5 text-center ${fundChanged ? "font-bold" : ""}`}>
        <span className={formatFlagClass(row.d1_fundable_flag)}>
          {formatFlag(row.d1_fundable_flag)}
        </span>
      </td>
      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums">
        {formatCurrencyDecimal(row.d1_bbl_total)}
      </td>
      {/* d2 */}
      <td className={`px-2 py-1.5 text-center border-l border-slate-700 ${settledChanged ? "font-bold" : ""}`}>
        {row.d2_settled_date ? (
          <span className="text-red-400 text-[10px]">{formatDate(row.d2_settled_date)}</span>
        ) : (
          <span className="text-slate-600">&mdash;</span>
        )}
      </td>
      <td className={`px-2 py-1.5 text-right ${arChanged ? "font-bold text-amber-400" : "text-slate-300"}`}>
        {formatAR(row.d2_advance_rate)}
      </td>
      <td className={`px-2 py-1.5 text-center ${fundChanged ? "font-bold" : ""}`}>
        <span className={formatFlagClass(row.d2_fundable_flag)}>
          {formatFlag(row.d2_fundable_flag)}
        </span>
      </td>
      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums">
        {formatCurrencyDecimal(row.d2_bbl_total)}
      </td>
      {/* delta */}
      <td
        className={`px-2 py-1.5 text-right font-medium tabular-nums border-l border-slate-700 ${
          row.bbl_change > 0
            ? "text-green-400"
            : row.bbl_change < 0
            ? "text-red-400"
            : "text-slate-500"
        }`}
      >
        {row.bbl_change > 0 ? "+" : ""}
        {formatCurrencyDecimal(row.bbl_change)}
      </td>
      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums">
        {formatCurrencyDecimal(row.principal)}
      </td>
      {/* Flags — show only active/failing flags */}
      <td className="px-2 py-1.5 text-center whitespace-nowrap">
        <div className="flex flex-wrap gap-0.5 justify-center">
          {/* Classification */}
          {row.for_business && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-purple-900/40 text-purple-400" title="SME Agreement">SME</span>
          )}
          {row.non_enrolment_exclusion_flag === 1 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-orange-900/40 text-orange-400" title="Non-Enrolment Exclusion">NEE</span>
          )}
          {/* Status flags */}
          {row.is_settled_flag === 1 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Settled">SETL</span>
          )}
          {row.designated_ineligible_flag === 1 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-red-900/40 text-red-400" title="Designated Ineligible">DESIG</span>
          )}
          {row.withdrawn_receivable_flag === 1 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Withdrawn Receivable">WDN</span>
          )}
          {row.asset_return_flag === 1 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Asset Return">RET</span>
          )}
          {/* Eligibility */}
          {row.eligible_receivable_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-red-900/40 text-red-400" title="Ineligible Receivable">INEL</span>
          )}
          {row.exception_receivable_flag === 1 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Exception Receivable">EXC</span>
          )}
          {/* Score fails */}
          {row.transunion_score_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-red-900/40 text-red-400" title="TU Score Fail">TU✗</span>
          )}
          {row.raylo_score_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-red-900/40 text-red-400" title="Raylo Score Fail">RS✗</span>
          )}
          {/* Rule fails */}
          {row.not_defaulted_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-red-900/40 text-red-400" title="Defaulted">DEF</span>
          )}
          {row.max_original_term_36_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Term > 36 months">T&gt;36</span>
          )}
          {row.eligible_equipment_type_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-red-900/40 text-red-400" title="Ineligible Equipment Type">EQ✗</span>
          )}
          {row.qualifying_equipment_type_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Non-Qualifying Equipment">QEQ✗</span>
          )}
          {row.not_greater_than_2_pia_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Over 2 PIAs">&gt;2P</span>
          )}
          {row.origination_balance_max_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Origination Balance Max">OBM✗</span>
          )}
          {row.not_an_employee_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-red-900/40 text-red-400" title="Is Employee">EMP</span>
          )}
          {row.rgl_own_book_perch_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-red-900/40 text-red-400" title="Non-RGL / Perch">RGL✗</span>
          )}
          {row.eligible_fpc_provider_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Ineligible FPC Provider">FPC✗</span>
          )}
          {row.eligible_ltd_company_flag === 0 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Ineligible Ltd Company">LTD✗</span>
          )}
          {row.mandatory_fpa_notification_flag === 1 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-amber-900/40 text-amber-400" title="Mandatory FPA Notification">FPA</span>
          )}
          {row.non_remediated_nosias_flag === 1 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-red-900/40 text-red-400" title="Non-Remediated NOSIAS">NOS</span>
          )}
          {row.deceased_flag === 1 && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-red-900/40 text-red-400" title="Deceased">DEC</span>
          )}
        </div>
      </td>
    </tr>
  );
}
