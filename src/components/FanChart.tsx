"use client";

import React, { useState, useMemo, useCallback } from "react";
import {
  ComposedChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import type { ForecastPoint, ComponentForecast, ForecastAccuracyRow, DailyDriverPrediction, DailyDecompositionRow } from "@/types";
import { formatCurrencyAxis, formatCurrencyCompact, formatDisplayDate } from "@/lib/formatters";

/** Compact currency with 2dp: £83.12M / £226.45k */
function formatCompact2dp(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e6) return `£${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `£${(value / 1e3).toFixed(2)}k`;
  return `£${value.toFixed(2)}`;
}

interface FanChartProps {
  actual: { date: string; bbl: number }[];
  forecast: ForecastPoint[];
  previousForecast?: ForecastPoint[];
  threshold?: number | null;
  components?: ComponentForecast[];
  forecastAccuracy?: ForecastAccuracyRow[];
  dailyDriverPredictions?: DailyDriverPrediction[];
  trainingData?: DailyDecompositionRow[];
}

interface ChartRow {
  date: string;
  actual?: number;
  p50?: number;
  prevP50?: number;
  baseCase?: number;
}

interface BaseCaseAdjustments {
  originations: number;
  amortisation: number;
  cancellations: number;
  defaults: number;
}

/** Build a deterministic base-case BBL path using component means + user adjustments */
function buildBaseCase(
  forecast: ForecastPoint[],
  components: ComponentForecast[],
  startBBL: number,
  adj: BaseCaseAdjustments
): Map<string, number> {
  const map = new Map<string, number>();
  if (components.length === 0 || forecast.length === 0) return map;

  const compMap = new Map(components.map((c) => [c.driver, c]));
  let bbl = startBBL;

  for (const fc of forecast) {
    const d = new Date(fc.date + "T00:00:00");
    const dow = d.getDay();
    const isWeekend = dow === 0 || dow === 6;

    // Sum all origination sub-type components (rate → multiply by BBL)
    let origRate = 0;
    for (const [name, comp] of compMap) {
      if (name.startsWith("originations_")) {
        const raw = isWeekend ? comp.weekendMean : comp.weekdayMean;
        origRate += comp.modelType === "rate" ? raw * bbl : raw;
      }
    }
    const origVal = origRate * (1 + adj.originations / 100);

    // Sum amortisation sub-types
    let amortGbp = 0;
    for (const [name, comp] of compMap) {
      if (name.startsWith("amortisation_")) {
        const raw = isWeekend ? comp.weekendMean : comp.weekdayMean;
        amortGbp += comp.modelType === "rate" ? raw * bbl : raw;
      }
    }
    amortGbp *= (1 + adj.amortisation / 100);

    // Sum cancellation sub-types
    let cancGbp = 0;
    for (const [name, comp] of compMap) {
      if (name.startsWith("cancellations_")) {
        const raw = isWeekend ? comp.weekendMean : comp.weekdayMean;
        cancGbp += comp.modelType === "rate" ? raw * bbl : raw;
      }
    }
    cancGbp *= (1 + adj.cancellations / 100);

    // Sum default sub-types
    let defVal = 0;
    for (const [name, comp] of compMap) {
      if (name.startsWith("defaults_")) {
        const raw = isWeekend ? comp.weekendMean : comp.weekdayMean;
        defVal += comp.modelType === "level" ? raw : raw * bbl;
      }
    }
    defVal *= (1 + adj.defaults / 100);

    bbl = Math.max(0, bbl + origVal - amortGbp - cancGbp - defVal);
    map.set(fc.date, bbl);
  }

  return map;
}

/** Export forecast data as CSV */
function exportCSV(data: ChartRow[]) {
  const headers = ["Date", "Actual", "Forecast", "Previous Forecast", "Base Case"];
  const rows = data.map((r) => [
    r.date,
    r.actual?.toFixed(2) ?? "",
    r.p50?.toFixed(2) ?? "",
    r.prevP50?.toFixed(2) ?? "",
    r.baseCase?.toFixed(2) ?? "",
  ]);

  const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `bbl-forecast-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function FanChart({
  actual,
  forecast,
  previousForecast,
  threshold,
  components,
  forecastAccuracy,
  dailyDriverPredictions,
  trainingData,
}: FanChartProps) {
  const hasPrevious = previousForecast && previousForecast.length > 0;
  const lastActualDate =
    actual.length > 0 ? actual[actual.length - 1].date : null;
  const startBBL = actual.length > 0 ? actual[actual.length - 1].bbl : 0;

  // Base case adjustments (% change from model mean)
  const [showBaseCase, setShowBaseCase] = useState(false);
  const [showAccuracy, setShowAccuracy] = useState(false);
  const [showMonthlyForecast, setShowMonthlyForecast] = useState(false);
  const [adj, setAdj] = useState<BaseCaseAdjustments>({
    originations: 0,
    amortisation: 0,
    cancellations: 0,
    defaults: 0,
  });

  const baseCaseMap = useMemo(() => {
    if (!showBaseCase || !components || components.length === 0) return new Map<string, number>();
    return buildBaseCase(forecast, components, startBBL, adj);
  }, [showBaseCase, components, forecast, startBBL, adj]);

  // Monthly aggregation of component forecasts + actuals from training data
  interface MonthlyRow {
    month: string; // "YYYY-MM"
    label: string; // "Mar 2026"
    // Totals (actual + forecast combined for the month)
    origGbp: number;
    origCount: number;
    amortGbp: number;
    cancGbp: number;
    cancCount: number;
    defGbp: number;
    defCount: number;
    // Actuals portion (from training data)
    actualOrigGbp: number;
    actualOrigCount: number;
    actualAmortGbp: number;
    actualCancGbp: number;
    actualCancCount: number;
    actualDefGbp: number;
    actualDefCount: number;
    actualDays: number;
    // Forecast portion (from dailyDriverPredictions)
    fcastOrigGbp: number;
    fcastOrigCount: number;
    fcastAmortGbp: number;
    fcastCancGbp: number;
    fcastCancCount: number;
    fcastDefGbp: number;
    fcastDefCount: number;
    fcastDays: number;
    // Whether this is a partial month (has both actuals and forecast)
    isPartialMonth: boolean;
    // Month-end BBL (P50 from forecast at last day of month)
    bbl: number | null;
    // For partial months: actual BBL at end of actuals period
    actualBbl: number | null;
  }
  const monthlyForecast = useMemo<MonthlyRow[]>(() => {
    if (!dailyDriverPredictions || dailyDriverPredictions.length === 0) return [];
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    // Collect which months are in forecast
    const forecastMonths = new Set<string>();
    for (const d of dailyDriverPredictions) {
      forecastMonths.add(d.date.slice(0, 7));
    }

    // Build month-end P50 map from forecast points (last date per month)
    const monthEndP50 = new Map<string, number>();
    for (const fp of forecast) {
      const ym = fp.date.slice(0, 7);
      monthEndP50.set(ym, fp.p50); // last write wins → last date in month
    }

    // Build actual BBL map (last actual BBL per month from actual prop)
    const monthEndActualBbl = new Map<string, number>();
    for (const a of actual) {
      const ym = a.date.slice(0, 7);
      monthEndActualBbl.set(ym, a.bbl);
    }

    const buckets = new Map<string, MonthlyRow>();
    const makeRow = (ym: string): MonthlyRow => {
      const [y, m] = ym.split("-").map(Number);
      return {
        month: ym,
        label: `${monthNames[m - 1]} ${y}`,
        origGbp: 0, origCount: 0, amortGbp: 0,
        cancGbp: 0, cancCount: 0, defGbp: 0, defCount: 0,
        actualOrigGbp: 0, actualOrigCount: 0, actualAmortGbp: 0,
        actualCancGbp: 0, actualCancCount: 0, actualDefGbp: 0, actualDefCount: 0, actualDays: 0,
        fcastOrigGbp: 0, fcastOrigCount: 0, fcastAmortGbp: 0,
        fcastCancGbp: 0, fcastCancCount: 0, fcastDefGbp: 0, fcastDefCount: 0, fcastDays: 0,
        isPartialMonth: false,
        bbl: null,
        actualBbl: null,
      };
    };

    // 1. Aggregate training data actuals — only for months that have forecast data
    if (trainingData && trainingData.length > 0) {
      for (const td of trainingData) {
        const ym = td.snapshot_date.slice(0, 7);
        if (!forecastMonths.has(ym)) continue; // only include months that also have forecast
        if (!buckets.has(ym)) buckets.set(ym, makeRow(ym));
        const b = buckets.get(ym)!;
        b.actualOrigGbp += td.originations;
        b.actualOrigCount += td.origination_count;
        b.actualAmortGbp += td.amortisation;
        b.actualCancGbp += td.cancellations;
        b.actualCancCount += td.cancellation_count;
        b.actualDefGbp += td.defaults;
        b.actualDefCount += td.default_count;
        b.actualDays += 1;
      }
    }

    // 2. Aggregate forecast data
    for (const d of dailyDriverPredictions) {
      const ym = d.date.slice(0, 7);
      if (!buckets.has(ym)) buckets.set(ym, makeRow(ym));
      const b = buckets.get(ym)!;
      b.fcastOrigGbp += d.originations;
      b.fcastOrigCount += d.origination_count;
      b.fcastAmortGbp += d.amortisation;
      b.fcastCancGbp += d.cancellations;
      b.fcastCancCount += d.cancellation_count;
      b.fcastDefGbp += d.defaults;
      b.fcastDefCount += d.default_count;
      b.fcastDays += 1;
    }

    // 3. Compute totals, mark partial months, attach BBL
    for (const b of buckets.values()) {
      b.origGbp = b.actualOrigGbp + b.fcastOrigGbp;
      b.origCount = b.actualOrigCount + b.fcastOrigCount;
      b.amortGbp = b.actualAmortGbp + b.fcastAmortGbp;
      b.cancGbp = b.actualCancGbp + b.fcastCancGbp;
      b.cancCount = b.actualCancCount + b.fcastCancCount;
      b.defGbp = b.actualDefGbp + b.fcastDefGbp;
      b.defCount = b.actualDefCount + b.fcastDefCount;
      b.isPartialMonth = b.actualDays > 0 && b.fcastDays > 0;
      b.bbl = monthEndP50.get(b.month) ?? null;
      b.actualBbl = monthEndActualBbl.get(b.month) ?? null;
    }

    return Array.from(buckets.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [dailyDriverPredictions, trainingData, forecast, actual]);

  const { data, tickDates, yAxisMin } = useMemo(() => {
    const actualMap = new Map(actual.map((a) => [a.date, a.bbl]));
    const forecastMap = new Map(forecast.map((f) => [f.date, f]));
    const prevFcMap = new Map(
      (previousForecast ?? []).map((f) => [f.date, f])
    );

    // Collect all unique dates
    const allDates = new Set<string>();
    actual.forEach((a) => allDates.add(a.date));
    forecast.forEach((f) => allDates.add(f.date));
    if (previousForecast) {
      previousForecast.forEach((f) => allDates.add(f.date));
    }
    const sortedDates = [...allDates].sort();

    // Build unified data
    const rows: ChartRow[] = sortedDates.map((date) => {
      const row: ChartRow = { date };

      const actualVal = actualMap.get(date);
      if (actualVal != null) {
        row.actual = actualVal;
      }

      const fc = forecastMap.get(date);
      if (fc) {
        row.p50 = fc.p50;
      }

      const prev = prevFcMap.get(date);
      if (prev) {
        row.prevP50 = prev.p50;
      }

      const bc = baseCaseMap.get(date);
      if (bc != null) {
        row.baseCase = bc;
      }

      return row;
    });

    // Compute Y-axis min from data (with 5% padding below the lowest value)
    const allValues = rows.flatMap((r) => [r.actual, r.p50, r.prevP50, r.baseCase].filter((v): v is number => v != null));
    const forecastP10s = forecast.map((f) => f.p10);
    const minVal = Math.min(...allValues, ...forecastP10s);
    const yAxisMin = Math.floor(minVal * 0.95 / 1_000_000) * 1_000_000; // round down to nearest million

    return {
      data: rows,
      tickDates: sortedDates.filter((_, i) => i % 7 === 0),
      yAxisMin,
    };
  }, [actual, forecast, previousForecast, baseCaseMap]);

  const handleAdjChange = useCallback(
    (driver: keyof BaseCaseAdjustments, value: number) => {
      setAdj((prev) => ({ ...prev, [driver]: value }));
    },
    []
  );

  // Actuals vs Forecast comparison (always shown)
  const comparison = useMemo(() => {
    const forecastMap = new Map(forecast.map((f) => [f.date, f]));
    const prevFcMap = new Map((previousForecast ?? []).map((f) => [f.date, f]));

    return actual
      .filter((a) => forecastMap.has(a.date) || prevFcMap.has(a.date))
      .map((a) => {
        const fc = forecastMap.get(a.date);
        const prev = prevFcMap.get(a.date);
        const diffF1 = fc ? a.bbl - fc.p50 : null;
        const diffF1Pct = fc && fc.p50 !== 0 ? ((a.bbl - fc.p50) / Math.abs(fc.p50)) * 100 : null;
        const diffF1toF2 = fc && prev ? fc.p50 - prev.p50 : null;
        const diffF1toF2Pct = prev && prev.p50 !== 0 && fc ? ((fc.p50 - prev.p50) / Math.abs(prev.p50)) * 100 : null;
        return {
          date: a.date,
          actual: a.bbl,
          f1P50: fc?.p50 ?? null,
          prevP50: prev?.p50 ?? null,
          diffF1,
          diffF1Pct,
          diffF1toF2,
          diffF1toF2Pct,
        };
      });
  }, [actual, forecast, previousForecast]);

  return (
    <div className="space-y-4">
      {/* Controls row */}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={showBaseCase}
            onChange={(e) => setShowBaseCase(e.target.checked)}
            className="rounded border-slate-600 bg-slate-800 text-amber-500 focus:ring-amber-500/30"
          />
          Show Base Case
        </label>
        {forecastAccuracy && forecastAccuracy.length > 0 && (
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showAccuracy}
              onChange={(e) => setShowAccuracy(e.target.checked)}
              className="rounded border-slate-600 bg-slate-800 text-amber-500 focus:ring-amber-500/30"
            />
            Forecast Accuracy
          </label>
        )}
        {monthlyForecast.length > 0 && (
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showMonthlyForecast}
              onChange={(e) => setShowMonthlyForecast(e.target.checked)}
              className="rounded border-slate-600 bg-slate-800 text-amber-500 focus:ring-amber-500/30"
            />
            Monthly Forecast
          </label>
        )}
        <button
          onClick={() => exportCSV(data)}
          className="hidden sm:block ml-auto px-3 py-1.5 text-xs font-medium rounded-md bg-slate-800 border border-slate-600 text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
        >
          Export CSV
        </button>
      </div>

      {/* Base case adjustment sliders */}
      {showBaseCase && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-slate-800/50 border border-slate-700 rounded-lg p-3">
          {(["originations", "amortisation", "cancellations", "defaults"] as const).map((driver) => (
            <div key={driver}>
              <label className="block text-xs text-slate-400 mb-1 capitalize">{driver} adj.</label>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={5}
                  value={adj[driver]}
                  onChange={(e) => handleAdjChange(driver, Number(e.target.value))}
                  className="flex-1 h-1.5 accent-amber-500"
                />
                <span className="text-xs tabular-nums text-slate-200 w-10 text-right">
                  {adj[driver] >= 0 ? "+" : ""}{adj[driver]}%
                </span>
              </div>
            </div>
          ))}
          <div className="col-span-2 md:col-span-4 flex justify-end">
            <button
              onClick={() => setAdj({ originations: 0, amortisation: 0, cancellations: 0, defaults: 0 })}
              className="text-[10px] text-slate-500 hover:text-slate-300 transition-colors"
            >
              Reset to 0%
            </button>
          </div>
        </div>
      )}

      {/* Chart */}
      <ResponsiveContainer width="100%" height={350}>
        <ComposedChart
          data={data}
          margin={{ top: 10, right: 20, bottom: 40, left: 20 }}
        >
          <XAxis
            dataKey="date"
            ticks={tickDates}
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            angle={-45}
            textAnchor="end"
            tickLine={{ stroke: "#475569" }}
            axisLine={{ stroke: "#475569" }}
          />
          <YAxis
            tickFormatter={formatCurrencyAxis}
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            tickLine={{ stroke: "#475569" }}
            axisLine={{ stroke: "#475569" }}
            domain={[yAxisMin, "auto"]}
          />

          {/* Previous forecast (grey dashed, only shown after reforecast) */}
          {hasPrevious && (
            <Line
              dataKey="prevP50"
              name="Previous Forecast"
              stroke="#64748b"
              strokeWidth={1.5}
              strokeDasharray="4 4"
              dot={false}
              isAnimationActive={false}
              connectNulls={false}
            />
          )}

          {/* Base case (teal dashed, only when enabled) */}
          {showBaseCase && (
            <Line
              dataKey="baseCase"
              name="Base Case"
              stroke="#2dd4bf"
              strokeWidth={2}
              strokeDasharray="8 4"
              dot={false}
              isAnimationActive={false}
              connectNulls={false}
            />
          )}

          {/* Current forecast (amber dashed) */}
          <Line
            dataKey="p50"
            name="Forecast"
            stroke="#f59e0b"
            strokeWidth={2}
            strokeDasharray="6 3"
            dot={false}
            isAnimationActive={false}
            connectNulls={false}
          />

          {/* Actual line (solid white) */}
          <Line
            dataKey="actual"
            name="Actual"
            stroke="#ffffff"
            strokeWidth={2.5}
            dot={false}
            isAnimationActive={false}
            connectNulls={false}
          />

          {/* Vertical "today" reference line */}
          {lastActualDate && (
            <ReferenceLine
              x={lastActualDate}
              stroke="#94a3b8"
              strokeDasharray="4 4"
              strokeWidth={1}
            />
          )}

          {/* Optional threshold line */}
          {threshold != null && (
            <ReferenceLine
              y={threshold}
              stroke="#ef4444"
              strokeDasharray="6 3"
              strokeWidth={1.5}
              label={{
                value: `Threshold ${formatCurrencyCompact(threshold)}`,
                fill: "#ef4444",
                fontSize: 11,
                position: "right",
              }}
            />
          )}

          <Legend
            verticalAlign="top"
            height={30}
            iconType="line"
            wrapperStyle={{ fontSize: 12, color: "#94a3b8" }}
            formatter={(value: string) => (
              <span className="text-slate-300 text-xs">{value}</span>
            )}
          />

          <Tooltip
            content={({ active, payload, label }) => {
              if (!active || !payload || payload.length === 0) return null;
              const row = payload[0]?.payload as ChartRow | undefined;
              if (!row) return null;

              return (
                <div className="bg-slate-800 border border-slate-600 rounded-lg p-3 text-xs shadow-lg min-w-[200px]">
                  <p className="text-slate-200 font-semibold mb-1.5">{label}</p>

                  {row.actual != null && (
                    <p className="text-slate-300">
                      Actual:{" "}
                      <span className="text-white font-semibold">
                        {formatCompact2dp(row.actual)}
                      </span>
                    </p>
                  )}

                  {row.p50 != null && (
                    <p className="text-slate-300">
                      Forecast:{" "}
                      <span className="text-amber-400 font-medium">
                        {formatCompact2dp(row.p50)}
                      </span>
                    </p>
                  )}

                  {row.prevP50 != null && (
                    <p className="text-slate-300">
                      Prev Forecast:{" "}
                      <span className="text-slate-400 font-medium">
                        {formatCompact2dp(row.prevP50)}
                      </span>
                    </p>
                  )}

                  {row.baseCase != null && (
                    <p className="text-slate-300">
                      Base Case:{" "}
                      <span className="text-teal-400 font-medium">
                        {formatCompact2dp(row.baseCase)}
                      </span>
                    </p>
                  )}

                  {/* Actual vs forecast variance */}
                  {row.actual != null && row.p50 != null && (
                    <p className="text-slate-400 mt-1">
                      Actual vs Forecast:{" "}
                      <span
                        className={
                          row.actual >= row.p50
                            ? "text-green-400"
                            : "text-red-400"
                        }
                      >
                        {row.actual >= row.p50 ? "+" : ""}
                        {formatCompact2dp(row.actual - row.p50)}
                      </span>
                    </p>
                  )}

                  {/* New vs old forecast variance */}
                  {row.p50 != null && row.prevP50 != null && (
                    <p className="text-slate-400">
                      Reforecast Delta:{" "}
                      <span
                        className={
                          row.p50 >= row.prevP50
                            ? "text-green-400"
                            : "text-red-400"
                        }
                      >
                        {row.p50 >= row.prevP50 ? "+" : ""}
                        {formatCompact2dp(row.p50 - row.prevP50)}
                      </span>
                    </p>
                  )}

                </div>
              );
            }}
          />
        </ComposedChart>
      </ResponsiveContainer>

      {/* Actuals vs Forecast comparison — always shows */}
      {comparison.length > 0 && (
        <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-x-auto">
          <p className="text-xs text-slate-400 font-semibold uppercase px-4 pt-3 mb-2">
            Actuals vs. Forecast
          </p>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-700">
                <th className="text-xs text-slate-400 uppercase px-4 py-2 text-left font-semibold">Date</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-2 text-right font-semibold">Actual</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-2 text-right font-semibold">Forecast</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-2 text-right font-semibold">Actual vs F1</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-2 text-right font-semibold">Actual vs F1 %</th>
                {hasPrevious && (
                  <>
                    <th className="text-xs text-slate-400 uppercase px-4 py-2 text-right font-semibold">Prev Forecast</th>
                    <th className="text-xs text-slate-400 uppercase px-4 py-2 text-right font-semibold">F1 vs F2</th>
                    <th className="text-xs text-slate-400 uppercase px-4 py-2 text-right font-semibold">F1 vs F2 %</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {comparison.map((row) => (
                <tr key={row.date} className="border-b border-slate-800">
                  <td className="px-4 py-1.5 text-slate-300 tabular-nums text-xs">{row.date}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums text-slate-100 text-xs">{formatCompact2dp(row.actual)}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums text-amber-400 text-xs">{row.f1P50 != null ? formatCompact2dp(row.f1P50) : "—"}</td>
                  <td className={`px-4 py-1.5 text-right tabular-nums text-xs ${row.diffF1 != null && row.diffF1 >= 0 ? "text-green-400" : "text-red-400"}`}>
                    {row.diffF1 != null ? `${row.diffF1 >= 0 ? "+" : ""}${formatCompact2dp(row.diffF1)}` : "—"}
                  </td>
                  <td className={`px-4 py-1.5 text-right tabular-nums text-xs ${row.diffF1Pct != null && row.diffF1Pct >= 0 ? "text-green-400" : "text-red-400"}`}>
                    {row.diffF1Pct != null ? `${row.diffF1Pct >= 0 ? "+" : ""}${row.diffF1Pct.toFixed(2)}%` : "—"}
                  </td>
                  {hasPrevious && (
                    <>
                      <td className="px-4 py-1.5 text-right tabular-nums text-slate-500 text-xs">{row.prevP50 != null ? formatCompact2dp(row.prevP50) : "—"}</td>
                      <td className={`px-4 py-1.5 text-right tabular-nums text-xs ${row.diffF1toF2 != null && row.diffF1toF2 >= 0 ? "text-green-400" : "text-red-400"}`}>
                        {row.diffF1toF2 != null ? `${row.diffF1toF2 >= 0 ? "+" : ""}${formatCompact2dp(row.diffF1toF2)}` : "—"}
                      </td>
                      <td className={`px-4 py-1.5 text-right tabular-nums text-xs ${row.diffF1toF2Pct != null && row.diffF1toF2Pct >= 0 ? "text-green-400" : "text-red-400"}`}>
                        {row.diffF1toF2Pct != null ? `${row.diffF1toF2Pct >= 0 ? "+" : ""}${row.diffF1toF2Pct.toFixed(2)}%` : "—"}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Forecast Accuracy — component-level predicted vs actual */}
      {showAccuracy && forecastAccuracy && forecastAccuracy.length > 0 && (
        <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-x-auto">
          <p className="text-xs text-slate-400 font-semibold uppercase px-4 pt-3 mb-2">
            Forecast Accuracy — Predicted vs Actual (Components)
          </p>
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
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">BBL (F)</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">BBL (A)</th>
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-right font-semibold">&Delta;</th>
              </tr>
            </thead>
            <tbody>
              {forecastAccuracy.map((row) => {
                const origDelta = row.actual.originations - row.predicted.originations;
                const amortDelta = row.actual.amortisation - row.predicted.amortisation;
                const defDelta = row.actual.defaults - row.predicted.defaults;
                const cancDelta = row.actual.cancellations - row.predicted.cancellations;
                const bblDelta = row.actual.bbl - row.predicted.bbl;
                return (
                  <tr key={row.date} className="border-b border-slate-800">
                    <td className="px-4 py-2 text-slate-300 tabular-nums whitespace-nowrap">
                      {formatDisplayDate(row.date)}
                    </td>
                    <td className="px-4 py-2 text-slate-400 text-right tabular-nums">
                      {formatCurrencyCompact(row.predicted.originations)}
                    </td>
                    <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                      {formatCurrencyCompact(row.actual.originations)}
                    </td>
                    <td className={`px-4 py-2 text-right tabular-nums ${origDelta >= 0 ? "text-green-400" : "text-red-400"}`}>
                      {formatCurrencyCompact(origDelta)}
                    </td>
                    <td className="px-4 py-2 text-slate-400 text-right tabular-nums">
                      {formatCurrencyCompact(row.predicted.amortisation)}
                    </td>
                    <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                      {formatCurrencyCompact(row.actual.amortisation)}
                    </td>
                    <td className={`px-4 py-2 text-right tabular-nums ${amortDelta >= 0 ? "text-green-400" : "text-red-400"}`}>
                      {formatCurrencyCompact(amortDelta)}
                    </td>
                    <td className="px-4 py-2 text-slate-400 text-right tabular-nums">
                      {formatCurrencyCompact(row.predicted.defaults)}
                    </td>
                    <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                      {formatCurrencyCompact(row.actual.defaults)}
                    </td>
                    <td className={`px-4 py-2 text-right tabular-nums ${defDelta >= 0 ? "text-green-400" : "text-red-400"}`}>
                      {formatCurrencyCompact(defDelta)}
                    </td>
                    <td className="px-4 py-2 text-slate-400 text-right tabular-nums">
                      {formatCurrencyCompact(row.predicted.cancellations)}
                    </td>
                    <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                      {formatCurrencyCompact(row.actual.cancellations)}
                    </td>
                    <td className={`px-4 py-2 text-right tabular-nums ${cancDelta >= 0 ? "text-green-400" : "text-red-400"}`}>
                      {formatCurrencyCompact(cancDelta)}
                    </td>
                    <td className="px-4 py-2 text-slate-400 text-right tabular-nums">
                      {formatCurrencyCompact(row.predicted.bbl)}
                    </td>
                    <td className="px-4 py-2 text-slate-100 text-right tabular-nums">
                      {formatCurrencyCompact(row.actual.bbl)}
                    </td>
                    <td className={`px-4 py-2 text-right tabular-nums ${bblDelta >= 0 ? "text-green-400" : "text-red-400"}`}>
                      {formatCurrencyCompact(bblDelta)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Monthly Component Forecast */}
      {showMonthlyForecast && monthlyForecast.length > 0 && (
        <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-x-auto">
          <p className="text-xs text-slate-400 font-semibold uppercase px-4 pt-3 mb-2">
            Monthly Component Forecast
          </p>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-700">
                <th className="text-xs text-slate-400 uppercase px-4 py-3 text-left font-semibold">Month</th>
                <th className="text-xs text-green-400 uppercase px-4 py-3 text-right font-semibold">(+) Orig &pound;</th>
                <th className="text-xs text-green-400 uppercase px-4 py-3 text-right font-semibold">Orig #</th>
                <th className="text-xs text-red-400 uppercase px-4 py-3 text-right font-semibold">(-) Amort &pound;</th>
                <th className="text-xs text-orange-400 uppercase px-4 py-3 text-right font-semibold">(-) Canc &pound;</th>
                <th className="text-xs text-orange-400 uppercase px-4 py-3 text-right font-semibold">Canc #</th>
                <th className="text-xs text-purple-400 uppercase px-4 py-3 text-right font-semibold">(-) Def &pound;</th>
                <th className="text-xs text-purple-400 uppercase px-4 py-3 text-right font-semibold">Def #</th>
                <th className="text-xs text-amber-400 uppercase px-4 py-3 text-right font-semibold">BBL (P50)</th>
              </tr>
            </thead>
            <tbody>
              {monthlyForecast.map((row) => {
                // For partial months, render 3 sub-rows: Actual, Forecast, Total
                if (row.isPartialMonth) {
                  return (
                    <React.Fragment key={row.month}>
                      {/* Actual sub-row */}
                      <tr className="border-b border-slate-800/50">
                        <td className="px-4 py-1.5 text-slate-400 tabular-nums whitespace-nowrap text-xs pl-6">
                          {row.label}
                          <span className="ml-1 text-[10px] text-blue-400">Actual ({row.actualDays}d)</span>
                        </td>
                        <td className="px-4 py-1.5 text-green-300/70 text-right tabular-nums text-xs">
                          {formatCurrencyCompact(row.actualOrigGbp)}
                        </td>
                        <td className="px-4 py-1.5 text-green-300/70 text-right tabular-nums text-xs">
                          {Math.round(row.actualOrigCount).toLocaleString()}
                        </td>
                        <td className="px-4 py-1.5 text-red-300/70 text-right tabular-nums text-xs">
                          {formatCurrencyCompact(row.actualAmortGbp)}
                        </td>
                        <td className="px-4 py-1.5 text-orange-300/70 text-right tabular-nums text-xs">
                          {formatCurrencyCompact(row.actualCancGbp)}
                        </td>
                        <td className="px-4 py-1.5 text-orange-300/70 text-right tabular-nums text-xs">
                          {Math.round(row.actualCancCount).toLocaleString()}
                        </td>
                        <td className="px-4 py-1.5 text-purple-300/70 text-right tabular-nums text-xs">
                          {formatCurrencyCompact(row.actualDefGbp)}
                        </td>
                        <td className="px-4 py-1.5 text-purple-300/70 text-right tabular-nums text-xs">
                          {Math.round(row.actualDefCount).toLocaleString()}
                        </td>
                        <td className="px-4 py-1.5 text-slate-500 text-right tabular-nums text-xs">
                          {row.actualBbl != null ? formatCurrencyCompact(row.actualBbl) : "—"}
                        </td>
                      </tr>
                      {/* Forecast sub-row */}
                      <tr className="border-b border-slate-800/50">
                        <td className="px-4 py-1.5 text-slate-400 tabular-nums whitespace-nowrap text-xs pl-6">
                          <span className="ml-1 text-[10px] text-amber-400">Forecast ({row.fcastDays}d)</span>
                        </td>
                        <td className="px-4 py-1.5 text-green-300/70 text-right tabular-nums text-xs">
                          {formatCurrencyCompact(row.fcastOrigGbp)}
                        </td>
                        <td className="px-4 py-1.5 text-green-300/70 text-right tabular-nums text-xs">
                          {Math.round(row.fcastOrigCount).toLocaleString()}
                        </td>
                        <td className="px-4 py-1.5 text-red-300/70 text-right tabular-nums text-xs">
                          {formatCurrencyCompact(row.fcastAmortGbp)}
                        </td>
                        <td className="px-4 py-1.5 text-orange-300/70 text-right tabular-nums text-xs">
                          {formatCurrencyCompact(row.fcastCancGbp)}
                        </td>
                        <td className="px-4 py-1.5 text-orange-300/70 text-right tabular-nums text-xs">
                          {Math.round(row.fcastCancCount).toLocaleString()}
                        </td>
                        <td className="px-4 py-1.5 text-purple-300/70 text-right tabular-nums text-xs">
                          {formatCurrencyCompact(row.fcastDefGbp)}
                        </td>
                        <td className="px-4 py-1.5 text-purple-300/70 text-right tabular-nums text-xs">
                          {Math.round(row.fcastDefCount).toLocaleString()}
                        </td>
                        <td className="px-4 py-1.5 text-slate-500 text-right tabular-nums text-xs">
                          —
                        </td>
                      </tr>
                      {/* Total row (bold) */}
                      <tr className="border-b border-slate-700 bg-slate-800/30">
                        <td className="px-4 py-2 text-white tabular-nums whitespace-nowrap font-semibold">
                          {row.label}
                          <span className="ml-1 text-[10px] text-slate-400">Total ({row.actualDays + row.fcastDays}d)</span>
                        </td>
                        <td className="px-4 py-2 text-green-400 text-right tabular-nums font-semibold">
                          {formatCurrencyCompact(row.origGbp)}
                        </td>
                        <td className="px-4 py-2 text-green-300 text-right tabular-nums font-semibold">
                          {Math.round(row.origCount).toLocaleString()}
                        </td>
                        <td className="px-4 py-2 text-red-400 text-right tabular-nums font-semibold">
                          {formatCurrencyCompact(row.amortGbp)}
                        </td>
                        <td className="px-4 py-2 text-orange-400 text-right tabular-nums font-semibold">
                          {formatCurrencyCompact(row.cancGbp)}
                        </td>
                        <td className="px-4 py-2 text-orange-300 text-right tabular-nums font-semibold">
                          {Math.round(row.cancCount).toLocaleString()}
                        </td>
                        <td className="px-4 py-2 text-purple-400 text-right tabular-nums font-semibold">
                          {formatCurrencyCompact(row.defGbp)}
                        </td>
                        <td className="px-4 py-2 text-purple-300 text-right tabular-nums font-semibold">
                          {Math.round(row.defCount).toLocaleString()}
                        </td>
                        <td className="px-4 py-2 text-amber-400 text-right tabular-nums font-semibold">
                          {row.bbl != null ? formatCurrencyCompact(row.bbl) : "—"}
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                }
                // Full forecast month — single row
                return (
                  <tr key={row.month} className="border-b border-slate-800">
                    <td className="px-4 py-2 text-slate-300 tabular-nums whitespace-nowrap font-medium">
                      {row.label}
                    </td>
                    <td className="px-4 py-2 text-green-400 text-right tabular-nums">
                      {formatCurrencyCompact(row.origGbp)}
                    </td>
                    <td className="px-4 py-2 text-green-300 text-right tabular-nums">
                      {Math.round(row.origCount).toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-red-400 text-right tabular-nums">
                      {formatCurrencyCompact(row.amortGbp)}
                    </td>
                    <td className="px-4 py-2 text-orange-400 text-right tabular-nums">
                      {formatCurrencyCompact(row.cancGbp)}
                    </td>
                    <td className="px-4 py-2 text-orange-300 text-right tabular-nums">
                      {Math.round(row.cancCount).toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-purple-400 text-right tabular-nums">
                      {formatCurrencyCompact(row.defGbp)}
                    </td>
                    <td className="px-4 py-2 text-purple-300 text-right tabular-nums">
                      {Math.round(row.defCount).toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-amber-400 text-right tabular-nums">
                      {row.bbl != null ? formatCurrencyCompact(row.bbl) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
