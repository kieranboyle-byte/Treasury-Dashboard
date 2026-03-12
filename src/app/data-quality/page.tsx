"use client";

import { useState, useMemo, useEffect } from "react";
import { DataQualityRow, OriginationsDrilldownRow } from "@/types";
import {
  DASHBOARD_COLUMNS,
  getCategoryForColumn,
  computeDQKPIs,
  formatColumnName,
  getBadgeSeverity,
  BADGE_STYLES,
} from "@/lib/data-quality";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import DataQualityChart from "@/components/DataQualityChart";
import ComingSoon from "@/components/ComingSoon";
import ErrorBanner from "@/components/ErrorBanner";
import { Spinner } from "@/components/Spinner";
import { useEntity } from "@/contexts/EntityContext";
import { useFetch } from "@/hooks/useFetch";
import { formatCurrencyCompact } from "@/lib/formatters";

type DateRange = 30 | 60 | 90;
type ActiveTab = "dashboard" | "all";

const DASHBOARD_SET = new Set(DASHBOARD_COLUMNS);

export default function DataQualityPage() {
  const { entity, entityLabel } = useEntity();
  const [dateRange, setDateRange] = useState<DateRange>(60);
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");

  const { data, isLoading, error, refetch } = useFetch<DataQualityRow[]>(
    `/api/data-quality?days=${dateRange}`
  );

  const { data: ineligOrigData } = useFetch<{ rows: { date: string; count: number }[] }>(
    `/api/ineligible-originations?days=${dateRange}`
  );

  const [drillDate, setDrillDate] = useState<string | null>(null);

  const quilamLaunch = new Date("2026-01-31T00:00:00");
  const daysAgoDate = new Date();
  daysAgoDate.setDate(daysAgoDate.getDate() - dateRange);
  const effectiveStart = daysAgoDate < quilamLaunch
    ? "31 Jan 2026"
    : daysAgoDate.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const [drillRows, setDrillRows] = useState<OriginationsDrilldownRow[]>([]);
  const [drillLoading, setDrillLoading] = useState(false);
  const [drillError, setDrillError] = useState<string | null>(null);

  useEffect(() => {
    if (!drillDate) return;
    setDrillLoading(true);
    setDrillError(null);
    setDrillRows([]);
    fetch(`/api/ineligible-originations?agreementDate=${drillDate}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d: { rows: OriginationsDrilldownRow[] }) => { setDrillRows(d.rows ?? []); setDrillLoading(false); })
      .catch((err: Error) => { setDrillError(err.message || "Failed to load"); setDrillLoading(false); });
  }, [drillDate]);

  // Discover ALL test columns from the data
  const allTestColumns = useMemo(() => {
    if (!data || data.length === 0) return [];
    return Object.keys(data[0]).filter((k) => k !== "_snapshot_date");
  }, [data]);

  // Dashboard columns present in the actual data
  const dashboardColumns = useMemo(() => {
    return allTestColumns.filter((c) => DASHBOARD_SET.has(c));
  }, [allTestColumns]);

  // Compute KPIs from all test columns
  const kpis = useMemo(() => {
    if (!data) return null;
    return computeDQKPIs(data, allTestColumns);
  }, [data, allTestColumns]);

  // Dashboard columns sorted by severity
  const sortedDashboardColumns = useMemo(() => {
    if (!data || data.length === 0) return [];
    const latest = data[0];

    return [...dashboardColumns].sort((a, b) => {
      const va = Number(latest[a]) || 0;
      const vb = Number(latest[b]) || 0;
      if (vb !== va) return vb - va;
      return a.localeCompare(b);
    });
  }, [data, dashboardColumns]);

  // All tests sorted by severity for the table
  const allTestsSorted = useMemo(() => {
    if (!data || data.length === 0) return [];
    const latest = data[0];
    const previous = data.length >= 2 ? data[1] : null;

    return [...allTestColumns]
      .map((col) => {
        const val = Number(latest[col]) || 0;
        const prev = previous ? Number(previous[col]) || 0 : 0;
        return { col, value: val, delta: val - prev };
      })
      .sort((a, b) => {
        if (b.value !== a.value) return b.value - a.value;
        return a.col.localeCompare(b.col);
      });
  }, [data, allTestColumns]);

  const chronological = useMemo(() => (data ? [...data].reverse() : []), [data]);

  if (entity !== "quilam") return <ComingSoon entity={entityLabel} />;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Spinner />
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-20">
        <ErrorBanner message={`Failed to load data quality data: ${error}`} onRetry={refetch} />
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <p className="text-center py-20 text-slate-500">
        No data quality data available.
      </p>
    );
  }

  const latest = data[0];

  return (
    <div className="space-y-6">
      {/* Header with date range selector */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Data Quality</h1>
        <div className="flex items-center gap-2">
          {([30, 60, 90] as DateRange[]).map((d) => (
            <button
              key={d}
              onClick={() => setDateRange(d)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                dateRange === d
                  ? "bg-blue-600 text-white"
                  : "text-slate-400 hover:bg-slate-800 hover:text-white"
              }`}
            >
              {d}d
            </button>
          ))}
        </div>
      </div>

      {/* KPI Summary Cards */}
      {kpis && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <KPISummaryCard label="Total Tests" value={String(kpis.totalTests)} />
          <KPISummaryCard
            label="Tests with Failures"
            value={String(kpis.testsWithFailures)}
            color={kpis.testsWithFailures > 0 ? "red" : "green"}
          />
          <KPISummaryCard
            label="Tests at Zero"
            value={String(kpis.testsAtZero)}
            color="green"
          />
          <KPISummaryCard
            label="Biggest Mover (24hr)"
            value={
              kpis.biggestMover
                ? `${kpis.biggestMover.delta > 0 ? "+" : ""}${kpis.biggestMover.delta.toLocaleString()}`
                : "N/A"
            }
            subtitle={
              kpis.biggestMover
                ? formatColumnName(kpis.biggestMover.column)
                : undefined
            }
          />
        </div>
      )}

      {/* ── Daily Ineligible Originations ── */}
      {ineligOrigData !== undefined && (
        <div className="bg-slate-900 rounded-lg border border-slate-700 p-4">
          <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-widest mb-3">
            Daily Ineligible Originations
          </h2>
          {(!ineligOrigData?.rows || ineligOrigData.rows.length === 0) ? (
            <div className="flex items-center justify-center h-16 text-slate-500 text-sm">
              No ineligible originations since {effectiveStart} ✓
            </div>
          ) : (
          <>
          <p className="text-xs text-slate-500 mb-3">Click a point to view individual agreements</p>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={ineligOrigData.rows} margin={{ top: 4, right: 8, left: 0, bottom: 40 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fill: "#94a3b8", fontSize: 11 }}
                angle={-45}
                textAnchor="end"
                interval="preserveStartEnd"
                tickFormatter={(v: string) => {
                  const d = new Date(v + "T00:00:00");
                  return `${d.getDate()} ${d.toLocaleString("en-GB", { month: "short" })}`;
                }}
              />
              <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} width={36} allowDecimals={false} />
              <Tooltip
                contentStyle={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 6, fontSize: 12 }}
                labelStyle={{ color: "#e2e8f0" }}
                itemStyle={{ color: "#cbd5e1" }}
                labelFormatter={(label: unknown) => {
                  const d = new Date(String(label) + "T00:00:00");
                  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
                }}
                formatter={(v: unknown) => [String(v), "Ineligible Originations"]}
              />
              <Line
                type="monotone"
                dataKey="count"
                stroke="#f87171"
                strokeWidth={2}
                dot={{ r: 3, fill: "#f87171", cursor: "pointer" }}
                activeDot={{
                  r: 5,
                  fill: "#f87171",
                  cursor: "pointer",
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  onClick: (_: unknown, payload: any) => { if (payload?.payload?.date) setDrillDate(payload.payload.date); },
                }}
              />
            </LineChart>
          </ResponsiveContainer>
          </>
          )}
        </div>
      )}

      {/* Drilldown modal */}
      {drillDate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setDrillDate(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-xl shadow-2xl w-full max-w-5xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700">
              <h2 className="text-base font-semibold text-white">
                Ineligible Originations —{" "}
                {(() => { const d = new Date(drillDate + "T00:00:00"); return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); })()}
              </h2>
              <button onClick={() => setDrillDate(null)} className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
            </div>
            <div className="overflow-auto flex-1">
              {drillLoading ? (
                <div className="flex items-center justify-center h-40"><Spinner /></div>
              ) : drillError ? (
                <div className="p-6 text-red-400 text-sm">{drillError}</div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-slate-800 text-slate-400 uppercase tracking-wide">
                    <tr>
                      <th className="px-3 py-2">Agreement #</th>
                      <th className="px-3 py-2">Started</th>
                      <th className="px-3 py-2">Customer</th>
                      <th className="px-3 py-2">Merchant</th>
                      <th className="px-3 py-2">Asset Cat.</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2 text-right">OPB</th>
                      <th className="px-3 py-2 text-right">Term</th>
                      <th className="px-3 py-2 text-right">TU Score</th>
                      <th className="px-3 py-2">Funder</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {drillRows.map((r) => (
                      <tr key={r.agreement_number} className="hover:bg-slate-800/60">
                        <td className="px-3 py-1.5 font-mono text-slate-300">{r.agreement_number}</td>
                        <td className="px-3 py-1.5 tabular-nums text-slate-400">{r.agreement_started_date ? (() => { const d = new Date(r.agreement_started_date + "T00:00:00"); return `${d.getDate()} ${d.toLocaleString("en-GB", { month: "short" })} ${d.getFullYear()}`; })() : "—"}</td>
                        <td className="px-3 py-1.5 text-slate-300">{r.display_name}</td>
                        <td className="px-3 py-1.5 text-slate-400">{r.merchant_name}</td>
                        <td className="px-3 py-1.5 text-slate-400">{r.asset_category}</td>
                        <td className="px-3 py-1.5 text-slate-400">{r.for_business ? "Business" : "Consumer"}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-slate-300">{formatCurrencyCompact(r.outstanding_principal_balance)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">{r.loan_term_months}m</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">{r.transunion_score ?? "N/A"}</td>
                        <td className="px-3 py-1.5 text-slate-400">{r.current_funder_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-700 text-xs text-slate-400 flex items-center justify-between">
              <span>{drillRows.length} agreements{drillRows.length === 500 ? " (limit 500)" : ""}</span>
              <a
                href={`/api/ineligible-originations?agreementDate=${drillDate}&format=csv`}
                download
                className="text-xs px-2 py-1 font-medium text-white bg-blue-700 rounded hover:bg-blue-600 transition-colors"
              >
                Download CSV
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Dashboard / All Tests tab switcher */}
      <div className="flex items-center gap-1 border-b border-slate-700">
        <button
          onClick={() => setActiveTab("dashboard")}
          className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px ${
            activeTab === "dashboard"
              ? "border-blue-500 text-white"
              : "border-transparent text-slate-400 hover:text-white"
          }`}
        >
          Dashboard
        </button>
        <button
          onClick={() => setActiveTab("all")}
          className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px ${
            activeTab === "all"
              ? "border-blue-500 text-white"
              : "border-transparent text-slate-400 hover:text-white"
          }`}
        >
          All {allTestColumns.length} Tests
        </button>
      </div>

      {/* ── Dashboard Tab: 15 key test charts ── */}
      {activeTab === "dashboard" && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {sortedDashboardColumns.map((col) => {
              const chartData = chronological.map((d) => ({
                date: d._snapshot_date,
                value: Number(d[col]) || 0,
              }));
              const latestValue = Number(latest[col]) || 0;
              const category = getCategoryForColumn(col);

              return (
                <DataQualityChart
                  key={col}
                  columnName={col}
                  data={chartData}
                  latestValue={latestValue}
                  category={category}
                />
              );
            })}
          </div>

          {sortedDashboardColumns.length === 0 && (
            <p className="text-center py-10 text-slate-500">
              No dashboard tests found in the data.
            </p>
          )}
        </>
      )}

      {/* ── All Tests Tab: full table of every test ── */}
      {activeTab === "all" && (
        <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-400 uppercase tracking-wider">
                <th className="px-4 py-3 text-left font-medium">Test</th>
                <th className="px-4 py-3 text-left font-medium">Category</th>
                <th className="px-4 py-3 text-right font-medium">Count</th>
                <th className="px-4 py-3 text-right font-medium">24h Change</th>
                <th className="px-4 py-3 text-center font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {allTestsSorted.map(({ col, value, delta }) => {
                const severity = getBadgeSeverity(value);
                const badgeStyle = BADGE_STYLES[severity];
                const category = getCategoryForColumn(col);

                return (
                  <tr
                    key={col}
                    className="border-t border-slate-800 hover:bg-slate-800/50"
                  >
                    <td className="px-4 py-2 text-slate-200 font-medium">
                      {formatColumnName(col)}
                    </td>
                    <td className="px-4 py-2 text-slate-400">{category}</td>
                    <td className="px-4 py-2 text-right text-slate-200 tabular-nums">
                      {value.toLocaleString()}
                    </td>
                    <td
                      className={`px-4 py-2 text-right tabular-nums ${
                        delta > 0
                          ? "text-red-400"
                          : delta < 0
                          ? "text-green-400"
                          : "text-slate-500"
                      }`}
                    >
                      {delta > 0 ? "+" : ""}
                      {delta.toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-center">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${badgeStyle}`}
                      >
                        {value === 0 ? "OK" : value <= 10 ? "Low" : "Fail"}
                      </span>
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

// ─── Inline KPI Summary Card ────────────────────────────────────────────────

function KPISummaryCard({
  label,
  value,
  subtitle,
  color,
}: {
  label: string;
  value: string;
  subtitle?: string;
  color?: "green" | "red";
}) {
  const valueColor =
    color === "green"
      ? "text-green-400"
      : color === "red"
      ? "text-red-400"
      : "text-slate-100";

  return (
    <div className="bg-slate-900 rounded-lg border border-slate-700 p-4 shadow-sm">
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
        {label}
      </p>
      <p className={`mt-1 text-2xl font-bold ${valueColor}`}>{value}</p>
      {subtitle && (
        <p className="text-xs text-slate-500 mt-0.5 truncate">{subtitle}</p>
      )}
    </div>
  );
}
