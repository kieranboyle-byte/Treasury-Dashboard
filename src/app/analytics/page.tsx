"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell, Legend,
} from "recharts";
import { PPRAnalyticsResponse, PPRAnalyticsSnapshot, PPRBand, AnalyticsDrilldownRow, OriginationsChartRow, OriginationsDrilldownRow } from "@/types";
import { formatCurrencyCompact, formatPercent, formatDisplayDate } from "@/lib/formatters";
import ErrorBanner from "@/components/ErrorBanner";
import { Spinner } from "@/components/Spinner";
import ComingSoon from "@/components/ComingSoon";
import AnalyticsDrilldownModal from "@/components/AnalyticsDrilldownModal";
import { useEntity } from "@/contexts/EntityContext";

// ── Palette ───────────────────────────────────────────────────────────────────

const C1 = "#60a5fa"; // blue-400  — Date 1
const C2 = "#34d399"; // emerald-400 — Date 2
const C_GREEN = "#4ade80";
const C_AMBER = "#fbbf24";
const C_RED = "#f87171";
const C_SLATE = "#94a3b8";

// ── KPI card ──────────────────────────────────────────────────────────────────

function KPICard({
  label, value, sub,
}: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-slate-800 border border-slate-700 rounded-lg px-4 py-3 flex flex-col gap-0.5">
      <span className="text-xs text-slate-400 uppercase tracking-wide">{label}</span>
      <span className="text-xl font-bold text-white tabular-nums">{value}</span>
      {sub && <span className="text-xs text-slate-400">{sub}</span>}
    </div>
  );
}

// ── Section header ────────────────────────────────────────────────────────────

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-3 mt-8 mb-4">
      <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-widest">{title}</h2>
      <div className="flex-1 h-px bg-slate-700" />
    </div>
  );
}

// ── Chart card wrapper ────────────────────────────────────────────────────────

