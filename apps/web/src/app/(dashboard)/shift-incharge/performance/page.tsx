import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { PerformanceReportPage } from "@/components/performance/performance-report-page";

export default function ShiftInchargePerformancePage() {
  return (
    <Suspense fallback={<LoadingState message="Loading performance…" />}>
      <PerformanceReportPage title="Performance" filterMode="local" />
    </Suspense>
  );
}
