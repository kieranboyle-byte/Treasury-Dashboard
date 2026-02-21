"use client";

import { useState, useCallback } from "react";
import { computeThresholdProbabilities } from "@/lib/forecast";
import type { ForecastPoint } from "@/types";
import { formatCurrencyCompact } from "@/lib/formatters";

interface ThresholdAnalysisProps {
  forecast: ForecastPoint[];
  onThresholdChange?: (threshold: number | null) => void;
}

function probColorClass(prob: number): string {
  if (prob < 0.05) return "text-green-400 border-green-500/30 bg-green-500/10";
  if (prob <= 0.2) return "text-amber-400 border-amber-500/30 bg-amber-500/10";
  return "text-red-400 border-red-500/30 bg-red-500/10";
}

const HORIZON_LABELS = ["30-day", "60-day", "90-day"];

export default function ThresholdAnalysis({
  forecast,
  onThresholdChange,
}: ThresholdAnalysisProps) {
  const [threshold, setThreshold] = useState<number>(80_000_000);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = Number(e.target.value);
      if (!Number.isNaN(val)) {
        setThreshold(val);
        onThresholdChange?.(val);
      }
    },
    [onThresholdChange]
  );

  const probabilities = computeThresholdProbabilities(forecast, threshold, [
    30, 60, 90,
  ]);

  return (
    <div className="space-y-4">
      {/* Threshold input */}
      <div className="flex items-center gap-4">
        <label
          htmlFor="bbl-threshold"
          className="text-sm font-semibold text-slate-300 whitespace-nowrap"
        >
          BBL Floor (&pound;)
        </label>
        <input
          id="bbl-threshold"
          type="number"
          value={threshold}
          onChange={handleChange}
          step={1_000_000}
          className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm w-48 tabular-nums"
        />
        <span className="text-sm text-slate-400">
          {formatCurrencyCompact(threshold)}
        </span>
      </div>

      {/* Breach probability cards */}
      <div className="grid grid-cols-3 gap-4">
        {probabilities.map((bp, i) => {
          const colorClass = probColorClass(bp.probability);
          const label = i < HORIZON_LABELS.length ? HORIZON_LABELS[i] : `${bp.horizon}-day`;
          return (
            <div
              key={bp.horizon}
              className={`rounded-lg border p-4 ${colorClass}`}
            >
              <p className="text-xs font-semibold uppercase tracking-wider opacity-80">
                {label}
              </p>
              <p className="text-2xl font-bold mt-1 tabular-nums">
                {(bp.probability * 100).toFixed(1)}%
              </p>
              <p className="text-xs opacity-70 mt-1">
                P(BBL &lt; {formatCurrencyCompact(threshold)})
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
