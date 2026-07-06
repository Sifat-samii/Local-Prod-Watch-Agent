import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { PerformanceReportPage } from "@/components/performance/performance-report-page";

export default function ShiftInchargeHourlyPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading performance report…" />}>
      <PerformanceReportPage title="Performance Report" filterMode="local" />
    </Suspense>
  );
}
