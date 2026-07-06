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
}: {
  data: LeaderboardRow[];
  valueLabel?: string;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center text-sm text-muted-foreground">
        No employee activity in this window
      </div>
    );
  }

  const chartData = data.map((row) => ({
    name: row.name.length > 18 ? `${row.name.slice(0, 16)}…` : row.name,
    fullName: row.name,
    value: row.value,
    subtitle: row.subtitle,
  }));

  return (
    <ResponsiveContainer width="100%" height={240}>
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

export function ClientVolumeBarChart({ data }: { data: LeaderboardRow[] }) {
  return (
    <EmployeeLeaderboardChart data={data} valueLabel="Files in window" />
  );
}
