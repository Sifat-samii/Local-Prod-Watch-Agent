"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type ThroughputPoint = {
  label: string;
  editsStarted: number;
  submittedToQc: number;
  qcCompleted: number;
};

const COLORS = {
  edits: "#2563eb",
  submitted: "#7c3aed",
  completed: "#059669",
};

export function ThroughputLineChart({ data }: { data: ThroughputPoint[] }) {
  if (data.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center text-sm text-muted-foreground">
        No hourly activity in this window
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.6} />
        <XAxis
          dataKey="label"
          tick={{ fontSize: 11, fill: "var(--muted-foreground, #64748b)" }}
          interval="preserveStartEnd"
        />
        <YAxis
          allowDecimals={false}
          tick={{ fontSize: 11, fill: "var(--muted-foreground, #64748b)" }}
          width={32}
        />
        <Tooltip
          contentStyle={{
            background: "var(--card, #fff)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            fontSize: 12,
          }}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Line
          type="monotone"
          dataKey="editsStarted"
          name="Edits started"
          stroke={COLORS.edits}
          strokeWidth={2}
          dot={false}
        />
        <Line
          type="monotone"
          dataKey="submittedToQc"
          name="Submitted to QC"
          stroke={COLORS.submitted}
          strokeWidth={2}
          dot={false}
        />
        <Line
          type="monotone"
          dataKey="qcCompleted"
          name="QC completed"
          stroke={COLORS.completed}
          strokeWidth={2}
          dot={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
