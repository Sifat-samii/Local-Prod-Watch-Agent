import { AdminKpiCard } from "@/components/admin/admin-kpi-card";

export function AdminCommandCenterSkeleton() {
  return (
    <div className="space-y-5" aria-label="Loading Command Center">
      <div className="space-y-2">
        <div className="h-7 w-48 animate-pulse rounded bg-muted/40" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-muted/25" />
      </div>
      <div className="h-16 animate-pulse rounded-xl border border-border/60 bg-card/40" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8">
        {Array.from({ length: 8 }, (_, index) => (
          <AdminKpiCard key={index} label="Metric" value="" loading />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="h-72 animate-pulse rounded-xl border border-border/60 bg-card/40" />
        <div className="h-72 animate-pulse rounded-xl border border-border/60 bg-card/40" />
      </div>
    </div>
  );
}

