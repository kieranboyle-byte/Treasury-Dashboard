"use client";

import { BridgeRow } from "@/types";
import { formatCurrencyDecimal, formatCount } from "@/lib/formatters";

interface BridgeTableProps {
  waterfallRows: BridgeRow[];
  countsRows: BridgeRow[];
  averagesRows: BridgeRow[];
  onBucketClick?: (sort: number, bucketName: string) => void;
}

const DRILLABLE_SORTS = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);

function formatBBL(value: number | null): string {
  if (value === null || value === undefined) return "—";
  if (value < 0) {
    return `(${formatCurrencyDecimal(Math.abs(value))})`;
  }
  return formatCurrencyDecimal(value);
}

function isSubItem(row: BridgeRow): boolean {
  return row.line.startsWith("    ");
}

function isTotal(row: BridgeRow): boolean {
  return row.sort === 1 || row.sort === 15;
}

export default function BridgeTable({
  waterfallRows,
  countsRows,
  averagesRows,
  onBucketClick,
}: BridgeTableProps) {
  return (
    <div className="space-y-8">
      {/* Waterfall Table */}
      <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-700 text-sm">
          <thead className="bg-slate-800">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-slate-400 uppercase tracking-wider">
                Line
              </th>
              <th className="px-4 py-3 text-right font-medium text-slate-400 uppercase tracking-wider">
                Retained BBL
              </th>
              <th className="px-4 py-3 text-right font-medium text-slate-400 uppercase tracking-wider">
                AssetCo BBL
              </th>
              <th className="px-4 py-3 text-right font-medium text-slate-400 uppercase tracking-wider">
                Total BBL
              </th>
              <th className="px-4 py-3 text-right font-medium text-slate-400 uppercase tracking-wider">
                Count
              </th>
              <th className="px-4 py-3 text-right font-medium text-slate-400 uppercase tracking-wider">
                Avg BBL
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700">
            {waterfallRows.map((row) => {
              const total = isTotal(row);
              const sub = isSubItem(row);
              const negative =
                row.total_bbl !== null && row.total_bbl < 0;
              const drillable = DRILLABLE_SORTS.has(row.sort) && onBucketClick;

              return (
                <tr
                  key={row.sort}
                  className={`${total ? "bg-slate-800/50 font-bold" : ""} ${drillable ? "cursor-pointer hover:bg-slate-800" : ""}`}
                  onClick={drillable ? () => onBucketClick(row.sort, row.line.trim()) : undefined}
                  onKeyDown={drillable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onBucketClick!(row.sort, row.line.trim()); } } : undefined}
                  tabIndex={drillable ? 0 : undefined}
                  role={drillable ? "button" : undefined}
                  aria-label={drillable ? `View drilldown for ${row.line.trim()}` : undefined}
                >
                  <td
                    className={`px-4 py-2 ${
                      sub
                        ? "pl-10 text-slate-300 text-xs"
                        : total
                        ? "font-bold text-white"
                        : "text-slate-100"
                    }`}
                  >
                    {row.line.trim()}
                    {drillable && (
                      <span className="ml-2 text-slate-500 text-xs">&rsaquo;</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-right font-medium text-slate-100">
                    {row.retained_bbl !== null
                      ? formatBBL(row.retained_bbl)
                      : "—"}
                  </td>
                  <td className="px-4 py-2 text-right font-medium text-slate-100">
                    {row.assetco_bbl !== null
                      ? formatBBL(row.assetco_bbl)
                      : "—"}
                  </td>
                  <td
                    className={`px-4 py-2 text-right font-medium ${
                      negative ? "text-red-400" : "text-slate-100"
                    }`}
                  >
                    {row.total_bbl !== null ? formatBBL(row.total_bbl) : "—"}
                  </td>
                  <td className="px-4 py-2 text-right text-slate-100">
                    {row.cnt !== null ? formatCount(row.cnt) : "—"}
                  </td>
                  <td className="px-4 py-2 text-right text-slate-100">
                    {row.avg_bbl !== null
                      ? formatCurrencyDecimal(row.avg_bbl)
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      {/* Counts Section */}
      <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-800 border-b border-slate-700">
          <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
            Counts
          </h3>
        </div>
        <table className="min-w-full divide-y divide-slate-700 text-sm">
          <tbody className="divide-y divide-slate-700">
            {countsRows.map((row) => (
              <tr key={row.sort}>
                <td className="px-4 py-2 text-slate-100">{row.line}</td>
                <td className="px-4 py-2 text-right font-medium text-slate-100">
                  {row.cnt !== null ? formatCount(row.cnt) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Averages Section */}
      <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-800 border-b border-slate-700">
          <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
            Averages
          </h3>
        </div>
        <table className="min-w-full divide-y divide-slate-700 text-sm">
          <tbody className="divide-y divide-slate-700">
            {averagesRows.map((row) => (
              <tr key={row.sort}>
                <td className="px-4 py-2 text-slate-100">{row.line}</td>
                <td className="px-4 py-2 text-right font-medium text-slate-100">
                  {row.total_bbl !== null
                    ? row.line.includes("%")
                      ? `${row.total_bbl}%`
                      : formatCurrencyDecimal(row.total_bbl)
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
