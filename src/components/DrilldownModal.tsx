"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { DrilldownResponse, DrilldownRow } from "@/types";
import { getCovenantByCode } from "@/lib/covenants";
import { formatCurrency, formatPercent } from "@/lib/formatters";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import ErrorBanner from "@/components/ErrorBanner";
import { Spinner } from "@/components/Spinner";
import { ModalPortal } from "./ModalPortal";

interface DrilldownModalProps {
  covenant: string;
  date: string;
  onClose: () => void;
}

type SortField = keyof DrilldownRow;
type SortDir = "asc" | "desc";

const PAGE_SIZE = 25;

const COLUMNS: { key: SortField; label: string; align: "left" | "right" }[] = [
  { key: "agreement_number", label: "Agreement #", align: "left" },
  { key: "customer_number", label: "Customer #", align: "left" },
  { key: "transunion_score", label: "TU Score", align: "right" },
  { key: "asset_category", label: "Asset Category", align: "left" },
  { key: "merchant_name", label: "Merchant", align: "left" },
  { key: "for_business", label: "Business?", align: "left" },
  { key: "fundable_receivables_balance", label: "Fundable Balance", align: "right" },
  { key: "total_bbl", label: "Total BBL", align: "right" },
  { key: "advance_rate", label: "Advance Rate", align: "right" },
];

export default function DrilldownModal({
  covenant,
  date,
  onClose,
}: DrilldownModalProps) {
  const [data, setData] = useState<DrilldownResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [sortField, setSortField] = useState<SortField>("fundable_receivables_balance");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(0);

  const covDef = getCovenantByCode(covenant);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  useEscapeKey(onClose);

  const doFetch = useCallback(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setFetchError(null);
    const fetchParams = new URLSearchParams({ covenant, date });
    fetch(`/api/drilldown?${fetchParams.toString()}`, {
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: DrilldownResponse) => {
        setData(d);
        setIsLoading(false);
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        setFetchError(err.message || "Failed to load drilldown data");
        setIsLoading(false);
      });
    return controller;
  }, [covenant, date]);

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
              return sortDir === "asc"
                ? aVal.localeCompare(bVal)
                : bVal.localeCompare(aVal);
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
    const params = new URLSearchParams({ covenant, date, format: "csv" });
    window.location.href = `/api/drilldown?${params.toString()}`;
  };

  const handleExportPPR = () => {
    const params = new URLSearchParams({ covenant, date });
    window.location.href = `/api/covenant-ppr?${params.toString()}`;
  };

  function formatCell(row: DrilldownRow, key: SortField): string {
    const val = row[key];
    if (val === null || val === undefined) return "—";
    if (key === "fundable_receivables_balance" || key === "total_bbl")
      return formatCurrency(val as number);
    if (key === "advance_rate") return formatPercent((val as number) * 100);
    if (key === "for_business") return val ? "Yes" : "No";
    return String(val);
  }

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label={`Drilldown for covenant ${covenant}`} className="bg-slate-900 border border-slate-700 rounded-lg shadow-xl max-w-6xl w-[calc(100vw-2rem)] max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700">
          <div>
            <h2 className="text-lg font-bold text-white">
              Covenant {covenant} — {covDef?.name}
            </h2>
            <p className="text-sm text-slate-400">
              Date: {date} | Threshold: {covDef ? formatPercent(covDef.threshold) : "—"}
            </p>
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
          ) : data ? (
            <>
              {/* Summary */}
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-slate-100">
                  <span className="font-medium">{data.totalCount}</span> agreements
                  {" | Total balance: "}
                  <span className="font-medium">
                    {formatCurrency(data.totalBalance)}
                  </span>
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleExportCSV}
                    className="hidden sm:block px-4 py-2 text-sm font-medium text-white bg-green-700 rounded-md hover:bg-green-600 transition-colors"
                  >
                    Export CSV
                  </button>
                  <button
                    onClick={handleExportPPR}
                    className="hidden sm:block px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-md hover:bg-blue-600 transition-colors"
                  >
                    Export PPR
                  </button>
                </div>
              </div>

              {/* Table */}
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-700 text-sm">
                  <thead className="bg-slate-800">
                    <tr>
                      {COLUMNS.map((col) => (
                        <th
                          key={col.key}
                          onClick={() => handleSort(col.key)}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleSort(col.key); } }}
                          tabIndex={0}
                          role="columnheader"
                          aria-sort={sortField === col.key ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                          className={`px-3 py-2 font-medium text-slate-400 uppercase tracking-wider cursor-pointer hover:text-slate-200 ${
                            col.align === "right" ? "text-right" : "text-left"
                          }`}
                        >
                          {col.label}
                          {sortField === col.key && (
                            <span className="ml-1">
                              {sortDir === "asc" ? "▲" : "▼"}
                            </span>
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
          ) : fetchError ? (
            <div className="py-10">
              <ErrorBanner
                message={`Drilldown failed: ${fetchError}`}
                onRetry={doFetch}
              />
            </div>
          ) : (
            <p className="text-center py-10 text-slate-500">
              No drilldown data available.
            </p>
          )}
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
