import { Suspense } from "react";
import { AgentStatusBadge } from "@/components/admin/agent-status-badge";
import { AdminPageShell } from "@/components/admin/shell/admin-page-shell";
import { LoadingState } from "@/components/ui";
import AdminOverviewContent from "../overview/overview-content";

export default function AdminShiftDashboardPage() {
  return (
    <AdminPageShell>
      <AgentStatusBadge />
      <Suspense fallback={<LoadingState message="Loading shift control room…" />}>
        <AdminOverviewContent variant="shift" />
      </Suspense>
    </AdminPageShell>
  );
}
