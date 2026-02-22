"use client";

import { useState, useMemo, useCallback, Fragment } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from "recharts";
import type { ComponentForecast, DailyDecompositionRow, DailyDriverPrediction, ForecastPoint, ForecastAccuracyRow } from "@/types";
import { formatDisplayDate, formatCurrencyAxis, formatDriverLabel, formatCurrencyCompact } from "@/lib/formatters";

interface ComponentDecompositionProps {
  components: ComponentForecast[];
  actual: { date: string; bbl: number }[];
  trainingData?: DailyDecompositionRow[];
  forecast?: ForecastPoint[];
  /** Per-day deterministic driver predictions from the MC engine. */
  dailyDriverPredictions?: DailyDriverPrediction[];
  /** Previous forecast vs actuals comparison data */
  forecastAccuracy?: ForecastAccuracyRow[];
}

/** Compute activity date = snapshot_date − 1 day (T-1 convention). */
function activityDate(snapshotDate: string): string {
  const [y, m, d] = snapshotDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

interface DecompRow {
  key: string;
  /** Activity date (snapshot_date − 1): the day the movements actually occurred. */
  date: string;
  /** Original snapshot_date — needed for drilldown API calls. */
  snapshotDate: string;
  source: "actual" | "forecast";
  originations: number;
  amortisation: number;
  cancellations: number;
  defaults: number;
  /** Running BBL — from training data for actuals, from deterministic trajectory for forecasts */
  bbl: number | null;
  /** P50 from fan chart (MC median) — only for forecast rows, to show reconciliation */
  p50Bbl: number | null;
  /** Daily count of origination agreements */
  originationCount: number | null;
  /** Daily count of default agreements */
  defaultCount: number | null;
  /** Daily count of cancellation agreements */
  cancellationCount: number | null;
  /** Average order value for originations (£ per agreement) */
  originationAov: number | null;
}

interface DrilldownAgreement {
  agreement_number: string;
  driver: string;
  amount: number;
  outstanding_principal: number;
  principal_and_interest_due: number;
}

const DRIVER_COLORS: Record<string, string> = {
  originations: "#22c55e",   // green
  amortisation: "#ef4444",   // red
  cancellations: "#f97316",  // orange
  defaults: "#a855f7",       // purple
};

const DRIVER_TABS = ["originations", "amortisation", "cancellations", "defaults"] as const;

const TERM_LABELS = ["12m", "24m", "36m", "monthly_rolling", "monitor"] as const;

/** Export disaggregated model data as CSV for a date range */
function exportModelCSV(
  rows: DecompRow[],
  predMap: Map<string, DailyDriverPrediction> | null,
  trainingData?: DailyDecompositionRow[]
) {
  const trainMap = new Map(
    (trainingData ?? []).map((r) => [activityDate(r.snapshot_date), r])
  );
  const headers = [
    "Date", "Source",
    // Aggregate
    "Originations", "Amortisation", "Cancellations", "Defaults", "Net Change", "BBL",
    // Per-term originations
    ...TERM_LABELS.map((t) => `Orig_${t}`),
    // Per-term amortisation
    ...TERM_LABELS.map((t) => `Amort_${t}`),
    // Per-term cancellations
    ...TERM_LABELS.map((t) => `Canc_${t}`),
    // Per-term defaults
    ...TERM_LABELS.map((t) => `Def_${t}`),
    // Per-term counts
    ...TERM_LABELS.map((t) => `Orig_Count_${t}`),
    ...TERM_LABELS.map((t) => `Canc_Count_${t}`),
    ...TERM_LABELS.map((t) => `Def_Count_${t}`),
    // Aggregate counts & AOV
    "Orig_Count", "Canc_Count", "Def_Count", "AOV",
    // Per-term metrics
    ...TERM_LABELS.map((t) => `AOV_${t}`),
    ...TERM_LABELS.map((t) => `Monthly_Payment_${t}`),
    ...TERM_LABELS.map((t) => `Device_RV_${t}`),
    ...TERM_LABELS.map((t) => `Yield_${t}`),
  ];

  const esc = (s: string) => s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  const n = (v: number | null | undefined) => v != null ? v.toFixed(2) : "";

  const csvRows = rows.map((r) => {
    const net = r.originations + r.amortisation + r.cancellations + r.defaults;
    const bblVal = r.source === "forecast" && r.p50Bbl != null ? r.p50Bbl : r.bbl;
    const pred = predMap?.get(r.snapshotDate);
    const train = trainMap.get(r.date);

    // Use forecast predictions or training data for per-term breakdowns
    const src = pred ?? train;

    const perTermOrig = TERM_LABELS.map((t) =>
      n(src ? (src as unknown as Record<string, number>)[`originations_${t}`] : null));
    const perTermAmort = TERM_LABELS.map((t) =>
      n(src ? (src as unknown as Record<string, number>)[`amortisation_${t}`] : null));
    const perTermCanc = TERM_LABELS.map((t) =>
      n(src ? (src as unknown as Record<string, number>)[`cancellations_${t}`] : null));
    const perTermDef = TERM_LABELS.map((t) =>
      n(src ? (src as unknown as Record<string, number>)[`defaults_${t}`] : null));
    const perTermOrigCnt = TERM_LABELS.map((t) =>
      n(src ? (src as unknown as Record<string, number>)[`origination_count_${t}`] : null));
    const perTermCancCnt = TERM_LABELS.map((t) =>
      n(src ? (src as unknown as Record<string, number>)[`cancellation_count_${t}`] : null));
    const perTermDefCnt = TERM_LABELS.map((t) =>
      n(src ? (src as unknown as Record<string, number>)[`default_count_${t}`] : null));

    // Term metrics (from predictions)
    const perTermAov = TERM_LABELS.map((t) => {
      if (pred) {
        const tm = (pred as unknown as Record<string, { aov: number }>)[`term_metrics_${t}`];
        return tm ? n(tm.aov) : "";
      }
      if (train) {
        const tm = (train as unknown as Record<string, { aov: number }>)[`term_metrics_${t}`];
        return tm ? n(tm.aov) : "";
      }
      return "";
    });
    const perTermMP = TERM_LABELS.map((t) => {
      const tm = src ? (src as unknown as Record<string, { monthly_payment: number }>)[`term_metrics_${t}`] : null;
      return tm ? n(tm.monthly_payment) : "";
    });
    const perTermRV = TERM_LABELS.map((t) => {
      const tm = src ? (src as unknown as Record<string, { device_rv: number }>)[`term_metrics_${t}`] : null;
      return tm ? n(tm.device_rv) : "";
    });
    const perTermYld = TERM_LABELS.map((t) => {
      const tm = src ? (src as unknown as Record<string, { yield_pct: number }>)[`term_metrics_${t}`] : null;
      return tm ? n(tm.yield_pct) : "";
    });

    return [
      esc(r.date), esc(r.source),
      n(r.originations), n(Math.abs(r.amortisation)), n(Math.abs(r.cancellations)), n(Math.abs(r.defaults)),
      n(net), n(bblVal),
      ...perTermOrig, ...perTermAmort, ...perTermCanc, ...perTermDef,
      ...perTermOrigCnt, ...perTermCancCnt, ...perTermDefCnt,
      n(r.originationCount), n(r.cancellationCount), n(r.defaultCount),
      n(r.originationAov),
      ...perTermAov, ...perTermMP, ...perTermRV, ...perTermYld,
    ].join(",");
  });
  const csv = [headers.join(","), ...csvRows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `bbl-model-disaggregated-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Format value to max 2dp — compact for large numbers */
function formatAmount(value: number): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1e6) return `\u00A3${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `\u00A3${(value / 1e3).toFixed(2)}k`;
  return `\u00A3${value.toFixed(2)}`;
}

/** Format table cell values — max 2dp */
function formatCell(value: number): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1e6) return `\u00A3${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `\u00A3${Math.round(value / 1e3)}k`;
  return `\u00A3${value.toFixed(2)}`;
}

function formatRate(v: number): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(2)}%`;
}

function formatLevel(v: number): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs >= 1e3) return `\u00A3${(v / 1e3).toFixed(2)}k`;
  return `\u00A3${v.toFixed(2)}`;
}

