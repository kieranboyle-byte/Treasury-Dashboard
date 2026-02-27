"use client";

import { useState, useEffect, useMemo } from "react";
import { MonthlyBridgeResponse, MonthlyBridgeTotals } from "@/types";
import { formatCurrencyDecimal, formatDisplayDate } from "@/lib/formatters";
import { Spinner } from "@/components/Spinner";
import ErrorBanner from "@/components/ErrorBanner";
import BridgeDrilldownModal from "@/components/BridgeDrilldownModal";

// ── Bridge category ordering & display names ───────────────────────────────────

interface CategoryDef {
  category: string;
  label: string;
  sort: number;
  isNegative?: boolean; // hint only; actual sign comes from data
}

const CATEGORY_DEFS: CategoryDef[] = [
  { category: "Origination - Eligible",                          label: "Origination – Eligible",       sort: 1  },
  { category: "Ineligible Origination - SME",                   label: "Inelig. Orig – SME",            sort: 2  },
  { category: "Ineligible Origination - Non-SME Mandatory Enrolment", label: "Inelig. Orig – NEE",      sort: 3  },
  { category: "Ineligible Origination - Other",                  label: "Inelig. Orig – Other",         sort: 4  },
  { category: "Cooling-off Cancellation",                        label: "Cooling-off Cancellation",     sort: 5  },
  { category: "Newly Eligible",                                  label: "Newly Eligible",               sort: 6  },
  { category: "Newly Eligible - Ineligible",                     label: "Newly Eligible – Inelig.",     sort: 7  },
  { category: "Other Cancellation",                              label: "Other Cancellation",           sort: 8  },
  { category: "Cure - Settled Date Removal",                     label: "Cure – Settled Date Removal",  sort: 9  },
  { category: "Cure",                                            label: "Cure",                         sort: 10 },
  { category: "Increase in Ineligibles",                         label: "Increase in Ineligibles",      sort: 11 },
  { category: "Amortisation Backbook",                           label: "Amortisation Backbook",        sort: 12 },
  { category: "Amortisation Month N",                            label: "Amortisation Month N",         sort: 13 },
];

const CATEGORY_SORT: Record<string, number> = Object.fromEntries(
  CATEGORY_DEFS.map((d) => [d.category, d.sort])
);

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmtMonth(monthKey: string): string {
  // "2025-03" → "Mar 25"
  const [year, month] = monthKey.split("-");
  const d = new Date(Number(year), Number(month) - 1, 1);
  return d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
}

function fmtBBL(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `£${(value / 1_000_000).toFixed(1)}m`;
  if (abs >= 1_000) return `£${(value / 1_000).toFixed(0)}k`;
  return formatCurrencyDecimal(value);
}

// ── Types ──────────────────────────────────────────────────────────────────────

interface DrilldownState {
  sort: number;
  bucketName: string;
  date1: string;
  date2: string;
}

