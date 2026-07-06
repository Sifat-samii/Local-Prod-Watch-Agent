import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { PerformanceReportPage } from "@/components/performance/performance-report-page";

export default function AdminPerformancePage() {
  return (
    <Suspense fallback={<LoadingState message="Loading shift performance…" />}>
      <PerformanceReportPage title="Shift Performance" filterMode="url" useCharts />
    </Suspense>
  );
}
