"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DailyOrderVolumePoint } from "@/lib/daily-order-list";

export function AvailableVsRegisteredOrdersChart({
  data,
}: {
  data: DailyOrderVolumePoint[];
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center text-sm text-muted-foreground">
        No order volume in this date range
      </div>
    );
  }

  const chartData = data.map((row) => ({
    ...row,
    label: row.workDate.slice(5), // MM-DD
  }));

  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.5} vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
        <Tooltip
          formatter={(value: number, name: string) => [
            value,
            name === "availableOrders" ? "Available orders" : "Registered orders",
          ]}
          labelFormatter={(_, payload) => {
            const row = payload?.[0]?.payload as DailyOrderVolumePoint | undefined;
            return row?.workDate ?? "";
          }}
          contentStyle={{
            background: "var(--card, #fff)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            fontSize: 12,
          }}
        />
        <Legend
          formatter={(value) =>
            value === "availableOrders" ? "Available (CSV)" : "Registered (system)"
          }
        />
        <Bar
          dataKey="availableOrders"
          fill="#2563eb"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
        <Bar
          dataKey="registeredOrders"
          fill="#0d9488"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
