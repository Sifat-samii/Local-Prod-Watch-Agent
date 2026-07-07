import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { AgentStatusBadge } from "@/components/admin/agent-status-badge";
import AdminOverviewContent from "./overview-content";

export default function AdminOverviewPage() {
  return (
    <div className="space-y-4">
      <AgentStatusBadge />
      <Suspense fallback={<LoadingState message="Loading command center…" />}>
        <AdminOverviewContent />
      </Suspense>
    </div>
  );
}
