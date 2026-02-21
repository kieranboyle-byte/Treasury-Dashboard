"use client";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  formatColumnName,
  getLineSeverity,
  getBadgeSeverity,
  SEVERITY_COLORS,
  BADGE_STYLES,
} from "@/lib/data-quality";
import { formatDateTick } from "@/lib/formatters";

interface DataQualityChartProps {
  columnName: string;
  data: { date: string; value: number }[];
  latestValue: number;
  category: string;
}

interface ChartPoint {
  date: string;
  value: number;
  delta: number | null;
}

function CustomTooltip({
  active,
  payload,
  label,
  testName,
}: {
  active?: boolean;
  payload?: { payload: ChartPoint }[];
  label?: string;
  testName: string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  const point = payload[0].payload;
  const formattedDate = new Date(String(label)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div
      style={{
        backgroundColor: "#1e293b",
        border: "1px solid #334155",
        borderRadius: "0.375rem",
        padding: "8px 12px",
        fontSize: "12px",
      }}
    >
      <p style={{ color: "#94a3b8", marginBottom: 4 }}>{formattedDate}</p>
      <p style={{ color: "#e2e8f0" }}>
        <strong>{testName}</strong>
      </p>
      <p style={{ color: "#e2e8f0" }}>
        Failures: {point.value.toLocaleString()}
      </p>
      {point.delta !== null && (
        <p
          style={{
            color:
              point.delta > 0
                ? "#f87171"
                : point.delta < 0
                ? "#4ade80"
                : "#94a3b8",
          }}
        >
          24h: {point.delta > 0 ? "+" : ""}
          {point.delta.toLocaleString()}
        </p>
      )}
    </div>
  );
}

export default function DataQualityChart({
  columnName,
  data,
  latestValue,
  category,
}: DataQualityChartProps) {
  const lineSeverity = getLineSeverity(latestValue);
  const badgeSeverity = getBadgeSeverity(latestValue);
  const lineColor = SEVERITY_COLORS[lineSeverity];
  const badgeStyle = BADGE_STYLES[badgeSeverity];

  // Enrich data with day-on-day delta
  const chartData: ChartPoint[] = data.map((d, i) => ({
    date: d.date,
    value: d.value,
    delta: i > 0 ? d.value - data[i - 1].value : null,
  }));

  const values = data.map((d) => d.value);
  const yMax = values.reduce((a, b) => Math.max(a, b), 1);
  const testName = formatColumnName(columnName);

  return (
    <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm p-4">
      <div className="flex items-center justify-between mb-1">
        <h3 className="text-sm font-bold text-slate-100 truncate mr-2">
          {testName}
        </h3>
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${badgeStyle}`}
        >
          {latestValue.toLocaleString()}
        </span>
      </div>
      <p className="text-xs text-slate-500 mb-3">{category}</p>
      <ResponsiveContainer width="100%" height={200}>
        <LineChart
          data={chartData}
          margin={{ top: 5, right: 10, bottom: 5, left: 10 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
          <XAxis
            dataKey="date"
            tickFormatter={formatDateTick}
            tick={{ fontSize: 10, fill: "#94a3b8" }}
            stroke="#334155"
          />
          <YAxis
            tick={{ fontSize: 10, fill: "#94a3b8" }}
            stroke="#334155"
            domain={[0, yMax]}
            allowDecimals={false}
          />
          <Tooltip
            content={<CustomTooltip testName={testName} />}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke={lineColor}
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
