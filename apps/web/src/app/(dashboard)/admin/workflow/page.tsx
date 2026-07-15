import { Suspense } from "react";
import { LiveWorkflowPage } from "@/components/live-workflow/live-workflow-page";
import { LoadingState } from "@/components/ui";

export default function AdminWorkflowPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading live workflow…" />}>
      <LiveWorkflowPage newOrderHref={null} />
    </Suspense>
  );
}
