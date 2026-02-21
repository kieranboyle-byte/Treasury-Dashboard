"use client";

import type { ForecastResult, BacktestResult } from "@/types";
import { formatCurrencyCompact } from "@/lib/formatters";

function formatPercentOneDecimal(v: number): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(1)}%`;
}

function KPICard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg p-4">
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
        {label}
      </p>
      <p className="text-2xl font-bold text-slate-100 mt-1">{value}</p>
    </div>
  );
}

interface ForecastKPIGridProps {
  forecast: ForecastResult;
  backtest: BacktestResult | null;
}

export default function ForecastKPIGrid({
  forecast,
  backtest,
}: ForecastKPIGridProps) {
  const { actual, forecast: fc } = forecast;

  // Row 1: BBL values
  const bblToday =
    actual.length > 0 ? actual[actual.length - 1].bbl : 0;
  const p50_30 = fc.length >= 30 ? fc[29].p50 : fc.length > 0 ? fc[fc.length - 1].p50 : 0;
  const p50_60 = fc.length >= 60 ? fc[59].p50 : fc.length > 0 ? fc[fc.length - 1].p50 : 0;
  const p50_90 = fc.length >= 90 ? fc[89].p50 : fc.length > 0 ? fc[fc.length - 1].p50 : 0;

  const metrics = backtest?.metrics ?? null;

  return (
    <div className="space-y-4">
      {/* Row 1: BBL headline figures */}
      <div className="grid grid-cols-4 gap-4">
        <KPICard label="BBL Today" value={formatCurrencyCompact(bblToday)} />
        <KPICard label="30d Forecast" value={formatCurrencyCompact(p50_30)} />
        <KPICard label="60d Forecast" value={formatCurrencyCompact(p50_60)} />
        <KPICard label="90d Forecast" value={formatCurrencyCompact(p50_90)} />
      </div>

      {/* Row 2: Backtest metrics (only if available) */}
      {metrics && (
        <div className="grid grid-cols-5 gap-4">
          <KPICard label="MAE" value={formatCurrencyCompact(metrics.mae)} />
          <KPICard label="MAPE" value={formatPercentOneDecimal(metrics.mape)} />
          <KPICard
            label="Dir. Accuracy"
            value={formatPercentOneDecimal(metrics.directionalAccuracy * 100)}
          />
          <KPICard
            label="P10/P90 Coverage"
            value={formatPercentOneDecimal(metrics.coverageP10P90 * 100)}
          />
          <KPICard
            label="Biggest Miss"
            value={
              metrics.biggestMiss
                ? formatCurrencyCompact(metrics.biggestMiss.amount)
                : "N/A"
            }
          />
        </div>
      )}

    </div>
  );
}
