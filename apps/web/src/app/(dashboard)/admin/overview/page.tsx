import { Suspense } from "react";
import { AgentStatusBadge } from "@/components/admin/agent-status-badge";
import { AdminCommandCenterSkeleton } from "@/components/admin/admin-command-center-skeleton";
import { AdminPageShell } from "@/components/admin/shell/admin-page-shell";
import AdminOverviewContent from "./overview-content";

export default function AdminOverviewPage() {
  return (
    <AdminPageShell>
      <AgentStatusBadge />
      <Suspense fallback={<AdminCommandCenterSkeleton />}>
        <AdminOverviewContent />
      </Suspense>
    </AdminPageShell>
  );
}
