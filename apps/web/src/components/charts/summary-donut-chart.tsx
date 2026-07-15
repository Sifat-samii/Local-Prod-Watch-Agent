"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

export type DonutSlice = {
  key: string;
  label: string;
  count: number;
  color?: string;
};

const DEFAULT_PALETTE = [
  "#2563eb",
  "#059669",
  "#d97706",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
];

export function SummaryDonutChart({
  data,
  centerLabel = "total",
  emptyMessage = "No data in this window",
  valueUnit = "people",
}: {
  data: DonutSlice[];
  centerLabel?: string;
  emptyMessage?: string;
  valueUnit?: string;
}) {
  const total = data.reduce((sum, row) => sum + row.count, 0);

  if (total === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center text-sm text-muted-foreground">
        {emptyMessage}
      </div>
    );
  }

  const chartData = data
    .filter((row) => row.count > 0)
    .map((row, index) => ({
      name: row.label,
      value: row.count,
      fill: row.color ?? DEFAULT_PALETTE[index % DEFAULT_PALETTE.length],
    }));

  return (
    <div className="relative h-[240px]">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={chartData}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={58}
            outerRadius={88}
            paddingAngle={2}
          >
            {chartData.map((row) => (
              <Cell key={row.name} fill={row.fill} />
            ))}
          </Pie>
          <Tooltip
            formatter={(value: number, name: string) => [`${value} ${valueUnit}`, name]}
            contentStyle={{
              background: "var(--card, #fff)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              fontSize: 12,
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-semibold tabular-nums">{total}</span>
        <span className="text-[11px] text-muted-foreground">{centerLabel}</span>
      </div>
    </div>
  );
}
