"use client";

import { useState, useMemo } from "react";
import { CovenantSnapshot, KPICardData } from "@/types";
import { getKPIValue } from "@/lib/compute";
import { formatCurrency, formatDisplayDate } from "@/lib/formatters";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { ModalPortal } from "./ModalPortal";

interface KPIDrilldownModalProps {
  kpiCard: KPICardData;
  snapshots: CovenantSnapshot[];
  selectedDate: string;
  onClose: () => void;
}

export default function KPIDrilldownModal({
  kpiCard,
  snapshots,
  selectedDate,
  onClose,
}: KPIDrilldownModalProps) {
  const [exportDate, setExportDate] = useState(selectedDate);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  useEscapeKey(onClose);

  const history = useMemo(() => {
    const chrono = [...snapshots].reverse();
    return chrono.map((snap) => ({
      date: snap._snapshot_date,
      value: getKPIValue(snap, kpiCard.kpiKey),
    }));
  }, [snapshots, kpiCard.kpiKey]);

  const handleExportCSV = () => {
    const params = new URLSearchParams({ kpi: kpiCard.kpiKey, date: exportDate, format: "csv" });
    window.location.href = `/api/kpi-listing?${params.toString()}`;
  };

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label={`KPI drilldown: ${kpiCard.label}`} className="bg-slate-900 border border-slate-700 rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700">
          <h2 className="text-lg font-bold text-white">{kpiCard.label}</h2>
          <button
            onClick={onClose}
            aria-label="Close drilldown"
            className="text-slate-500 hover:text-slate-300 text-2xl leading-none"
          >
            &times;
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto px-6 py-4 space-y-6">
          {/* Daily History Table */}
          <div>
            <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-3">
              Daily History
            </h3>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-700 text-sm">
                <thead className="bg-slate-800">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium text-slate-400 uppercase tracking-wider">
                      Date
                    </th>
                    <th className="px-4 py-2 text-right font-medium text-slate-400 uppercase tracking-wider">
                      Value
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700">
                  {history.map((row) => (
                    <tr
                      key={row.date}
                      className={
                        row.date === selectedDate
                          ? "bg-slate-800"
                          : "hover:bg-slate-800"
                      }
                    >
                      <td className="px-4 py-2 text-slate-100">
                        {formatDisplayDate(row.date)}
                      </td>
                      <td className="px-4 py-2 text-right font-medium text-slate-100">
                        {formatCurrency(row.value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Export Section */}
          <div className="border-t border-slate-700 pt-4">
            <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-3">
              Export Agreement Listing
            </h3>
            <div className="flex items-center gap-4">
              <select
                value={exportDate}
                onChange={(e) => setExportDate(e.target.value)}
                className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-1.5 text-sm"
              >
                {snapshots.map((d) => (
                  <option key={d._snapshot_date} value={d._snapshot_date}>
                    {formatDisplayDate(d._snapshot_date)}
                  </option>
                ))}
              </select>
              <button
                onClick={handleExportCSV}
                className="hidden sm:block px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-500 transition-colors"
              >
                Export CSV
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Downloads all agreements contributing to this KPI total for the
              selected date.
            </p>
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