function ChartCard({ title, children, onExportPPR }: { title: string; children: React.ReactNode; onExportPPR?: () => void }) {
  return (
    <div className="bg-slate-800/60 border border-slate-700 rounded-lg p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wide">{title}</h3>
        {onExportPPR && (
          <button
            onClick={onExportPPR}
            className="text-xs px-2 py-1 font-medium text-white bg-blue-700 rounded hover:bg-blue-600 transition-colors shrink-0 ml-2"
          >
            Export PPR
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

// ── Tooltip ───────────────────────────────────────────────────────────────────

function ChartTooltip({
  active, payload, label, showBalance,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string }[];
  label?: string;
  showBalance?: boolean;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-slate-900 border border-slate-600 rounded px-3 py-2 text-xs shadow-lg">
      <p className="font-medium text-slate-200 mb-1">{label}</p>
      {payload.map((p) => (
        <p key={p.name} style={{ color: p.color }}>
          {p.name}: {p.value.toLocaleString()}
          {showBalance ? "" : " agreements"}
        </p>
      ))}
    </div>
  );
}

// ── Merge two snapshots into grouped chart data ───────────────────────────────
// pctTotal1/2: when provided, computes (field / total * 100) instead of count
// pctValueKey: which field to use as the numerator in % mode ("balance" or "rv")
// valueKey: "balance" shows raw £ balances instead of counts

function mergeForChart(
  bands1: PPRBand[],
  bands2: PPRBand[] | undefined,
  pctTotal1?: number,
  pctTotal2?: number,
  valueKey: "count" | "balance" | "bb" = "count",
  pctValueKey: "balance" | "rv" = "balance",
): Record<string, unknown>[] {
  const allBands = [...new Set([...bands1.map((b) => b.band), ...(bands2 ?? []).map((b) => b.band)])];
  const map1 = new Map(bands1.map((b) => [b.band, b]));
  const map2 = bands2 ? new Map(bands2.map((b) => [b.band, b])) : null;
  const isPct = pctTotal1 != null;

  return allBands.map((band) => {
    const b1 = map1.get(band);
    const b2 = map2?.get(band);
    const val1 = pctValueKey === "rv" ? (b1?.rv ?? 0) : (b1?.balance ?? 0);
    const val2 = pctValueKey === "rv" ? (b2?.rv ?? 0) : (b2?.balance ?? 0);
    const raw1 = valueKey === "balance" ? (b1?.balance ?? 0) : valueKey === "bb" ? (b1?.bb ?? 0) : (b1?.count ?? 0);
    const raw2 = valueKey === "balance" ? (b2?.balance ?? 0) : valueKey === "bb" ? (b2?.bb ?? 0) : (b2?.count ?? 0);
    return {
      band,
      date1: isPct ? (val1 / (pctTotal1 || 1)) * 100 : raw1,
      date1_balance: b1?.balance ?? 0,
      date1_rv: b1?.rv ?? 0,
      date1_bb: b1?.bb ?? 0,
      ...(map2 ? {
        date2: isPct ? (val2 / (pctTotal2 || pctTotal1 || 1)) * 100 : raw2,
        date2_balance: b2?.balance ?? 0,
        date2_rv: b2?.rv ?? 0,
        date2_bb: b2?.bb ?? 0,
      } : {}),
    };
  });
}

// ── Single vs comparison bar chart ───────────────────────────────────────────

interface DistChartProps {
  bands1: PPRBand[];
  bands2?: PPRBand[];
  label1: string;
  label2?: string;
  layout?: "vertical" | "horizontal";
  colorFn?: (band: string, idx: number) => string;
  height?: number;
  // OPB/RV % mode: provide total as denominator
  pctTotal1?: number;
  pctTotal2?: number;
  // Which field to use as numerator in % mode
  pctValueKey?: "balance" | "rv";
  // Balance/BB mode: show raw £ values instead of counts
  valueKey?: "count" | "balance" | "bb";
  // Bar click → export PPR for that band on that date
  onBarClick?: (band: string, dateKey: "date1" | "date2") => void;
}

function DistChart({
  bands1, bands2, label1, label2,
  layout = "horizontal", colorFn, height = 220,
  pctTotal1, pctTotal2, pctValueKey = "balance", valueKey = "count",
  onBarClick,
}: DistChartProps) {
  const isPct = pctTotal1 != null;
  const isBalance = (valueKey === "balance" || valueKey === "bb") && !isPct;
  const data = mergeForChart(bands1, bands2, pctTotal1, pctTotal2, valueKey, pctValueKey);
  const isComparison = !!bands2;

  const numFmt = isPct
    ? (v: number) => `${v.toFixed(1)}%`
    : isBalance
    ? (v: number) => formatCurrencyCompact(v)
    : (v: number) => v.toLocaleString();

  type TooltipEntry = { value: number; name: string; color: string; dataKey: string; payload: Record<string, number> };
  const renderTooltip = ({ active, payload, label }: { active?: boolean; payload?: readonly TooltipEntry[]; label?: string | number }) => {
    if (!active || !payload?.length) return null;
    return (
      <div className="bg-slate-900 border border-slate-600 rounded px-3 py-2 text-xs shadow-lg">
        <p className="font-medium text-slate-200 mb-1">{label}</p>
        {payload.map((p) => {
          const rawBal = isPct ? (p.payload[`${p.dataKey}_${pctValueKey}`] ?? 0) : null;
          const formatted = isPct
            ? `${p.value.toFixed(2)}% (${formatCurrencyCompact(rawBal!)})`
            : isBalance
            ? formatCurrencyCompact(p.value)
            : `${p.value.toLocaleString()} agreements`;
          return (
            <p key={p.name} style={{ color: p.color }}>
              {p.name}: {formatted}
            </p>
          );
        })}
      </div>
    );
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const barClick1 = onBarClick ? (data: any) => onBarClick(String(data?.band ?? ""), "date1") : undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const barClick2 = onBarClick ? (data: any) => onBarClick(String(data?.band ?? ""), "date2") : undefined;
  const barCursor = onBarClick ? "pointer" : undefined;

  if (layout === "vertical") {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} layout="vertical" margin={{ left: 180, right: 16, top: 4, bottom: 4 }}>
          <CartesianGrid horizontal={false} stroke="#334155" />
          <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 10 }} tickFormatter={numFmt} />
          <YAxis type="category" dataKey="band" tick={{ fill: "#cbd5e1", fontSize: 11 }} width={170} />
          <Tooltip content={renderTooltip} />
          {isComparison && <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} />}
          <Bar dataKey="date1" name={label1} fill={C1} radius={[0, 2, 2, 0]} maxBarSize={18} onClick={barClick1} cursor={barCursor}>
            {!isComparison && colorFn && data.map((entry, i) => (
              <Cell key={i} fill={colorFn(String(entry.band), i)} />
            ))}
          </Bar>
          {isComparison && (
            <Bar dataKey="date2" name={label2} fill={C2} radius={[0, 2, 2, 0]} maxBarSize={18} onClick={barClick2} cursor={barCursor} />
          )}
        </BarChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ left: 8, right: 8, top: 4, bottom: 40 }}>
        <CartesianGrid vertical={false} stroke="#334155" />
        <XAxis dataKey="band" tick={{ fill: "#cbd5e1", fontSize: 10 }} angle={-35} textAnchor="end" interval={0} />
        <YAxis tick={{ fill: "#94a3b8", fontSize: 10 }} tickFormatter={numFmt} width={60} />
        <Tooltip content={renderTooltip} />
        {isComparison && <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} />}
        <Bar dataKey="date1" name={label1} fill={C1} radius={[2, 2, 0, 0]} maxBarSize={40} onClick={barClick1} cursor={barCursor}>
          {!isComparison && colorFn && data.map((entry, i) => (
            <Cell key={i} fill={colorFn(String(entry.band), i)} />
          ))}
        </Bar>
        {isComparison && (
          <Bar dataKey="date2" name={label2} fill={C2} radius={[2, 2, 0, 0]} maxBarSize={40} onClick={barClick2} cursor={barCursor} />
        )}
      </BarChart>
    </ResponsiveContainer>
  );
}

// ── Arrears colour function ───────────────────────────────────────────────────

function arrearsColor(band: string): string {
  if (band === "Current") return C_GREEN;
  if (band === "1 Payment") return C_AMBER;
  if (band === "2 Payments") return C_AMBER;
  return C_RED;
}

function eligColor(band: string): string {
  return band === "Eligible" ? C_GREEN : C_RED;
}

// ── KPI row for a snapshot ────────────────────────────────────────────────────

