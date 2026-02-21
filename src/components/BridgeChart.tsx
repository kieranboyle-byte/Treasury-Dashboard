"use client";

import { useMemo } from "react";
import { BridgeRow } from "@/types";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";

interface BridgeChartProps {
  waterfallRows: BridgeRow[];
}

interface WaterfallEntry {
  name: string;
  invisible: number;
  visible: number;
  isTotal: boolean;
  rawValue: number;
}

/**
 * Compute the visual baseline for the waterfall Y-axis.
 * We shift the axis down by 4M below the average of Opening/Closing
 * so bars appear to "float" above a sensible floor rather than starting at £0.
 */
const VISUAL_OFFSET = 4_000_000;

function computeBaseline(rows: BridgeRow[]): number {
  const opening = rows.find((r) => r.sort === 1)?.total_bbl ?? 0;
  const closing = rows.find((r) => r.sort === 15)?.total_bbl ?? 0;
  return (opening + closing) / 2 - VISUAL_OFFSET;
}

function buildWaterfallData(rows: BridgeRow[]): { entries: WaterfallEntry[]; baseline: number } {
  const mainRows = rows.filter(
    (r) => !r.line.startsWith("    ") && r.total_bbl !== null
  );

  const baseline = computeBaseline(mainRows);
  const entries: WaterfallEntry[] = [];
  let runningTotal = 0;

  for (const row of mainRows) {
    const val = row.total_bbl ?? 0;
    const isTotal = row.sort === 1 || row.sort === 15;

    if (isTotal) {
      entries.push({
        name: row.sort === 1 ? "Opening" : "Closing",
        invisible: 0,
        visible: val - baseline,
        isTotal: true,
        rawValue: val,
      });
      runningTotal = val;
    } else {
      const invisible = val >= 0 ? runningTotal : runningTotal + val;
      entries.push({
        name: row.line
          .replace(/^\([+-]\)\s*/, "")
          .replace(/^\(-\)\s*/, "")
          .replace(/^\(\+\)\s*/, "")
          .substring(0, 18),
        invisible: Math.max(0, invisible - baseline),
        visible: Math.abs(val),
        isTotal: false,
        rawValue: val,
      });
      runningTotal += val;
    }
  }

  return { entries, baseline };
}

function formatMillions(val: number): string {
  return `£${(val / 1_000_000).toFixed(1)}M`;
}

export default function BridgeChart({ waterfallRows }: BridgeChartProps) {
  const { entries: data, baseline } = useMemo(
    () => buildWaterfallData(waterfallRows),
    [waterfallRows]
  );

  if (data.length === 0) return null;

  const formatAxisLabel = (val: number): string => {
    const actual = val + baseline;
    return `£${(actual / 1_000_000).toFixed(0)}M`;
  };

  return (
    <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm p-4">
      <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wider mb-4">
        Borrowing Base Waterfall
      </h3>
      <ResponsiveContainer width="100%" height={400}>
        <BarChart data={data} margin={{ top: 20, right: 20, bottom: 60, left: 20 }}>
          <XAxis
            dataKey="name"
            tick={{ fontSize: 9, fill: "#94a3b8" }}
            angle={-45}
            textAnchor="end"
            height={80}
            stroke="#334155"
          />
          <YAxis
            tickFormatter={formatAxisLabel}
            tick={{ fontSize: 10, fill: "#94a3b8" }}
            stroke="#334155"
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#1e293b",
              border: "1px solid #334155",
              borderRadius: "0.375rem",
              color: "#e2e8f0",
            }}
            labelStyle={{ color: "#94a3b8" }}
            formatter={(value: unknown, name: unknown, props: { payload?: WaterfallEntry }) => {
              if (name === "invisible") return [null, null];
              const entry = props.payload;
              if (entry) {
                return [formatMillions(Math.abs(entry.rawValue)), entry.isTotal ? "Total" : "Movement"];
              }
              return [formatMillions(Number(value)), "Amount"];
            }}
          />
          <Bar dataKey="invisible" stackId="waterfall" fill="transparent" />
          <Bar dataKey="visible" stackId="waterfall" radius={[2, 2, 0, 0]}>
            {data.map((entry, i) => (
              <Cell
                key={i}
                fill={
                  entry.isTotal
                    ? "#94a3b8"
                    : entry.rawValue >= 0
                    ? "#4ade80"
                    : "#f87171"
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
