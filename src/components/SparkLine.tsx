"use client";

import { memo } from "react";
import { LineChart, Line, ReferenceLine, ResponsiveContainer } from "recharts";

interface SparkLineProps {
  data: { date: string; value: number }[];
  threshold: number;
  width?: number;
  height?: number;
}

function SparkLineInner({ data, threshold, width = 120, height = 40 }: SparkLineProps) {
  return (
    <div style={{ width, height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
          <ReferenceLine
            y={threshold}
            stroke="#f87171"
            strokeDasharray="3 3"
            strokeWidth={1}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke="#60a5fa"
            strokeWidth={1.5}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

const SparkLine = memo(SparkLineInner);
export default SparkLine;
