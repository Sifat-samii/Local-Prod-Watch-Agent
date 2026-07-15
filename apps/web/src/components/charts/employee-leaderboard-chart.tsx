"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type LeaderboardRow = {
  id: string;
  name: string;
  value: number;
  subtitle?: string | null;
};

export function EmployeeLeaderboardChart({
  data,
  valueLabel = "Submissions",
  height = 240,
  emptyMessage = "No employee activity in this window",
}: {
  data: LeaderboardRow[];
  valueLabel?: string;
  height?: number;
  emptyMessage?: string;
}) {
  if (data.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-sm text-muted-foreground"
        style={{ height }}
      >
        {emptyMessage}
      </div>
    );
  }

  const chartData = data.map((row) => ({
    name: row.name.length > 18 ? `${row.name.slice(0, 16)}…` : row.name,
    fullName: row.name,
    value: row.value,
    subtitle: row.subtitle,
  }));

  const chartHeight = Math.max(height, data.length * 28 + 40);

  return (
    <ResponsiveContainer width="100%" height={chartHeight}>
      <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.5} horizontal={false} />
        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
        <YAxis
          type="category"
          dataKey="name"
          width={96}
          tick={{ fontSize: 11, fill: "var(--muted-foreground, #64748b)" }}
        />
        <Tooltip
          formatter={(value: number) => [value, valueLabel]}
          labelFormatter={(_, payload) => {
            const row = payload?.[0]?.payload as { fullName?: string; subtitle?: string } | undefined;
            if (!row) return "";
            return row.subtitle ? `${row.fullName} · ${row.subtitle}` : row.fullName ?? "";
          }}
          contentStyle={{
            background: "var(--card, #fff)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            fontSize: 12,
          }}
        />
        <Bar dataKey="value" fill="#2563eb" radius={[0, 4, 4, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ClientVolumeBarChart({
  data,
  height = 420,
}: {
  data: LeaderboardRow[];
  height?: number;
}) {
  return (
    <EmployeeLeaderboardChart
      data={data}
      valueLabel="Files in window"
      height={height}
      emptyMessage="No client file volume in this window"
    />
  );
}

export function ClientPerformanceBarChart({
  data,
  height = 420,
}: {
  data: LeaderboardRow[];
  height?: number;
}) {
  return (
    <EmployeeLeaderboardChart
      data={data}
      valueLabel="Achievement %"
      height={height}
      emptyMessage="No clients with enough timed submissions (min 3) in this window"
    />
  );
}