interface MonthlyBridgeTableProps {
  availableDates: string[];
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function MonthlyBridgeTable({ availableDates }: MonthlyBridgeTableProps) {
  // Date range — default: oldest → newest (all available months)
  const [date1, setDate1] = useState(() =>
    availableDates.length > 0 ? availableDates[availableDates.length - 1] : ""
  );
  const [date2, setDate2] = useState(() =>
    availableDates.length > 0 ? availableDates[0] : ""
  );

  const [hasRun, setHasRun] = useState(false);
  const [data, setData] = useState<MonthlyBridgeResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownState | null>(null);

  // Sync defaults when availableDates loads
  useEffect(() => {
    if (availableDates.length > 0 && !date1 && !date2) {
      setDate1(availableDates[availableDates.length - 1]);
      setDate2(availableDates[0]);
    }
  }, [availableDates, date1, date2]);

  const handleRun = () => {
    if (!date1 || !date2) return;
    setIsLoading(true);
    setFetchError(null);
    setHasRun(true);
    fetch("/api/monthly-bridge")
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d: MonthlyBridgeResponse) => { setData(d); setIsLoading(false); })
      .catch((err) => { setFetchError(err.message || "Failed to load"); setIsLoading(false); });
  };

  // ── Derived data ─────────────────────────────────────────────────────────────

  // Filter totals to the selected date range
  const filteredTotals = useMemo(() => {
    if (!data) return [];
    return data.totals.filter(
      (t) => t.snap_date >= date1 && t.snap_date <= date2
    );
  }, [data, date1, date2]);

  const months = useMemo(
    () => filteredTotals.map((t) => t.month_key),
    [filteredTotals]
  );

  // For each category, build a map of month_key → cell data
  const byCategoryMonth = useMemo(() => {
    const map = new Map<string, Map<string, { bbl_change: number; agreement_count: number }>>();
    for (const row of data?.rows ?? []) {
      if (!months.includes(row.month_key)) continue;
      if (!map.has(row.bridge_category)) map.set(row.bridge_category, new Map());
      map.get(row.bridge_category)!.set(row.month_key, {
        bbl_change: row.bbl_change,
        agreement_count: row.agreement_count,
      });
    }
    return map;
  }, [data, months]);

  // Only show categories that have at least one non-zero cell in the filtered range
  const activeCategories = useMemo(
    () =>
      CATEGORY_DEFS.filter((def) => {
        const cells = byCategoryMonth.get(def.category);
        if (!cells) return false;
        return [...cells.values()].some((c) => c.bbl_change !== 0);
      }),
    [byCategoryMonth]
  );

  const totalsMap = useMemo(() => {
    const map = new Map<string, MonthlyBridgeTotals>();
    for (const t of filteredTotals) map.set(t.month_key, t);
    return map;
  }, [filteredTotals]);

  // ── Cell click → open drilldown ───────────────────────────────────────────────

  const openDrilldown = (category: string, monthKey: string) => {
    const sort = CATEGORY_SORT[category];
    if (!sort) return;
    const totals = totalsMap.get(monthKey);
    if (!totals) return;
    setDrilldown({
      sort,
      bucketName: category,
      date1: totals.prev_snap_date,
      date2: totals.snap_date,
    });
  };

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      {/* ── Date range controls ── */}
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="monthly-from-date" className="block text-sm font-medium text-slate-300 mb-1">
            From Date
          </label>
          <select
            id="monthly-from-date"
            value={date1}
            onChange={(e) => setDate1(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
            disabled={availableDates.length === 0}
          >
            {availableDates.map((d) => (
              <option key={d} value={d}>
                {formatDisplayDate(d)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="monthly-to-date" className="block text-sm font-medium text-slate-300 mb-1">
            To Date
          </label>
          <select
            id="monthly-to-date"
            value={date2}
            onChange={(e) => setDate2(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
            disabled={availableDates.length === 0}
          >
            {availableDates.map((d) => (
              <option key={d} value={d}>
                {formatDisplayDate(d)}
              </option>
            ))}
          </select>
        </div>
        <button
          onClick={handleRun}
          disabled={isLoading || !date1 || !date2}
          className="px-6 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {isLoading ? "Loading..." : "Run Monthly Bridge"}
        </button>
      </div>

      {/* ── Error ── */}
      {fetchError && (
        <ErrorBanner message={`Monthly bridge failed: ${fetchError}`} onRetry={handleRun} />
      )}

      {/* ── Loading ── */}
      {isLoading && (
        <div className="flex items-center justify-center py-24">
          <Spinner />
          <span className="ml-3 text-slate-400 text-sm">Loading monthly bridge…</span>
        </div>
      )}

      {/* ── Prompt before first run ── */}
      {!hasRun && !isLoading && (
        <p className="text-center py-10 text-slate-500 text-sm">
          Select a date range and click <span className="text-slate-300 font-medium">Run Monthly Bridge</span> to view month-by-month BBL movements.
        </p>
      )}

      {/* ── No data after run ── */}
      {hasRun && !isLoading && !fetchError && data && months.length === 0 && (
        <p className="text-center py-10 text-slate-500 text-sm">No monthly data in the selected range.</p>
      )}

      {/* ── Table ── */}
      {hasRun && !isLoading && !fetchError && months.length > 0 && (
        <div className="overflow-x-auto">
          <p className="text-xs text-slate-500 mb-3">
            Each column is a calendar month. Values show net BBL movement attributed to each bridge category.
            Click any cell to drill into the underlying agreements.
            Opening BBL for each month equals Closing BBL of the prior month.
          </p>

          <table className="min-w-full text-xs border-separate border-spacing-0">
            {/* ── Header ── */}
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-slate-900 px-3 py-2 text-left font-medium text-slate-400 uppercase tracking-wider whitespace-nowrap border-b border-slate-700 min-w-[220px]">
                  Movement Category
                </th>
                {months.map((mk) => (
                  <th key={mk} className="px-3 py-2 text-right font-medium text-slate-300 uppercase tracking-wider whitespace-nowrap border-b border-slate-700 min-w-[90px]">
                    {fmtMonth(mk)}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-800">
              {/* ── Opening BBL ── */}
              <tr className="bg-slate-800/60">
                <td className="sticky left-0 z-10 bg-slate-800/60 px-3 py-2.5 font-bold text-slate-200 whitespace-nowrap border-r border-slate-700">
                  Opening BBL
                </td>
                {months.map((mk) => {
                  const t = totalsMap.get(mk);
                  return (
                    <td key={mk} className="px-3 py-2.5 text-right font-bold text-slate-200 tabular-nums whitespace-nowrap">
                      {t ? fmtBBL(t.opening_bbl) : "—"}
                    </td>
                  );
                })}
              </tr>

              {/* ── Divider ── */}
              <tr>
                <td colSpan={months.length + 1} className="bg-slate-700 h-px p-0" />
              </tr>

              {/* ── Movement category rows ── */}
              {activeCategories.map((def) => (
                <tr key={def.category} className="hover:bg-slate-800/40 transition-colors">
                  <td className="sticky left-0 z-10 bg-slate-900 hover:bg-slate-800/40 px-3 py-2 text-slate-300 whitespace-nowrap border-r border-slate-700">
                    {def.label}
                  </td>
                  {months.map((mk) => {
                    const cell = byCategoryMonth.get(def.category)?.get(mk);
                    const val = cell?.bbl_change ?? 0;
                    const count = cell?.agreement_count ?? 0;
                    const isPos = val > 0;
                    const isNeg = val < 0;
                    const colorClass = isPos
                      ? "text-green-400"
                      : isNeg
                      ? "text-red-400"
                      : "text-slate-600";

                    return (
                      <td key={mk} className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {cell ? (
                          <button
                            onClick={() => openDrilldown(def.category, mk)}
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-slate-700 transition-colors ${colorClass} font-medium`}
                            title={`${def.label} | ${fmtMonth(mk)} | ${count.toLocaleString()} agreements`}
                          >
                            {val > 0 ? "+" : ""}{fmtBBL(val)}
                            <span className="text-slate-500 text-[9px]">↗</span>
                          </button>
                        ) : (
                          <span className="text-slate-700">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}

              {/* ── Divider ── */}
              <tr>
                <td colSpan={months.length + 1} className="bg-slate-700 h-px p-0" />
              </tr>

              {/* ── Closing BBL ── */}
              <tr className="bg-slate-800/60">
                <td className="sticky left-0 z-10 bg-slate-800/60 px-3 py-2.5 font-bold text-slate-200 whitespace-nowrap border-r border-slate-700">
                  Closing BBL
                </td>
                {months.map((mk) => {
                  const t = totalsMap.get(mk);
                  return (
                    <td key={mk} className="px-3 py-2.5 text-right font-bold text-slate-200 tabular-nums whitespace-nowrap">
                      {t ? fmtBBL(t.closing_bbl) : "—"}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* ── Drilldown modal ── */}
      {drilldown && (
        <BridgeDrilldownModal
          sort={drilldown.sort}
          bucketName={drilldown.bucketName}
          date1={drilldown.date1}
          date2={drilldown.date2}
          onClose={() => setDrilldown(null)}
        />
      )}
    </div>
  );
}
