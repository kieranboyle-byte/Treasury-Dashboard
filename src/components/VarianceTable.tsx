"use client";

import type { VarianceRow, ReforecastVarianceRow } from "@/types";
import { formatCurrency } from "@/lib/formatters";

interface VarianceTableProps {
  variance: VarianceRow[];
  reforecastVariance?: ReforecastVarianceRow[];
}

function rowColorClass(row: VarianceRow): string {
  if (row.withinP25P75) return "bg-green-900/20";
  if (row.withinP10P90) return "bg-amber-900/20";
  return "bg-red-900/20";
}

export default function VarianceTable({ variance, reforecastVariance }: VarianceTableProps) {
  const hasReforecast = reforecastVariance && reforecastVariance.length > 0;

  // If we have reforecast variance, show that as the primary table
  if (hasReforecast) {
    return (
      <div className="space-y-4">
        {/* Reforecast comparison table */}
        <div>
          <p className="text-xs text-slate-400 font-semibold uppercase mb-2">
            Reforecast Comparison — Old vs New Forecast
          </p>
          <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-700">
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-left font-semibold">
                    Date
                  </th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">
                    Actual (&pound;)
                  </th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">
                    Old Forecast
                  </th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">
                    New Forecast
                  </th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">
                    Delta (&pound;)
                  </th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">
                    Delta (%)
                  </th>
                </tr>
              </thead>
              <tbody>
                {reforecastVariance.map((row) => (
                  <tr
                    key={row.date}
                    className="border-b border-slate-800"
                  >
                    <td className="px-4 py-2 text-slate-300 tabular-nums">
                      {row.date}
                    </td>
                    <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                      {row.actual != null ? formatCurrency(row.actual) : (
                        <span className="text-slate-600">&mdash;</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-slate-400 text-right tabular-nums">
                      {formatCurrency(row.oldForecastP50)}
                    </td>
                    <td className="px-4 py-2 text-amber-400 text-right tabular-nums">
                      {formatCurrency(row.newForecastP50)}
                    </td>
                    <td
                      className={`px-4 py-2 text-right tabular-nums ${
                        row.deltaGbp >= 0 ? "text-green-400" : "text-red-400"
                      }`}
                    >
                      {row.deltaGbp >= 0 ? "+" : ""}{formatCurrency(row.deltaGbp)}
                    </td>
                    <td
                      className={`px-4 py-2 text-right tabular-nums ${
                        row.deltaPct >= 0 ? "text-green-400" : "text-red-400"
                      }`}
                    >
                      {row.deltaPct >= 0 ? "+" : ""}{row.deltaPct.toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Also show the standard backtest variance if available */}
        {variance.length > 0 && (
          <div>
            <p className="text-xs text-slate-400 font-semibold uppercase mb-2">
              Backtest — Actual vs Forecast
            </p>
            <StandardVarianceTable variance={variance} />
          </div>
        )}
      </div>
    );
  }

  // No reforecast — just show backtest variance
  if (variance.length === 0) {
    return (
      <p className="text-sm text-slate-400">
        No variance data available yet. Click &ldquo;Reforecast&rdquo; to generate a comparison.
      </p>
    );
  }

  return <StandardVarianceTable variance={variance} />;
}

function StandardVarianceTable({ variance }: { variance: VarianceRow[] }) {
  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-700">
            <th className="text-xs text-slate-400 uppercase px-4 py-3 text-left font-semibold">
              Date
            </th>
            <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">
              Actual (&pound;)
            </th>
            <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">
              Forecast (&pound;)
            </th>
            <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">
              Variance (&pound;)
            </th>
            <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">
              Variance (%)
            </th>
            <th className="text-xs text-slate-400 uppercase px-4 py-3 text-center font-semibold">
              Within P10-P90?
            </th>
            <th className="text-xs text-slate-400 uppercase px-4 py-3 text-center font-semibold">
              Within P25-P75?
            </th>
          </tr>
        </thead>
        <tbody>
          {variance.map((row) => (
            <tr
              key={row.date}
              className={`border-b border-slate-800 ${rowColorClass(row)}`}
            >
              <td className="px-4 py-2 text-slate-300 tabular-nums">
                {row.date}
              </td>
              <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                {formatCurrency(row.actual)}
              </td>
              <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                {formatCurrency(row.p50)}
              </td>
              <td
                className={`px-4 py-2 text-right tabular-nums ${
                  row.varianceGbp >= 0 ? "text-green-400" : "text-red-400"
                }`}
              >
                {formatCurrency(row.varianceGbp)}
              </td>
              <td
                className={`px-4 py-2 text-right tabular-nums ${
                  row.variancePct >= 0 ? "text-green-400" : "text-red-400"
                }`}
              >
                {row.variancePct.toFixed(2)}%
              </td>
              <td className="px-4 py-2 text-center">
                {row.withinP10P90 ? (
                  <span className="text-green-400 font-bold">&#10003;</span>
                ) : (
                  <span className="text-red-400 font-bold">&#10007;</span>
                )}
              </td>
              <td className="px-4 py-2 text-center">
                {row.withinP25P75 ? (
                  <span className="text-green-400 font-bold">&#10003;</span>
                ) : (
                  <span className="text-red-400 font-bold">&#10007;</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
