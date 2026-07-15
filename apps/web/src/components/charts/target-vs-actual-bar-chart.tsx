"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export function TargetVsActualBarChart({
  earnedStandardMinutes,
  elapsedMinutes,
}: {
  earnedStandardMinutes: number;
  elapsedMinutes: number;
}) {
  if (earnedStandardMinutes <= 0 && elapsedMinutes <= 0) {
    return (
      <div className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">
        No target-timed submissions in this window
      </div>
    );
  }

  const data = [
    {
      name: "Minutes",
      target: Math.round(earnedStandardMinutes),
      actual: Math.round(elapsedMinutes),
    },
  ];

  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.5} vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
        <Tooltip
          formatter={(value: number, name: string) => [
            `${value} min`,
            name === "target" ? "Target (earned standard)" : "Actual (elapsed)",
          ]}
          contentStyle={{
            background: "var(--card, #fff)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            fontSize: 12,
          }}
        />
        <Legend
          formatter={(value) =>
            value === "target" ? "Target minutes" : "Actual minutes"
          }
        />
        <Bar dataKey="target" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={48} />
        <Bar dataKey="actual" fill="#0d9488" radius={[4, 4, 0, 0]} maxBarSize={48} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function TargetMetMissedBarChart({
  achievedFiles,
  missedFiles,
}: {
  achievedFiles: number;
  missedFiles: number;
}) {
  if (achievedFiles <= 0 && missedFiles <= 0) {
    return (
      <div className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">
        No eligible target sample
      </div>
    );
  }

  const data = [
    { name: "Met target", count: achievedFiles, fill: "#059669" },
    { name: "Missed target", count: missedFiles, fill: "#dc2626" },
  ];

  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.5} vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
        <Tooltip
          formatter={(value: number) => [`${value} files`, "Count"]}
          contentStyle={{
            background: "var(--card, #fff)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            fontSize: 12,
          }}
        />
        <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={56}>
          {data.map((row) => (
            <Cell key={row.name} fill={row.fill} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
