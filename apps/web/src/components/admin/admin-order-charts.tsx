"use client";

import { AdminChartCard } from "@/components/admin/admin-chart-card";

type CategoryChartInput = {
  status: string;
  registeredAt: string;
  display: { qcProgress: number; finalQcComplete: boolean };
};

type MainOrderChartInput = {
  categories: CategoryChartInput[];
};

type QcBucket = { label: string; count: number };
type AgingBucket = { label: string; count: number };

function buildQcProgressBuckets(mainOrders: MainOrderChartInput[]): QcBucket[] {
  const buckets = [
    { label: "0–25%", count: 0 },
    { label: "26–50%", count: 0 },
    { label: "51–75%", count: 0 },
    { label: "76–99%", count: 0 },
    { label: "100%", count: 0 },
  ];

  for (const main of mainOrders) {
    for (const cat of main.categories) {
      const p = cat.display.qcProgress;
      if (p >= 100) buckets[4]!.count++;
      else if (p >= 76) buckets[3]!.count++;
      else if (p >= 51) buckets[2]!.count++;
      else if (p >= 26) buckets[1]!.count++;
      else buckets[0]!.count++;
    }
  }

  return buckets.filter((b) => b.count > 0);
}

function buildAgingBuckets(mainOrders: MainOrderChartInput[]): AgingBucket[] {
  const now = Date.now();
  const buckets = [
    { label: "< 24h", count: 0 },
    { label: "1–3d", count: 0 },
    { label: "3–7d", count: 0 },
    { label: "> 7d", count: 0 },
  ];

  for (const main of mainOrders) {
    for (const cat of main.categories) {
      if (cat.status === "ready_to_upload" || cat.display.finalQcComplete) continue;
      const ageMs = now - new Date(cat.registeredAt).getTime();
      const hours = ageMs / 3_600_000;
      if (hours < 24) buckets[0]!.count++;
      else if (hours < 72) buckets[1]!.count++;
      else if (hours < 168) buckets[2]!.count++;
      else buckets[3]!.count++;
    }
  }

  return buckets.filter((b) => b.count > 0);
}

function HorizontalBarChart({
  data,
  emptyMessage,
}: {
  data: Array<{ label: string; count: number }>;
  emptyMessage: string;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
        {emptyMessage}
      </div>
    );
  }

  const max = Math.max(...data.map((d) => d.count), 1);

  return (
    <div className="space-y-2.5 py-2">
      {data.map((row) => (
        <div key={row.label} className="grid grid-cols-[72px_1fr_28px] items-center gap-2 text-sm">
          <span className="text-muted-foreground">{row.label}</span>
          <div className="h-2.5 rounded-full bg-muted/40 overflow-hidden">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${(row.count / max) * 100}%` }}
            />
          </div>
          <span className="text-right font-medium tabular-nums">{row.count}</span>
        </div>
      ))}
    </div>
  );
}

export function AdminOrderCharts({ mainOrders }: { mainOrders: MainOrderChartInput[] }) {
  const qcBuckets = buildQcProgressBuckets(mainOrders);
  const agingBuckets = buildAgingBuckets(mainOrders);

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <AdminChartCard title="QC progress distribution" subtitle="Active category orders by completion %">
        <HorizontalBarChart data={qcBuckets} emptyMessage="No category orders to chart" />
      </AdminChartCard>
      <AdminChartCard title="Order aging" subtitle="Open categories by time since registration">
        <HorizontalBarChart data={agingBuckets} emptyMessage="No aging data for open categories" />
      </AdminChartCard>
    </div>
  );
}
