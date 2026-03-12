"use client";

import Link from "next/link";
import { CovenantRow } from "@/types";
import { formatPercent, formatHeadroom, formatCurrencyCompact } from "@/lib/formatters";
import StatusBadge from "./StatusBadge";
import SparkLine from "./SparkLine";

interface CovenantTableProps {
  rows: CovenantRow[];
  onRowClick: (code: string) => void;
}

export default function CovenantTable({ rows, onRowClick }: CovenantTableProps) {
  return (
    <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 bg-slate-800 border-b border-slate-700">
        <h3 className="text-sm font-medium text-slate-300">Covenants</h3>
        <Link
          href="/trends"
          className="px-3 py-1 text-xs font-medium text-slate-300 bg-slate-700 rounded hover:bg-slate-600 hover:text-white transition-colors"
        >
          Trends
        </Link>
      </div>
      <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-700">
        <thead className="bg-slate-800">
          <tr>
            <th className="px-4 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
              Code
            </th>
            <th className="px-4 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
              Covenant
            </th>
            <th className="px-4 py-3 text-right text-xs font-medium text-slate-400 uppercase tracking-wider">
              Actual
            </th>
            <th className="px-4 py-3 text-right text-xs font-medium text-slate-400 uppercase tracking-wider">
              Threshold
            </th>
            <th className="px-4 py-3 text-right text-xs font-medium text-slate-400 uppercase tracking-wider">
              Headroom
            </th>
            <th className="px-4 py-3 text-center text-xs font-medium text-slate-400 uppercase tracking-wider">
              Trend (20d)
            </th>
            <th className="px-4 py-3 text-center text-xs font-medium text-slate-400 uppercase tracking-wider">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-700">
          {rows.map((row) => {
            const borderClass =
              row.status === "BREACH"
                ? "border-l-4 border-l-red-500"
                : row.status === "TIGHT"
                ? "border-l-4 border-l-amber-500"
                : "border-l-4 border-l-transparent";

            return (
              <tr
                key={row.code}
                onClick={() => onRowClick(row.code)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onRowClick(row.code); } }}
                tabIndex={0}
                role="button"
                aria-label={`View drilldown for covenant ${row.code}`}
                className={`cursor-pointer hover:bg-slate-800 transition-colors ${borderClass}`}
              >
                <td className="px-4 py-3 text-sm font-mono font-bold text-slate-100">
                  {row.code}
                </td>
                <td className="px-4 py-3 text-sm text-slate-100">
                  {row.name}
                </td>
                <td className="px-4 py-3 text-sm text-right font-medium text-slate-100">
                  {formatPercent(row.actual)}
                </td>
                <td className="px-4 py-3 text-sm text-right font-medium text-slate-100">
                  {formatPercent(row.threshold)}
                </td>
                <td
                  className={`px-4 py-3 text-sm text-right font-medium ${
                    row.headroom < 0
                      ? "text-red-400"
                      : row.headroom < 3
                      ? "text-amber-400"
                      : "text-green-400"
                  }`}
                >
                  {formatHeadroom(row.headroom)}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-center">
                    <SparkLine
                      data={row.sparklineData}
                      threshold={row.threshold}
                    />
                  </div>
                </td>
                <td className="px-4 py-3 text-center">
                  <div className="flex flex-col items-center gap-0.5">
                    <StatusBadge status={row.status} />
                    {row.status === "BREACH" && (
                      <span className="text-[10px] text-red-400 font-medium">
                        {row.excessGbp != null
                          ? `${formatCurrencyCompact(row.excessGbp)} excess`
                          : `+${formatPercent(Math.abs(row.actual - row.threshold))} excess`}
                      </span>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}
