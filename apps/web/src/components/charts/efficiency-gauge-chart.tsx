"use client";

import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";

const GAUGE_COLORS = {
  track: "var(--border, #e2e8f0)",
  good: "#059669",
  warn: "#d97706",
  bad: "#dc2626",
};

function gaugeColor(value: number): string {
  if (value >= 90) return GAUGE_COLORS.good;
  if (value >= 70) return GAUGE_COLORS.warn;
  return GAUGE_COLORS.bad;
}

export function EfficiencyGaugeChart({
  value,
  label = "Elapsed efficiency",
  emptyLabel = "No eligible target sample",
}: {
  value: number | null;
  label?: string;
  emptyLabel?: string;
}) {
  if (value == null || !Number.isFinite(value)) {
    return (
      <div className="flex h-[200px] flex-col items-center justify-center text-sm text-muted-foreground">
        {emptyLabel}
      </div>
    );
  }

  const clamped = Math.max(0, Math.min(100, value));
  const data = [
    { name: "value", value: clamped },
    { name: "rest", value: 100 - clamped },
  ];

  return (
    <div className="relative mx-auto h-[200px] w-full max-w-[240px]">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            startAngle={180}
            endAngle={0}
            cx="50%"
            cy="70%"
            innerRadius={58}
            outerRadius={88}
            stroke="none"
            isAnimationActive={false}
          >
            <Cell fill={gaugeColor(clamped)} />
            <Cell fill={GAUGE_COLORS.track} />
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-x-0 bottom-6 flex flex-col items-center">
        <span className="text-2xl font-semibold tabular-nums">{clamped}%</span>
        <span className="text-[11px] text-muted-foreground">{label}</span>
      </div>
    </div>
  );
}
