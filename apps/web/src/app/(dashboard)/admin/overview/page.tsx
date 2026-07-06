import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import AdminOverviewContent from "./overview-content";

export default function AdminOverviewPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading command center…" />}>
      <AdminOverviewContent />
    </Suspense>
  );
}
