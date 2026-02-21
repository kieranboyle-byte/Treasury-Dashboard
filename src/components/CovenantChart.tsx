"use client";

import { CovenantDef, CovenantStatus } from "@/types";
import StatusBadge from "./StatusBadge";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
} from "recharts";
import { formatDateTick } from "@/lib/formatters";

interface CovenantChartProps {
  covenant: CovenantDef;
  data: { date: string; value: number }[];
  status: CovenantStatus;
}

export default function CovenantChart({
  covenant,
  data,
  status,
}: CovenantChartProps) {
  if (data.length === 0) return null;

  const values = data.map((d) => d.value);
  const dataMin = values.reduce((a, b) => Math.min(a, b), Infinity);
  const dataMax = values.reduce((a, b) => Math.max(a, b), -Infinity);
  const yMin = Math.floor(Math.min(dataMin, covenant.threshold) - 2);
  const yMax = Math.ceil(Math.max(dataMax, covenant.threshold) + 2);

  return (
    <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-slate-100">
          {covenant.code} — {covenant.name}
        </h3>
        <StatusBadge status={status} />
      </div>
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data} margin={{ top: 5, right: 10, bottom: 5, left: 10 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
          <XAxis
            dataKey="date"
            tickFormatter={formatDateTick}
            tick={{ fontSize: 10, fill: "#94a3b8" }}
            stroke="#334155"
          />
          <YAxis
            tick={{ fontSize: 10, fill: "#94a3b8" }}
            tickFormatter={(v: number) => `${v}%`}
            stroke="#334155"
            domain={[yMin, yMax]}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#1e293b",
              border: "1px solid #334155",
              borderRadius: "0.375rem",
              color: "#e2e8f0",
            }}
            labelStyle={{ color: "#94a3b8" }}
            formatter={(v: unknown) => [`${Number(v).toFixed(2)}%`, "Actual"]}
            labelFormatter={(d: unknown) =>
              new Date(String(d)).toLocaleDateString("en-GB", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })
            }
          />
          <ReferenceLine
            y={covenant.threshold}
            stroke="#f87171"
            strokeDasharray="4 4"
            label={{
              value: `Max ${covenant.threshold}%`,
              position: "right",
              fontSize: 10,
              fill: "#f87171",
            }}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke="#60a5fa"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 3 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
