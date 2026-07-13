import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { OperationsWorkspace } from "@/components/admin/operations/operations-workspace";

export default function AdminIssuesPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading quality issues…" />}>
      <OperationsWorkspace mode="issues" />
    </Suspense>
  );
}
