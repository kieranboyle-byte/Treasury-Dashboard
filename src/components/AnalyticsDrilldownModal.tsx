"use client";

import { useState, useMemo } from "react";
import { AnalyticsDrilldownRow } from "@/types";
import { formatCurrency, formatPercent } from "@/lib/formatters";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { Spinner } from "@/components/Spinner";
import { ModalPortal } from "./ModalPortal";

interface AnalyticsDrilldownModalProps {
  chartTitle: string;
  band: string;
  snapDate: string;
  rows: AnalyticsDrilldownRow[];
  totalCount: number;
  isLoading: boolean;
  fetchError: string | null;
  /** URLSearchParams without format=json — used for CSV export */
  exportParams: URLSearchParams;
  onClose: () => void;
  onRetry: () => void;
}

type SortField = keyof AnalyticsDrilldownRow;
type SortDir = "asc" | "desc";

const PAGE_SIZE = 25;

const COLUMNS: { key: SortField; label: string; align: "left" | "right" }[] = [
  { key: "agreement_number",              label: "Agreement #", align: "left"  },
  { key: "display_name",                  label: "Customer",    align: "left"  },
  { key: "merchant_name",                 label: "Merchant",    align: "left"  },
  { key: "asset_category",               label: "Asset Cat.",  align: "left"  },
  { key: "for_business",                  label: "Type",        align: "left"  },
  { key: "outstanding_principal_balance", label: "OPB",         align: "right" },
  { key: "current_residual_value_net",    label: "RV",          align: "right" },
  { key: "advance_rate",                  label: "Adv. Rate",   align: "right" },
  { key: "transunion_score",              label: "TU Score",    align: "right" },
  { key: "current_funder_name",           label: "Funder",      align: "left"  },
];

export default function AnalyticsDrilldownModal({
  chartTitle,
  band,
  snapDate,
  rows,
  totalCount,
  isLoading,
  fetchError,
  exportParams,
  onClose,
  onRetry,
}: AnalyticsDrilldownModalProps) {
  const [sortField, setSortField] = useState<SortField>("outstanding_principal_balance");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(0);

  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  useEscapeKey(onClose);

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
      [...rows].sort((a, b) => {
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
      }),
    [rows, sortField, sortDir]
  );

  const totalPages = Math.ceil(sortedRows.length / PAGE_SIZE);
  const pagedRows = sortedRows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const handleExportCSV = () => {
    window.location.href = `/api/analytics-ppr?${exportParams.toString()}`;
  };

  function formatCell(row: AnalyticsDrilldownRow, key: SortField): string {
    const val = row[key];
    if (val === null || val === undefined) return "—";
    if (key === "outstanding_principal_balance" || key === "current_residual_value_net") {
      return formatCurrency(val as number);
    }
    if (key === "advance_rate") return formatPercent((val as number) * 100);
    if (key === "for_business") return (val as boolean) ? "SME" : "Consumer";
    return String(val);
  }

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
        onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        <div
          ref={focusTrapRef}
          role="dialog"
          aria-modal="true"
          aria-label={`Drilldown: ${chartTitle} — ${band}`}
          className="bg-slate-900 border border-slate-700 rounded-lg shadow-xl max-w-7xl w-full max-h-[90vh] flex flex-col"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700">
            <div>
              <h2 className="text-lg font-bold text-white">{chartTitle}</h2>
              <p className="text-sm text-slate-400">Band: <span className="text-slate-200">{band}</span> | Date: {snapDate}</p>
            </div>
            <button
              onClick={onClose}
              aria-label="Close drilldown"
              className="text-slate-500 hover:text-slate-300 text-2xl leading-none"
            >
              &times;
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-auto px-6 py-4">
            {isLoading ? (
              <div className="flex items-center justify-center py-20">
                <Spinner />
              </div>
            ) : fetchError ? (
              <div className="py-10 text-center">
                <p className="text-red-400 text-sm mb-3">Failed to load: {fetchError}</p>
                <button
                  onClick={onRetry}
                  className="px-4 py-2 text-sm bg-slate-700 text-white rounded hover:bg-slate-600"
                >
                  Retry
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-4">
                  <p className="text-sm text-slate-100">
                    <span className="font-medium">{totalCount.toLocaleString()}</span> agreements
                  </p>
                  <button
                    onClick={handleExportCSV}
                    className="hidden sm:block px-4 py-2 text-sm font-medium text-white bg-green-700 rounded-md hover:bg-green-600 transition-colors"
                  >
                    Export CSV
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-700 text-sm">
                    <thead className="bg-slate-800">
                      <tr>
                        {COLUMNS.map((col) => (
                          <th
                            key={col.key}
                            onClick={() => handleSort(col.key)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleSort(col.key);
                              }
                            }}
                            tabIndex={0}
                            role="columnheader"
                            aria-sort={
                              sortField === col.key
                                ? sortDir === "asc" ? "ascending" : "descending"
                                : "none"
                            }
                            className={`px-3 py-2 font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200 ${
                              col.align === "right" ? "text-right" : "text-left"
                            }`}
                          >
                            {col.label}
                            {sortField === col.key && (
                              <span className="ml-1">{sortDir === "asc" ? "▲" : "▼"}</span>
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-700">
                      {pagedRows.map((row) => (
                        <tr key={row.agreement_number} className="hover:bg-slate-800">
                          {COLUMNS.map((col) => (
                            <td
                              key={col.key}
                              className={`px-3 py-2 whitespace-nowrap text-slate-100 ${
                                col.align === "right" ? "text-right" : "text-left"
                              }`}
                            >
                              {formatCell(row, col.key)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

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
                      Page {page + 1} of {totalPages} ({sortedRows.length.toLocaleString()} records)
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
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
