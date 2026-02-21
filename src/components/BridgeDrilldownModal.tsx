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

  const handleSort = (field: SortField) => {
    if (field === sortField) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("desc");
    }
    setPage(0);
  };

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

  const totalPages = Math.ceil(sortedRows.length / PAGE_SIZE);
  const pagedRows = sortedRows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const handleExportCSV = () => {
    const params = new URLSearchParams({ date1, date2, sort: String(sort), format: "csv" });
    window.location.href = `/api/bridge-drilldown?${params.toString()}`;
  };

  const sortArrow = (field: SortField) =>
    sortField === field ? (sortDir === "asc" ? " \u25B2" : " \u25BC") : "";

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
                    Page {page + 1} of {totalPages} ({sortedRows.length} records)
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
      <td className="px-2 py-1.5 text-center whitespace-nowrap">
        {row.for_business && (
          <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-purple-900/40 text-purple-400 mr-0.5">
            SME
          </span>
        )}
        {row.non_enrolment_exclusion_flag === 1 && (
          <span className="inline-flex items-center px-1 py-0.5 rounded text-[9px] font-medium bg-orange-900/40 text-orange-400">
            NEE
          </span>
        )}
      </td>
    </tr>
  );
}