export default function ComponentDecomposition({
  components,
  actual,
  trainingData,
  forecast,
  dailyDriverPredictions,
  forecastAccuracy,
}: ComponentDecompositionProps) {
  // Build all available rows: actual decomposition from training data + forecasted values
  const allRows = useMemo(() => {
    const rows: DecompRow[] = [];
    const seenDates = new Set<string>();

    // Build a lookup from Quilam actuals so we can show the correct BBL
    // (training data bbl_total is Honeybear's book balance, not Quilam's)
    const actualBblMap = new Map(actual.map((a) => [a.date, a.bbl]));

    // Actual decomposition from training data (skip first day which has zero movement)
    if (trainingData && trainingData.length > 1) {
      for (let i = 1; i < trainingData.length; i++) {
        const r = trainingData[i];

        // Use Quilam BBL if available for this date; otherwise hide it
        const quilamBbl = actualBblMap.get(r.snapshot_date);

        const aDate = activityDate(r.snapshot_date);
        rows.push({
          key: `actual-${aDate}`,
          date: aDate,
          snapshotDate: r.snapshot_date,
          source: "actual",
          originations: r.originations,
          amortisation: -r.amortisation,
          cancellations: -r.cancellations,
          defaults: -r.defaults,
          bbl: quilamBbl ?? null,
          p50Bbl: null,
          originationCount: r.origination_count ?? null,
          defaultCount: r.default_count ?? null,
          cancellationCount: r.cancellation_count ?? null,
          originationAov: r.origination_count > 0 ? Math.round(r.originations / r.origination_count) : null,
        });
        seenDates.add(aDate);
      }
    }

    // Forecasted decomposition: use per-day MC predictions when available,
    // otherwise fall back to static weekday/weekend means
    if (forecast && forecast.length > 0) {
      const predMap = dailyDriverPredictions
        ? new Map(dailyDriverPredictions.map((p) => [p.date, p]))
        : null;

      if (predMap) {
        // Use dynamic per-day predictions from the Monte Carlo engine
        for (const fc of forecast) {
          const aDate = activityDate(fc.date);
          if (seenDates.has(aDate)) continue;
          seenDates.add(aDate);
          const pred = predMap.get(fc.date);
          if (!pred) continue;

          rows.push({
            key: `forecast-${aDate}`,
            date: aDate,
            snapshotDate: fc.date,
            source: "forecast",
            originations: pred.originations,
            amortisation: -pred.amortisation,
            cancellations: -pred.cancellations,
            defaults: -pred.defaults,
            bbl: pred.bbl,
            p50Bbl: fc.p50,
            originationCount: pred.origination_count ?? null,
            defaultCount: pred.default_count ?? null,
            cancellationCount: pred.cancellation_count ?? null,
            originationAov: pred.origination_aov ?? null,
          });
        }
      } else if (components.length > 0) {
        // Fallback: static weekday/weekend means
        const lastBBL = actual.length > 0 ? actual[actual.length - 1].bbl : 0;
        const compMap = new Map(components.map((c) => [c.driver, c]));
        let runningBBL = lastBBL;

        for (const fc of forecast) {
          const aDate = activityDate(fc.date);
          if (seenDates.has(aDate)) continue;
          seenDates.add(aDate);

          const d = new Date(aDate + "T00:00:00");
          const dow = d.getDay();
          const isWeekend = dow === 0 || dow === 6;

          // Sum origination sub-types (rate drivers → multiply by BBL)
          let origVal = 0;
          for (const [name, comp] of compMap) {
            if (name.startsWith("originations_")) {
              const raw = isWeekend ? comp.weekendMean : comp.weekdayMean;
              origVal += comp.modelType === "rate" ? raw * runningBBL : raw;
            }
          }
          // Sum amortisation sub-types
          let amortGbp = 0;
          for (const [name, comp] of compMap) {
            if (name.startsWith("amortisation_")) {
              const raw = isWeekend ? comp.weekendMean : comp.weekdayMean;
              amortGbp += comp.modelType === "rate" ? raw * runningBBL : raw;
            }
          }
          // Sum cancellation sub-types
          let cancGbp = 0;
          for (const [name, comp] of compMap) {
            if (name.startsWith("cancellations_")) {
              const raw = isWeekend ? comp.weekendMean : comp.weekdayMean;
              cancGbp += comp.modelType === "rate" ? raw * runningBBL : raw;
            }
          }
          // Sum default sub-types
          let defVal = 0;
          for (const [name, comp] of compMap) {
            if (name.startsWith("defaults_")) {
              const raw = isWeekend ? comp.weekendMean : comp.weekdayMean;
              defVal += comp.modelType === "level" ? raw : raw * runningBBL;
            }
          }

          runningBBL = runningBBL + origVal - amortGbp - cancGbp - defVal;

          rows.push({
            key: `forecast-${aDate}`,
            date: aDate,
            snapshotDate: fc.date,
            source: "forecast",
            originations: origVal,
            amortisation: -amortGbp,
            cancellations: -cancGbp,
            defaults: -defVal,
            bbl: runningBBL,
            p50Bbl: fc.p50,
            originationCount: null,
            defaultCount: null,
            cancellationCount: null,
            originationAov: null,
          });
        }
      }
    }

    return rows;
  }, [trainingData, forecast, components, actual, dailyDriverPredictions]);

  // Unique dates for dropdown selects (chronological for filtering, reversed for dropdowns)
  const availableDates = useMemo(() => {
    const dates: string[] = [];
    const seen = new Set<string>();
    for (const r of allRows) {
      if (!seen.has(r.date)) {
        dates.push(r.date);
        seen.add(r.date);
      }
    }
    return dates;
  }, [allRows]);

  // Reversed for dropdown display (latest first)
  const dropdownDates = useMemo(() => [...availableDates].reverse(), [availableDates]);

  // Default date range: "from" = 1 month before "to"; "to" = last actual + 7 days of forecast
  const defaultRange = useMemo(() => {
    if (availableDates.length === 0) return { start: "", end: "" };

    // Find last actual date
    const lastActual = allRows.filter((r) => r.source === "actual");
    const lastActualDate = lastActual.length > 0 ? lastActual[lastActual.length - 1].date : availableDates[0];

    // "To" = ~7 days after last actual (or end of available data)
    const toTarget = new Date(lastActualDate + "T00:00:00");
    toTarget.setDate(toTarget.getDate() + 7);
    const toStr = toTarget.toISOString().slice(0, 10);
    // Clamp to available range
    const endDate = availableDates.filter((d) => d <= toStr).pop()
      ?? availableDates[availableDates.length - 1];

    // "From" = 1 month before "to"
    const fromTarget = new Date(endDate + "T00:00:00");
    fromTarget.setMonth(fromTarget.getMonth() - 1);
    const fromStr = fromTarget.toISOString().slice(0, 10);
    const startDate = availableDates.find((d) => d >= fromStr) ?? availableDates[0];

    return { start: startDate, end: endDate };
  }, [availableDates, allRows]);

  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");

  const effectiveStart = startDate || defaultRange.start;
  const effectiveEnd = endDate || defaultRange.end;

  const filteredRows = useMemo(() => {
    return allRows.filter((r) => r.date >= effectiveStart && r.date <= effectiveEnd);
  }, [allRows, effectiveStart, effectiveEnd]);

  const lastActualDate = useMemo(() => {
    const actuals = filteredRows.filter((r) => r.source === "actual");
    return actuals.length > 0 ? actuals[actuals.length - 1].date : null;
  }, [filteredRows]);

  const tickDates = filteredRows
    .map((d) => d.date)
    .filter((_, i) => i % 7 === 0);

  // ── Drill-down state ──
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [activeDriverTab, setActiveDriverTab] = useState<string>("originations");
  const [drilldownData, setDrilldownData] = useState<DrilldownAgreement[]>([]);
  const [drilldownLoading, setDrilldownLoading] = useState(false);
  const [drilldownError, setDrilldownError] = useState<string | null>(null);

  // Track per-date agreement counts (populated when drilldown is fetched)
  const [dateCounts, setDateCounts] = useState<Record<string, { originations: number; defaults: number }>>({});
  const [showAssumptions, setShowAssumptions] = useState(false);
  const [showAccuracy, setShowAccuracy] = useState(true);

  const handleRowClick = useCallback(async (row: DecompRow) => {
    // Only allow drill-down on actual rows (we have BQ data for those)
    if (row.source !== "actual") return;

    if (expandedDate === row.date) {
      setExpandedDate(null);
      return;
    }

    setExpandedDate(row.date);
    setActiveDriverTab("originations");
    setDrilldownLoading(true);
    setDrilldownError(null);

    try {
      const res = await fetch(`/api/forecast/drilldown?date=${row.snapshotDate}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: DrilldownAgreement[] = await res.json();
      setDrilldownData(data);

      // Count originations and defaults for the row
      const origCount = data.filter((a) => a.driver === "originations").length;
      const defCount = data.filter((a) => a.driver === "defaults").length;
      setDateCounts((prev) => ({
        ...prev,
        [row.date]: { originations: origCount, defaults: defCount },
      }));
    } catch (err) {
      setDrilldownError(err instanceof Error ? err.message : "Failed to load");
      setDrilldownData([]);
    } finally {
      setDrilldownLoading(false);
    }
  }, [expandedDate]);

  const filteredDrilldown = useMemo(() => {
    return drilldownData.filter((a) => a.driver === activeDriverTab);
  }, [drilldownData, activeDriverTab]);

  const driverCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const a of drilldownData) {
      counts[a.driver] = (counts[a.driver] ?? 0) + 1;
    }
    return counts;
  }, [drilldownData]);

  return (
    <div className="space-y-4">
      {/* Date range selects */}
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-sm font-medium text-slate-300 mb-1">From Date</label>
          <select
            value={effectiveStart}
            onChange={(e) => setStartDate(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
          >
            {dropdownDates.map((d) => (
              <option key={d} value={d}>{formatDisplayDate(d)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-300 mb-1">To Date</label>
          <select
            value={effectiveEnd}
            onChange={(e) => setEndDate(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
          >
            {dropdownDates.map((d) => (
              <option key={d} value={d}>{formatDisplayDate(d)}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400 pb-1">
          <span className="flex items-center gap-1">
            <span className="inline-block w-4 h-0.5 bg-slate-400" /> Actual
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block w-4 h-0.5 bg-slate-400 border-b border-dashed border-slate-400" /> Forecast
          </span>
        </div>
        <button
          onClick={() => {
            const predMap = dailyDriverPredictions
              ? new Map(dailyDriverPredictions.map((p) => [p.date, p]))
              : null;
            exportModelCSV(filteredRows, predMap, trainingData);
          }}
          className="ml-auto px-3 py-1.5 text-xs font-medium rounded-md bg-slate-800 border border-slate-600 text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
        >
          Export Model CSV
        </button>
      </div>

      {/* Line chart */}
      {filteredRows.length > 0 ? (
        <ResponsiveContainer width="100%" height={350}>
          <LineChart data={filteredRows} margin={{ top: 10, right: 20, bottom: 40, left: 20 }}>
            <XAxis dataKey="date" ticks={tickDates} tick={{ fill: "#94a3b8", fontSize: 11 }} angle={-45} textAnchor="end" tickLine={{ stroke: "#475569" }} axisLine={{ stroke: "#475569" }} />
            <YAxis tickFormatter={formatCurrencyAxis} tick={{ fill: "#94a3b8", fontSize: 11 }} tickLine={{ stroke: "#475569" }} axisLine={{ stroke: "#475569" }} />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload || payload.length === 0) return null;
                const row = payload[0]?.payload as DecompRow | undefined;
                if (!row) return null;
                const net = row.originations + row.amortisation + row.cancellations + row.defaults;
                return (
                  <div className="bg-slate-800 border border-slate-600 rounded-lg p-3 text-xs shadow-lg min-w-[220px]">
                    <p className="text-slate-200 font-semibold mb-1.5">
                      {label}
                      <span className={`ml-2 text-[10px] px-1.5 py-0.5 rounded ${row.source === "actual" ? "bg-blue-900/50 text-blue-300" : "bg-amber-900/50 text-amber-300"}`}>
                        {row.source === "actual" ? "Actual" : "Forecast"}
                      </span>
                    </p>
                    <div className="space-y-0.5">
                      <p style={{ color: DRIVER_COLORS.originations }}>
                        Originations: {formatCurrencyAxis(row.originations)}
                        {row.originationCount != null && <span className="text-slate-400 ml-1">({row.originationCount} @ {row.originationAov != null ? formatCell(row.originationAov) : "—"})</span>}
                      </p>
                      <p style={{ color: DRIVER_COLORS.amortisation }}>Amortisation: {formatCurrencyAxis(row.amortisation)}</p>
                      <p style={{ color: DRIVER_COLORS.cancellations }}>
                        Cancellations: {formatCurrencyAxis(row.cancellations)}
                        {row.cancellationCount != null && <span className="text-slate-400 ml-1">({row.cancellationCount})</span>}
                      </p>
                      <p style={{ color: DRIVER_COLORS.defaults }}>
                        Defaults: {formatCurrencyAxis(row.defaults)}
                        {row.defaultCount != null && <span className="text-slate-400 ml-1">({row.defaultCount})</span>}
                      </p>
                      <p className="text-slate-300 mt-1 pt-1 border-t border-slate-700 font-semibold">Net: {formatCurrencyAxis(net)}</p>
                      {row.bbl != null && (
                        <p className="text-slate-400 text-[10px]">BBL: {formatAmount(row.bbl)}</p>
                      )}
                    </div>
                  </div>
                );
              }}
            />
            <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} formatter={formatDriverLabel} />
            {lastActualDate && (
              <ReferenceLine x={lastActualDate} stroke="#475569" strokeDasharray="4 4" label={{ value: "Today", fill: "#94a3b8", fontSize: 10, position: "top" }} />
            )}
            <ReferenceLine y={0} stroke="#334155" strokeWidth={1} />
            <Line dataKey="originations" stroke={DRIVER_COLORS.originations} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="amortisation" stroke={DRIVER_COLORS.amortisation} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="cancellations" stroke={DRIVER_COLORS.cancellations} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="defaults" stroke={DRIVER_COLORS.defaults} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <p className="text-sm text-slate-400">No decomposition data available for the selected date range.</p>
      )}

      {/* Detailed table with drill-down */}
      {filteredRows.length > 0 && (
        <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-700">
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-left font-semibold">Date</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-center font-semibold">Type</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Originations</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-center font-semibold">Orig #</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">AOV</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Amortisation</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Cancellations</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-center font-semibold">Canc #</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Defaults</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-center font-semibold">Def #</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Net Change</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">BBL</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row) => {
                const net = row.originations + row.amortisation + row.cancellations + row.defaults;
                const isExpanded = expandedDate === row.date;
                const isActual = row.source === "actual";
                const counts = dateCounts[row.date];
                return (
                  <Fragment key={row.key}>
                    <tr
                      onClick={() => handleRowClick(row)}
                      className={`border-b border-slate-800 ${row.source === "forecast" ? "bg-amber-900/5" : ""} ${isActual ? "cursor-pointer hover:bg-slate-800/60" : ""} ${isExpanded ? "bg-slate-800/40" : ""}`}
                    >
                      <td className="px-4 py-2 text-slate-300 tabular-nums">
                        {isActual && (
                          <span className="inline-block w-4 text-slate-500 mr-1">
                            {isExpanded ? "\u25BC" : "\u25B6"}
                          </span>
                        )}
                        {row.date}
                      </td>
                      <td className="px-4 py-2 text-center">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded ${row.source === "actual" ? "bg-blue-900/40 text-blue-300" : "bg-amber-900/40 text-amber-300"}`}>
                          {row.source === "actual" ? "Actual" : "Fcst"}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums" style={{ color: DRIVER_COLORS.originations }}>{formatCell(row.originations)}</td>
                      <td className="px-4 py-2 text-center tabular-nums text-slate-400 text-xs">
                        {row.originationCount != null ? row.originationCount : (counts ? counts.originations : "—")}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-slate-400 text-xs">
                        {row.originationAov != null ? formatCell(row.originationAov) : "—"}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums" style={{ color: DRIVER_COLORS.amortisation }}>{formatCell(row.amortisation)}</td>
                      <td className="px-4 py-2 text-right tabular-nums" style={{ color: DRIVER_COLORS.cancellations }}>{formatCell(row.cancellations)}</td>
                      <td className="px-4 py-2 text-center tabular-nums text-slate-400 text-xs">
                        {row.cancellationCount != null ? row.cancellationCount : "—"}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums" style={{ color: DRIVER_COLORS.defaults }}>{formatCell(row.defaults)}</td>
                      <td className="px-4 py-2 text-center tabular-nums text-slate-400 text-xs">
                        {row.defaultCount != null ? row.defaultCount : (counts ? counts.defaults : "—")}
                      </td>
                      <td className={`px-4 py-2 text-right tabular-nums font-semibold ${net >= 0 ? "text-green-400" : "text-red-400"}`}>{formatCell(net)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-slate-200 font-medium">
                        {row.source === "forecast" && row.p50Bbl != null
                          ? formatAmount(row.p50Bbl)
                          : row.bbl != null ? formatAmount(row.bbl) : "—"}
                      </td>
                    </tr>

                    {/* Drill-down panel */}
                    {isExpanded && isActual && (
                      <tr key={`drill-${row.date}`}>
                        <td colSpan={12} className="p-0">
                          <div className="bg-slate-800/30 border-t border-slate-700 px-4 py-3">
                            {/* Driver tabs */}
                            <div className="flex gap-1 mb-3">
                              {DRIVER_TABS.map((driver) => (
                                <button
                                  key={driver}
                                  onClick={(e) => { e.stopPropagation(); setActiveDriverTab(driver); }}
                                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                                    activeDriverTab === driver
                                      ? "text-white"
                                      : "bg-slate-800 text-slate-400 hover:text-slate-200"
                                  }`}
                                  style={activeDriverTab === driver ? { backgroundColor: DRIVER_COLORS[driver] + "33", color: DRIVER_COLORS[driver] } : undefined}
                                >
                                  {formatDriverLabel(driver)}
                                  {driverCounts[driver] != null && (
                                    <span className="ml-1.5 text-[10px] opacity-70">({driverCounts[driver]})</span>
                                  )}
                                </button>
                              ))}
                            </div>

                            {/* Loading / Error / Data */}
                            {drilldownLoading ? (
                              <div className="flex items-center gap-2 py-4 text-sm text-slate-400">
                                <div className="animate-spin h-4 w-4 border-2 border-slate-600 border-t-blue-400 rounded-full" />
                                Loading agreements...
                              </div>
                            ) : drilldownError ? (
                              <p className="text-sm text-red-400 py-2">Error: {drilldownError}</p>
                            ) : filteredDrilldown.length === 0 ? (
                              <p className="text-sm text-slate-500 py-2">No {formatDriverLabel(activeDriverTab).toLowerCase()} agreements for this date.</p>
                            ) : (
                              <div className="max-h-64 overflow-y-auto">
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="border-b border-slate-700">
                                      <th className="text-slate-400 uppercase px-3 py-2 text-left font-semibold">Agreement</th>
                                      <th className="text-slate-400 uppercase px-3 py-2 text-right font-semibold">Amount</th>
                                      <th className="text-slate-400 uppercase px-3 py-2 text-right font-semibold">Outstanding Principal</th>
                                      <th className="text-slate-400 uppercase px-3 py-2 text-right font-semibold">P&I Due</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {filteredDrilldown.map((a) => (
                                      <tr key={a.agreement_number} className="border-b border-slate-800/50">
                                        <td className="px-3 py-1.5 text-slate-300 font-mono">{a.agreement_number}</td>
                                        <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: DRIVER_COLORS[activeDriverTab] }}>{formatAmount(a.amount)}</td>
                                        <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">{formatAmount(a.outstanding_principal)}</td>
                                        <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">{formatAmount(a.principal_and_interest_due)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                  <tfoot>
                                    <tr className="border-t border-slate-700">
                                      <td className="px-3 py-2 text-slate-300 font-semibold">Total ({filteredDrilldown.length})</td>
                                      <td className="px-3 py-2 text-right tabular-nums font-semibold" style={{ color: DRIVER_COLORS[activeDriverTab] }}>
                                        {formatAmount(filteredDrilldown.reduce((s, a) => s + a.amount, 0))}
                                      </td>
                                      <td className="px-3 py-2 text-right tabular-nums text-slate-400 font-semibold">
                                        {formatAmount(filteredDrilldown.reduce((s, a) => s + a.outstanding_principal, 0))}
                                      </td>
                                      <td className="px-3 py-2 text-right tabular-nums text-slate-400 font-semibold">
                                        {formatAmount(filteredDrilldown.reduce((s, a) => s + a.principal_and_interest_due, 0))}
                                      </td>
                                    </tr>
                                  </tfoot>
                                </table>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Forecast Accuracy — predicted vs actual for overlapping dates */}
      {forecastAccuracy && forecastAccuracy.length > 0 && (
        <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-x-auto">
          <button
            onClick={() => setShowAccuracy((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-slate-800/40 transition-colors"
          >
            <span className="text-xs text-slate-400 font-semibold uppercase">
              Forecast Accuracy — Predicted vs Actual
            </span>
            <span className="text-slate-500 text-xs">{showAccuracy ? "\u25B2" : "\u25BC"}</span>
          </button>
          {showAccuracy && (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-700">
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-left font-semibold">Date</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Orig (F)</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Orig (A)</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">&Delta;</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Amort (F)</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Amort (A)</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">&Delta;</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Def (F)</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Def (A)</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">&Delta;</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Canc (F)</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Canc (A)</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">&Delta;</th>
                </tr>
              </thead>
              <tbody>
                {forecastAccuracy.map((row) => {
                  const origDelta = row.actual.originations - row.predicted.originations;
                  const amortDelta = row.actual.amortisation - row.predicted.amortisation;
                  const defDelta = row.actual.defaults - row.predicted.defaults;
                  const cancDelta = row.actual.cancellations - row.predicted.cancellations;
                  return (
                    <tr key={row.date} className="border-b border-slate-800">
                      <td className="px-4 py-2 text-slate-300 tabular-nums whitespace-nowrap">
                        {formatDisplayDate(row.date)}
                      </td>
                      {/* Originations */}
                      <td className="px-4 py-2 text-slate-400 text-right tabular-nums">
                        {formatCurrencyCompact(row.predicted.originations)}
                      </td>
                      <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                        {formatCurrencyCompact(row.actual.originations)}
                      </td>
                      <td className={`px-4 py-2 text-right tabular-nums ${origDelta >= 0 ? "text-green-400" : "text-red-400"}`}>
                        {formatCurrencyCompact(origDelta)}
                      </td>
                      {/* Amortisation */}
                      <td className="px-4 py-2 text-slate-400 text-right tabular-nums">
                        {formatCurrencyCompact(row.predicted.amortisation)}
                      </td>
                      <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                        {formatCurrencyCompact(row.actual.amortisation)}
                      </td>
                      <td className={`px-4 py-2 text-right tabular-nums ${amortDelta >= 0 ? "text-green-400" : "text-red-400"}`}>
                        {formatCurrencyCompact(amortDelta)}
                      </td>
                      {/* Defaults */}
                      <td className="px-4 py-2 text-slate-400 text-right tabular-nums">
                        {formatCurrencyCompact(row.predicted.defaults)}
                      </td>
                      <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                        {formatCurrencyCompact(row.actual.defaults)}
                      </td>
                      <td className={`px-4 py-2 text-right tabular-nums ${defDelta >= 0 ? "text-green-400" : "text-red-400"}`}>
                        {formatCurrencyCompact(defDelta)}
                      </td>
                      {/* Cancellations */}
                      <td className="px-4 py-2 text-slate-400 text-right tabular-nums">
                        {formatCurrencyCompact(row.predicted.cancellations)}
                      </td>
                      <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                        {formatCurrencyCompact(row.actual.cancellations)}
                      </td>
                      <td className={`px-4 py-2 text-right tabular-nums ${cancDelta >= 0 ? "text-green-400" : "text-red-400"}`}>
                        {formatCurrencyCompact(cancDelta)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Assumptions table — collapsible */}
      {components.length > 0 && (
        <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-x-auto">
          <button
            onClick={() => setShowAssumptions((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-slate-800/40 transition-colors"
          >
            <span className="text-xs text-slate-400 font-semibold uppercase">Model Assumptions</span>
            <span className="text-slate-500 text-xs">{showAssumptions ? "\u25B2" : "\u25BC"}</span>
          </button>
          {showAssumptions && (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-700">
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-left font-semibold">Driver</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-left font-semibold">Model Type</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Weekday Mean</th>
                  <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">Weekend Mean</th>
                </tr>
              </thead>
              <tbody>
                {components.map((c) => {
                  const isRate = c.modelType === "rate";
                  const fmt = isRate ? formatRate : formatLevel;
                  return (
                    <tr key={c.driver} className="border-b border-slate-800">
                      <td className="px-4 py-2 text-slate-200">{formatDriverLabel(c.driver)}</td>
                      <td className="px-4 py-2 text-slate-400 capitalize">{c.modelType}</td>
                      <td className="px-4 py-2 text-slate-100 text-right tabular-nums">{fmt(c.weekdayMean)}</td>
                      <td className="px-4 py-2 text-slate-100 text-right tabular-nums">{fmt(c.weekendMean)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