function SnapshotKPIs({ snap, label, viewMode }: { snap: PPRAnalyticsSnapshot; label: string; viewMode: string }) {
  const eligPct = snap.totalCount > 0 ? (snap.eligibleCount / snap.totalCount) * 100 : 0;
  const currPct = snap.totalCount > 0 ? (snap.currentCount / snap.totalCount) * 100 : 0;
  const isBb = viewMode === "bb";
  return (
    <div>
      <p className="text-xs text-slate-500 mb-2 font-medium">{label}</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <KPICard label="Agreements" value={snap.totalCount.toLocaleString()} />
        <KPICard
          label={isBb ? "Borrowing Base" : "Pool Balance"}
          value={formatCurrencyCompact(isBb ? snap.bbTotal : snap.totalBalance)}
          sub={isBb ? "BB Limit Total" : "Outstanding Principal"}
        />
        <KPICard label="Residual Value" value={formatCurrencyCompact(snap.totalRv)} sub="Current RV Net" />
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function AnalyticsPage() {
  const { entity, entityLabel } = useEntity();

  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [date1, setDate1] = useState("");
  const [date2, setDate2] = useState("");  // empty = single-date mode

  const [data, setData] = useState<PPRAnalyticsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [hasRun, setHasRun] = useState(false);
  const [viewMode, setViewMode] = useState<"count" | "pct" | "rv" | "bb">("count");
  const [population, setPopulation] = useState<"all" | "total" | "eligible" | "exception" | "ineligible">("all");
  const [book, setBook] = useState<"all" | "ar" | "assetco" | "retained">("all");
  const [funder, setFunder] = useState("all");
  // bizTypes: set of "consumer"|"sme_unreg"|"sme_reg" — all selected = no filter
  const [bizTypes, setBizTypes] = useState<Set<string>>(new Set(["consumer", "sme_unreg", "sme_reg"]));
  const [deviceType, setDeviceType] = useState("all");
  const [manufacturer, setManufacturer] = useState("all");
  const [agreementType, setAgreementType] = useState("all");

  // Drilldown state
  const [drilldown, setDrilldown] = useState<{
    chartTitle: string; chart: string; band: string; snapDate: string; dateKey: "date1" | "date2";
  } | null>(null);
  const [drilldownRows, setDrilldownRows] = useState<AnalyticsDrilldownRow[]>([]);
  const [drilldownTotal, setDrilldownTotal] = useState(0);
  const [drilldownLoading, setDrilldownLoading] = useState(false);
  const [drilldownError, setDrilldownError] = useState<string | null>(null);

  // Originations state
  const [originationsData, setOriginationsData] = useState<OriginationsChartRow[]>([]);
  const [originationsLoading, setOriginationsLoading] = useState(false);
  const [origDrilldown, setOrigDrilldown] = useState<{ date: string; eligibility: "eligible" | "ineligible" | "all" } | null>(null);
  const [origDrilldownRows, setOrigDrilldownRows] = useState<OriginationsDrilldownRow[]>([]);
  const [origDrilldownLoading, setOrigDrilldownLoading] = useState(false);
  const [origDrilldownError, setOrigDrilldownError] = useState<string | null>(null);

  // Stable key for bizTypes Set (for useEffect deps)
  const bizTypesKey = useMemo(() => [...bizTypes].sort().join(","), [bizTypes]);

  // Load available dates
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/dates", { signal: controller.signal })
      .then((r) => r.json())
      .then((d: { dates: string[] }) => {
        if (d.dates?.length) {
          setAvailableDates(d.dates);
          setDate1(d.dates[0]); // default to latest
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const handleRun = useCallback(() => {
    if (!date1) return;
    setIsLoading(true);
    setFetchError(null);
    setHasRun(true);
    setDrilldown(null);
    setOrigDrilldown(null);
    setManufacturer("all");

    const params = new URLSearchParams({ date1, population, book });
    if (date2) params.set("date2", date2);
    if (funder !== "all") params.set("funder", funder);
    // Send bizTypes only when a strict subset is selected (not all 3)
    if (bizTypesKey && bizTypesKey.split(",").length < 3) params.set("bizTypes", bizTypesKey);
    if (deviceType !== "all") params.set("deviceType", deviceType);
    if (agreementType !== "all") params.set("agreementType", agreementType);
    // manufacturer reset on each run — don't send it here

    fetch(`/api/analytics?${params.toString()}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d: PPRAnalyticsResponse) => { setData(d); setIsLoading(false); })
      .catch((err) => { setFetchError(err.message || "Failed to load"); setIsLoading(false); });

  }, [date1, date2, population, book, funder, bizTypesKey, deviceType, agreementType]);

  // Originations fetch — called on first run and whenever filters change live
  const fetchOriginations = useCallback(() => {
    if (!date1) return;
    const rangeEnd = date1;
    const rangeStart = (() => {
      if (date2) return date2 < date1 ? date2 : date1;
      const d = new Date(date1 + "T00:00:00");
      d.setDate(d.getDate() - 90);
      return d.toISOString().slice(0, 10);
    })();
    setOriginationsData([]);
    setOriginationsLoading(true);
    const origParams = new URLSearchParams({ date: date1, rangeStart, rangeEnd, book });
    if (funder !== "all") origParams.set("funder", funder);
    if (bizTypesKey && bizTypesKey.split(",").length < 3) origParams.set("bizTypes", bizTypesKey);
    if (deviceType !== "all") origParams.set("deviceType", deviceType);
    if (agreementType !== "all") origParams.set("agreementType", agreementType);
    fetch(`/api/analytics-originations?${origParams.toString()}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d: { rows: OriginationsChartRow[] }) => { setOriginationsData(d.rows ?? []); setOriginationsLoading(false); })
      .catch(() => { setOriginationsLoading(false); });
  }, [date1, date2, book, funder, bizTypesKey, deviceType, agreementType]);

  // Live-update originations when filters change (only after first run)
  useEffect(() => {
    if (!hasRun) return;
    fetchOriginations();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchOriginations]);

  const snap1 = data?.date1;
  const snap2 = data?.date2;

  const label1 = snap1 ? formatDisplayDate(snap1.snapDate) : "Date 1";
  const label2 = snap2 ? formatDisplayDate(snap2.snapDate) : "Date 2";

  // % mode denominators (OPB or RV)
  const isPct = viewMode === "pct";
  const isRv = viewMode === "rv";
  const isBb = viewMode === "bb";
  const pctValueKey = isRv ? "rv" as const : "balance" as const;
  const opbTotal1 = isPct ? snap1?.totalBalance : isRv ? snap1?.totalRv : undefined;
  const opbTotal2 = isPct ? snap2?.totalBalance : isRv ? snap2?.totalRv : undefined;
  const opbBookTotal1 = isPct ? snap1?.bookTotalBalance : isRv ? snap1?.bookTotalRv : undefined;
  const opbBookTotal2 = isPct ? snap2?.bookTotalBalance : isRv ? snap2?.bookTotalRv : undefined;
  const bbValueKey: "count" | "balance" | "bb" = isBb ? "bb" : "count";

  // Dynamic manufacturer list populated from results
  const manufacturerOptions = useMemo(() => snap1?.manufacturers.map((m) => m.band).filter(Boolean).sort() ?? [], [snap1]);

  // Build URLSearchParams including all active filters
  const buildExportParams = useCallback((snapDate: string, chart?: string, band?: string): URLSearchParams => {
    const p: Record<string, string> = { date: snapDate, population, book };
    if (chart) p.chart = chart;
    if (band)  p.band  = band;
    if (funder !== "all")     p.funder = funder;
    if (bizTypesKey && bizTypesKey.split(",").length < 3) p.bizTypes = bizTypesKey;
    if (deviceType !== "all") p.deviceType = deviceType;
    if (manufacturer !== "all") p.manufacturer = manufacturer;
    if (agreementType !== "all") p.agreementType = agreementType;
    return new URLSearchParams(p);
  }, [population, book, funder, bizTypesKey, deviceType, manufacturer, agreementType]);

  // Full PPR export for ChartCard buttons (no band filter)
  const exportFullPPR = (snapDate: string) => () => {
    window.location.href = `/api/analytics-ppr?${buildExportParams(snapDate).toString()}`;
  };

  const CHART_TITLES: Record<string, string> = {
    tu_score: "TransUnion Score", raylo_score: "Raylo Score",
    arrears: "Arrears Buckets", eligibility: "Eligible vs Ineligible",
    business: "Consumer vs SME", inelig_reason: "Ineligibility Reasons",
    asset_category: "Asset Category", manufacturer: "Manufacturer",
    term: "Original Term", seasoning: "Seasoning",
  };

  // Bar click → open drilldown modal instead of direct CSV download
  const openDrilldown = useCallback((chartType: string) => (band: string, dateKey: "date1" | "date2") => {
    const snapDate = dateKey === "date2" && snap2 ? snap2.snapDate : (snap1?.snapDate ?? date1);
    setDrilldown({ chartTitle: CHART_TITLES[chartType] ?? chartType, chart: chartType, band, snapDate, dateKey });
    setDrilldownLoading(true);
    setDrilldownError(null);
    setDrilldownRows([]);
    const params = buildExportParams(snapDate, chartType, band);
    params.set("format", "json");
    fetch(`/api/analytics-ppr?${params.toString()}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d: { rows: AnalyticsDrilldownRow[]; totalCount: number }) => {
        setDrilldownRows(d.rows);
        setDrilldownTotal(d.totalCount);
        setDrilldownLoading(false);
      })
      .catch((err: Error) => { setDrilldownError(err.message || "Failed to load"); setDrilldownLoading(false); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap1, snap2, date1, buildExportParams]);

  // Originations bar click → drilldown
  const openOrigDrilldown = useCallback((origDate: string, eligibility: "eligible" | "ineligible" | "all") => {
    setOrigDrilldown({ date: origDate, eligibility });
    setOrigDrilldownLoading(true);
    setOrigDrilldownError(null);
    setOrigDrilldownRows([]);
    const p = new URLSearchParams({ date: date1, agreementDate: origDate, eligibility, book });
    if (funder !== "all") p.set("funder", funder);
    if (bizTypesKey && bizTypesKey.split(",").length < 3) p.set("bizTypes", bizTypesKey);
    if (deviceType !== "all") p.set("deviceType", deviceType);
    if (agreementType !== "all") p.set("agreementType", agreementType);
    fetch(`/api/analytics-originations?${p.toString()}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d: { rows: OriginationsDrilldownRow[] }) => {
        setOrigDrilldownRows(d.rows ?? []);
        setOrigDrilldownLoading(false);
      })
      .catch((err: Error) => { setOrigDrilldownError(err.message || "Failed to load"); setOrigDrilldownLoading(false); });
  }, [date1, book, funder, bizTypesKey, deviceType, agreementType]);

  const ineligHeight = useMemo(() => {
    const count = snap1?.ineligibleReasons.length ?? 6;
    return Math.max(160, count * 32 + 16);
  }, [snap1]);

  const mfrHeight = useMemo(() => {
    const count = snap1?.manufacturers.length ?? 8;
    return Math.max(180, count * 32 + 16);
  }, [snap1]);

  if (entity !== "quilam") return <ComingSoon entity={entityLabel} />;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-2">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-bold text-white">Pool Analytics</h1>
      </div>

      {/* ── Date pickers + Run ── */}
      <div className="bg-slate-900 border border-slate-700 rounded-lg p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">Snapshot Date</label>
          <select
            value={date1}
            onChange={(e) => setDate1(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500"
            disabled={availableDates.length === 0}
          >
            {availableDates.map((d) => (
              <option key={d} value={d}>{formatDisplayDate(d)}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Compare To <span className="text-slate-500">(optional)</span>
          </label>
          <select
            value={date2}
            onChange={(e) => setDate2(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500"
            disabled={availableDates.length === 0}
          >
            <option value="">— None —</option>
            {availableDates.filter((d) => d !== date1).map((d) => (
              <option key={d} value={d}>{formatDisplayDate(d)}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">Book</label>
          <select
            value={book}
            onChange={(e) => setBook(e.target.value as "all" | "ar" | "assetco" | "retained")}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500"
          >
            <option value="all">All</option>
            <option value="ar">A &amp; R</option>
            <option value="assetco">AssetCo</option>
            <option value="retained">Retained</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">Population</label>
          <select
            value={population}
            onChange={(e) => setPopulation(e.target.value as "all" | "total" | "eligible" | "exception" | "ineligible")}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500"
          >
            <option value="total">All</option>
            <option value="all">Fundable</option>
            <option value="eligible">Eligible</option>
            <option value="exception">Exception</option>
            <option value="ineligible">Ineligible</option>
          </select>
        </div>

        {/* Funder filter */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">Funder</label>
          <select
            value={funder}
            onChange={(e) => setFunder(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500"
          >
            <option value="all">All</option>
            <option value="RGL - Quilam">Quilam</option>
            <option value="Honey Bear Ltd">Honeybear</option>
            <option value="RGL - Own Book">Own Book</option>
            <option value="Perch">Perch</option>
          </select>
        </div>

        {/* Business Type multi-select pills */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">Business Type</label>
          <div className="flex gap-1">
            {([
              { key: "consumer",  label: "Consumer" },
              { key: "sme_unreg", label: "SME – Unreg." },
              { key: "sme_reg",   label: "SME – Reg." },
            ] as const).map(({ key, label }) => {
              const active = bizTypes.has(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setBizTypes((prev) => {
                      const next = new Set(prev);
                      if (next.has(key)) {
                        if (next.size > 1) next.delete(key); // prevent empty selection
                      } else {
                        next.add(key);
                      }
                      return next;
                    });
                  }}
                  className={`px-2 py-1.5 rounded text-xs font-medium border transition-colors ${
                    active
                      ? "bg-blue-600 border-blue-500 text-white"
                      : "bg-slate-800 border-slate-600 text-slate-400 hover:border-slate-400"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Device Type filter */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">Device Type</label>
          <select
            value={deviceType}
            onChange={(e) => setDeviceType(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500"
          >
            <option value="all">All</option>
            <option value="Phone">Phone</option>
            <option value="Tablet">Tablet</option>
            <option value="Laptop">Laptop</option>
            <option value="Console">Console</option>
            <option value="Watch">Watch</option>
            <option value="Headphones">Headphones</option>
            <option value="Home & Beauty">Home &amp; Beauty</option>
            <option value="TV">TV</option>
            <option value="Monitor">Monitor</option>
          </select>
        </div>

        {/* Agreement Type filter */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">Agreement Type</label>
          <select
            value={agreementType}
            onChange={(e) => setAgreementType(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500"
          >
            <option value="all">All</option>
            <option value="First order">First Order</option>
            <option value="Additional order">Additional Order</option>
            <option value="Upgrade order">Upgrade Order</option>
            <option value="Renewal order">Renewal Order</option>
          </select>
        </div>

        {/* Manufacturer filter — populated after first run */}
        {manufacturerOptions.length > 0 && (
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Manufacturer</label>
            <select
              value={manufacturer}
              onChange={(e) => setManufacturer(e.target.value)}
              className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500"
            >
              <option value="all">All</option>
              {manufacturerOptions.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
        )}

        <button
          onClick={handleRun}
          disabled={isLoading || !date1}
          className="px-6 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {isLoading ? "Loading…" : "Run Analytics"}
        </button>

        {snap2 && (
          <div className="flex items-center gap-3 text-xs text-slate-400 ml-2">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm inline-block" style={{ background: C1 }} />{label1}</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm inline-block" style={{ background: C2 }} />{label2}</span>
          </div>
        )}
      </div>

      {/* ── Originations (top of page) ── */}
      {hasRun && (
        <>
          <SectionHeader title="Originations" />
          <ChartCard title="Daily Originations by Start Date">
            {originationsLoading ? (
              <div className="flex items-center justify-center h-48"><Spinner /></div>
            ) : originationsData.length === 0 ? (
              <div className="flex items-center justify-center h-48 text-slate-500 text-sm">No originations in range</div>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={originationsData} margin={{ top: 4, right: 8, left: 8, bottom: 40 }}>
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
                    itemStyle={{ color: "#94a3b8" }}
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    formatter={(value: any, name: any) => [value, name === "eligible" ? "Eligible" : "Ineligible"]}
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    labelFormatter={(label: any) => {
                      const d = new Date(String(label) + "T00:00:00");
                      return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
                    }}
                  />
                  <Legend formatter={(v) => v === "eligible" ? "Eligible" : "Ineligible"} wrapperStyle={{ fontSize: 12, color: "#94a3b8", paddingTop: 8 }} />
                  <Bar dataKey="eligible" stackId="a" fill="#3b82f6" cursor="pointer"
                    onClick={(_: unknown, index: number) => { const row = originationsData[index]; if (row) openOrigDrilldown(row.date, "eligible"); }} />
                  <Bar dataKey="ineligible" stackId="a" fill="#f59e0b" cursor="pointer" radius={[3, 3, 0, 0]}
                    onClick={(_: unknown, index: number) => { const row = originationsData[index]; if (row) openOrigDrilldown(row.date, "ineligible"); }} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </>
      )}

      {/* ── Error ── */}
      {fetchError && <ErrorBanner message={`Analytics failed: ${fetchError}`} onRetry={handleRun} />}

      {/* ── Loading ── */}
      {isLoading && (
        <div className="flex items-center justify-center py-24">
          <Spinner />
          <span className="ml-3 text-slate-400 text-sm">Querying PPR snapshot…</span>
        </div>
      )}

      {/* ── Prompt ── */}
      {!hasRun && !isLoading && (
        <p className="text-center py-12 text-slate-500 text-sm">
          Select a snapshot date and click <span className="text-slate-300 font-medium">Run Analytics</span> to view pool distributions.
        </p>
      )}

      {/* ── View mode tabs ── */}
      {snap1 && !isLoading && (
        <div className="flex gap-1">
          {(["count", "pct", "rv", "bb"] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                viewMode === mode
                  ? "bg-slate-700 text-white"
                  : "text-slate-400 hover:bg-slate-800 hover:text-white"
              }`}
            >
              {mode === "count" ? "By Agreements" : mode === "pct" ? "% OPB" : mode === "rv" ? "% RV" : "Borrowing Base"}
            </button>
          ))}
        </div>
      )}

      {/* ── Results ── */}
      {snap1 && !isLoading && (
        <>
          {/* ── KPI summary ── */}
          <div className="space-y-4 pt-2">
            <SnapshotKPIs snap={snap1} label={snap2 ? label1 : "Latest Snapshot"} viewMode={viewMode} />
            {snap2 && <SnapshotKPIs snap={snap2} label={label2} viewMode={viewMode} />}
          </div>

          {/* ════════════════════════════════════════════════════════
              SECTION 1: Credit Quality
          ════════════════════════════════════════════════════════ */}
          <SectionHeader title="Credit Quality" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartCard title="TransUnion Score Distribution" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.tuScoreBands}
                bands2={snap2?.tuScoreBands}
                label1={label1} label2={label2}
                pctTotal1={opbTotal1} pctTotal2={opbTotal2} pctValueKey={pctValueKey} valueKey={bbValueKey}
                height={220}
                onBarClick={openDrilldown("tu_score")}
              />
            </ChartCard>
            <ChartCard title="Raylo Score Distribution" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.rayloScoreBands}
                bands2={snap2?.rayloScoreBands}
                label1={label1} label2={label2}
                pctTotal1={opbTotal1} pctTotal2={opbTotal2} pctValueKey={pctValueKey} valueKey={bbValueKey}
                height={220}
                onBarClick={openDrilldown("raylo_score")}
              />
            </ChartCard>
            {viewMode === "count" && <>
              <ChartCard title="TransUnion Score (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
                <DistChart
                  bands1={snap1.tuScoreBands}
                  bands2={snap2?.tuScoreBands}
                  label1={label1} label2={label2}
                  valueKey="balance"
                  height={220}
                  onBarClick={openDrilldown("tu_score")}
                />
              </ChartCard>
              <ChartCard title="Raylo Score (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
                <DistChart
                  bands1={snap1.rayloScoreBands}
                  bands2={snap2?.rayloScoreBands}
                  label1={label1} label2={label2}
                  valueKey="balance"
                  height={220}
                  onBarClick={openDrilldown("raylo_score")}
                />
              </ChartCard>
            </>}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartCard title="Arrears Buckets" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.arrearsBuckets}
                bands2={snap2?.arrearsBuckets}
                label1={label1} label2={label2}
                colorFn={!snap2 ? arrearsColor : undefined}
                pctTotal1={opbTotal1} pctTotal2={opbTotal2} pctValueKey={pctValueKey} valueKey={bbValueKey}
                height={220}
                onBarClick={openDrilldown("arrears")}
              />
            </ChartCard>
            {viewMode === "count" && (
              <ChartCard title="Arrears (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
                <DistChart
                  bands1={snap1.arrearsBuckets}
                  bands2={snap2?.arrearsBuckets}
                  label1={label1} label2={label2}
                  colorFn={!snap2 ? arrearsColor : undefined}
                  valueKey="balance"
                  height={220}
                  onBarClick={openDrilldown("arrears")}
                />
              </ChartCard>
            )}
          </div>

          {/* ════════════════════════════════════════════════════════
              SECTION 2: Pool Eligibility
          ════════════════════════════════════════════════════════ */}
          <SectionHeader title="Pool Eligibility" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <ChartCard title="Eligible vs Ineligible" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.eligibilitySplit}
                bands2={snap2?.eligibilitySplit}
                label1={label1} label2={label2}
                colorFn={!snap2 ? eligColor : undefined}
                pctTotal1={opbTotal1} pctTotal2={opbTotal2} pctValueKey={pctValueKey} valueKey={bbValueKey}
                height={220}
                onBarClick={openDrilldown("eligibility")}
              />
            </ChartCard>
            <ChartCard title="Consumer vs SME" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.businessSplit}
                bands2={snap2?.businessSplit}
                label1={label1} label2={label2}
                pctTotal1={opbTotal1} pctTotal2={opbTotal2} pctValueKey={pctValueKey} valueKey={bbValueKey}
                height={220}
                onBarClick={openDrilldown("business")}
              />
            </ChartCard>
            <ChartCard title="SME – Structure" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.businessSplit.filter((b) => b.band.startsWith("SME"))}
                bands2={snap2?.businessSplit.filter((b) => b.band.startsWith("SME"))}
                label1={label1} label2={label2}
                pctTotal1={opbTotal1} pctTotal2={opbTotal2} pctValueKey={pctValueKey} valueKey={bbValueKey}
                height={220}
                onBarClick={openDrilldown("business")}
              />
            </ChartCard>
            {viewMode === "count" && <>
              <ChartCard title="Eligible vs Ineligible (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
                <DistChart
                  bands1={snap1.eligibilitySplit}
                  bands2={snap2?.eligibilitySplit}
                  label1={label1} label2={label2}
                  colorFn={!snap2 ? eligColor : undefined}
                  valueKey="balance"
                  height={220}
                  onBarClick={openDrilldown("eligibility")}
                />
              </ChartCard>
              <ChartCard title="Consumer vs SME (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
                <DistChart
                  bands1={snap1.businessSplit}
                  bands2={snap2?.businessSplit}
                  label1={label1} label2={label2}
                  valueKey="balance"
                  height={220}
                  onBarClick={openDrilldown("business")}
                />
              </ChartCard>
              <ChartCard title="SME – Structure (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
                <DistChart
                  bands1={snap1.businessSplit.filter((b) => b.band.startsWith("SME"))}
                  bands2={snap2?.businessSplit.filter((b) => b.band.startsWith("SME"))}
                  label1={label1} label2={label2}
                  valueKey="balance"
                  height={220}
                  onBarClick={openDrilldown("business")}
                />
              </ChartCard>
            </>}
          </div>
          <ChartCard title={isPct ? "Ineligibility Reasons (% of Book OPB)" : isRv ? "Ineligibility Reasons (% of Book RV)" : "Ineligibility Reasons (Agreement Count)"} onExportPPR={exportFullPPR(snap1.snapDate)}>
            <DistChart
              bands1={snap1.ineligibleReasons}
              bands2={snap2?.ineligibleReasons}
              label1={label1} label2={label2}
              layout="vertical"
              height={ineligHeight}
              colorFn={!snap2 ? () => C_AMBER : undefined}
              pctTotal1={opbBookTotal1} pctTotal2={opbBookTotal2} pctValueKey={pctValueKey} valueKey={bbValueKey}
              onBarClick={openDrilldown("inelig_reason")}
            />
          </ChartCard>
          {viewMode === "count" && (
            <ChartCard title="Ineligibility Reasons (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.ineligibleReasons}
                bands2={snap2?.ineligibleReasons}
                label1={label1} label2={label2}
                layout="vertical"
                height={ineligHeight}
                colorFn={!snap2 ? () => C_AMBER : undefined}
                valueKey="balance"
                onBarClick={openDrilldown("inelig_reason")}
              />
            </ChartCard>
          )}

          {/* ════════════════════════════════════════════════════════
              SECTION 3: Concentration
          ════════════════════════════════════════════════════════ */}
          <SectionHeader title="Concentration" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartCard title="Asset Category" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.assetCategories}
                bands2={snap2?.assetCategories}
                label1={label1} label2={label2}
                pctTotal1={opbTotal1} pctTotal2={opbTotal2} pctValueKey={pctValueKey} valueKey={bbValueKey}
                height={220}
                onBarClick={openDrilldown("asset_category")}
              />
            </ChartCard>
            {viewMode === "count" && (
              <ChartCard title="Asset Category (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
                <DistChart
                  bands1={snap1.assetCategories}
                  bands2={snap2?.assetCategories}
                  label1={label1} label2={label2}
                  valueKey="balance"
                  height={220}
                  onBarClick={openDrilldown("asset_category")}
                />
              </ChartCard>
            )}
          </div>
          <ChartCard title="Manufacturer Concentration" onExportPPR={exportFullPPR(snap1.snapDate)}>
            <DistChart
              bands1={snap1.manufacturers}
              bands2={snap2?.manufacturers}
              label1={label1} label2={label2}
              layout="vertical"
              height={mfrHeight}
              pctTotal1={opbTotal1} pctTotal2={opbTotal2} valueKey={bbValueKey}
              onBarClick={openDrilldown("manufacturer")}
            />
          </ChartCard>
          {viewMode === "count" && (
            <ChartCard title="Manufacturer (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.manufacturers}
                bands2={snap2?.manufacturers}
                label1={label1} label2={label2}
                layout="vertical"
                height={mfrHeight}
                valueKey="balance"
                onBarClick={openDrilldown("manufacturer")}
              />
            </ChartCard>
          )}

          {/* ════════════════════════════════════════════════════════
              SECTION 4: Loan Characteristics
          ════════════════════════════════════════════════════════ */}
          <SectionHeader title="Loan Characteristics" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartCard title="Original Term Distribution" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.termDistribution}
                bands2={snap2?.termDistribution}
                label1={label1} label2={label2}
                pctTotal1={opbTotal1} pctTotal2={opbTotal2} pctValueKey={pctValueKey} valueKey={bbValueKey}
                height={220}
                onBarClick={openDrilldown("term")}
              />
            </ChartCard>
            <ChartCard title="Seasoning" onExportPPR={exportFullPPR(snap1.snapDate)}>
              <DistChart
                bands1={snap1.seasoningBuckets}
                bands2={snap2?.seasoningBuckets}
                label1={label1} label2={label2}
                pctTotal1={opbTotal1} pctTotal2={opbTotal2} pctValueKey={pctValueKey} valueKey={bbValueKey}
                height={220}
                onBarClick={openDrilldown("seasoning")}
              />
            </ChartCard>
            {viewMode === "count" && <>
              <ChartCard title="Original Term (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
                <DistChart
                  bands1={snap1.termDistribution}
                  bands2={snap2?.termDistribution}
                  label1={label1} label2={label2}
                  valueKey="balance"
                  height={220}
                  onBarClick={openDrilldown("term")}
                />
              </ChartCard>
              <ChartCard title="Seasoning (OPB)" onExportPPR={exportFullPPR(snap1.snapDate)}>
                <DistChart
                  bands1={snap1.seasoningBuckets}
                  bands2={snap2?.seasoningBuckets}
                  label1={label1} label2={label2}
                  valueKey="balance"
                  height={220}
                  onBarClick={openDrilldown("seasoning")}
                />
              </ChartCard>
            </>}
          </div>
        </>
      )}

      {/* ── Analytics Drilldown Modal ── */}
      {drilldown && (
        <AnalyticsDrilldownModal
          chartTitle={drilldown.chartTitle}
          band={drilldown.band}
          snapDate={drilldown.snapDate}
          rows={drilldownRows}
          totalCount={drilldownTotal}
          isLoading={drilldownLoading}
          fetchError={drilldownError}
          exportParams={buildExportParams(drilldown.snapDate, drilldown.chart, drilldown.band)}
          onClose={() => setDrilldown(null)}
          onRetry={() => openDrilldown(drilldown.chart)(drilldown.band, drilldown.dateKey)}
        />
      )}

      {/* ── Originations Drilldown Modal ── */}
      {origDrilldown && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setOrigDrilldown(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-xl shadow-2xl w-full max-w-5xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Originations — {(() => { const d = new Date(origDrilldown.date + "T00:00:00"); return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); })()}
                </h2>
                <div className="flex gap-1 mt-1.5">
                  {(["eligible", "ineligible", "all"] as const).map((e) => (
                    <button
                      key={e}
                      onClick={() => openOrigDrilldown(origDrilldown.date, e)}
                      className={`px-2.5 py-0.5 rounded text-xs font-medium transition-colors ${
                        origDrilldown.eligibility === e
                          ? e === "eligible" ? "bg-blue-600 text-white" : e === "ineligible" ? "bg-amber-600 text-white" : "bg-slate-600 text-white"
                          : "bg-slate-800 text-slate-400 hover:text-white"
                      }`}
                    >
                      {e === "eligible" ? "Eligible" : e === "ineligible" ? "Ineligible" : "All"}
                    </button>
                  ))}
                </div>
              </div>
              <button onClick={() => setOrigDrilldown(null)} className="text-slate-400 hover:text-white text-xl leading-none">✕</button>
            </div>
            <div className="overflow-auto flex-1">
              {origDrilldownLoading ? (
                <div className="flex items-center justify-center h-40"><Spinner /></div>
              ) : origDrilldownError ? (
                <div className="p-6 text-red-400 text-sm">{origDrilldownError}</div>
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
                      <th className="px-3 py-2">Eligible</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {origDrilldownRows.map((r) => (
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
                        <td className="px-3 py-1.5">
                          <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${r.eligible_receivable_flag ? "bg-green-900/50 text-green-400" : "bg-amber-900/50 text-amber-400"}`}>
                            {r.eligible_receivable_flag ? "Yes" : "No"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-700 text-xs text-slate-400 flex items-center justify-between">
              <span>{origDrilldownRows.length} agreements{origDrilldownRows.length === 500 ? " (limit 500)" : ""}</span>
              {origDrilldown && (() => {
                const p = new URLSearchParams({ date: date1, agreementDate: origDrilldown.date, eligibility: origDrilldown.eligibility, book, format: "csv" });
                if (funder !== "all") p.set("funder", funder);
                if (bizTypesKey && bizTypesKey.split(",").length < 3) p.set("bizTypes", bizTypesKey);
                if (deviceType !== "all") p.set("deviceType", deviceType);
                return (
                  <a href={`/api/analytics-originations?${p.toString()}`} download className="text-xs px-2 py-1 font-medium text-white bg-blue-700 rounded hover:bg-blue-600 transition-colors">
                    Export CSV
                  </a>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
