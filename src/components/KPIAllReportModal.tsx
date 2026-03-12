"use client";

import { useState, useMemo } from "react";
import { CovenantSnapshot } from "@/types";
import { computeKPIs, getKPIValue } from "@/lib/compute";
import { formatCurrency, formatDisplayDate } from "@/lib/formatters";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { ModalPortal } from "./ModalPortal";

interface KPIAllReportModalProps {
  snapshots: CovenantSnapshot[];
  selectedDate: string;
  onClose: () => void;
}

export default function KPIAllReportModal({
  snapshots,
  selectedDate,
  onClose,
}: KPIAllReportModalProps) {
  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  useEscapeKey(onClose);

  const kpiDefs = useMemo(
    () => (snapshots.length > 0 ? computeKPIs(snapshots[0]) : []),
    [snapshots]
  );
  const chronological = useMemo(() => [...snapshots].reverse(), [snapshots]);

  const [exporting, setExporting] = useState(false);

  const escapeCSV = (val: string): string =>
    /[",\n\r]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;

  const handleExportCSV = () => {
    setExporting(true);
    const headers = ["Date", ...kpiDefs.map((k) => escapeCSV(k.label))];
    const rows = chronological.map((snap) => [
      snap._snapshot_date,
      ...kpiDefs.map((k) => String(getKPIValue(snap, k.kpiKey))),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "kpi-all-snapshots.csv";
    a.click();
    URL.revokeObjectURL(url);
    setExporting(false);
  };

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label="All KPIs daily snapshots" className="bg-slate-900 border border-slate-700 rounded-lg shadow-xl max-w-[95vw] w-full max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700">
          <h2 className="text-lg font-bold text-white">
            All KPIs — Daily Snapshots
          </h2>
          <div className="flex items-center gap-3">
            <button
              onClick={handleExportCSV}
              disabled={exporting}
              className="hidden sm:block px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-500 transition-colors disabled:opacity-50"
            >
              Export CSV
            </button>
            <button
              onClick={onClose}
              aria-label="Close report"
              className="text-slate-500 hover:text-slate-300 text-2xl leading-none"
            >
              &times;
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto px-6 py-4">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-700 text-sm">
              <thead className="bg-slate-800 sticky top-0">
                <tr>
                  <th className="px-3 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap">
                    Date
                  </th>
                  {kpiDefs.map((k) => (
                    <th
                      key={k.kpiKey}
                      className="px-3 py-2 text-right font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap"
                    >
                      {k.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700">
                {chronological.map((snap) => (
                  <tr
                    key={snap._snapshot_date}
                    className={
                      snap._snapshot_date === selectedDate
                        ? "bg-slate-800"
                        : "hover:bg-slate-800"
                    }
                  >
                    <td className="px-3 py-2 text-slate-100 whitespace-nowrap">
                      {formatDisplayDate(snap._snapshot_date)}
                    </td>
                    {kpiDefs.map((k) => (
                      <td
                        key={k.kpiKey}
                        className="px-3 py-2 text-right font-medium text-slate-100 whitespace-nowrap"
                      >
                        {formatCurrency(getKPIValue(snap, k.kpiKey))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
