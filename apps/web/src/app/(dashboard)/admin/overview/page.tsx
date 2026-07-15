import { Suspense } from "react";
import { AdminCommandCenterSkeleton } from "@/components/admin/admin-command-center-skeleton";
import { AdminPageShell } from "@/components/admin/shell/admin-page-shell";
import AdminOverviewContent from "./overview-content";

export default function AdminOverviewPage() {
  return (
    <AdminPageShell>
      <Suspense fallback={<AdminCommandCenterSkeleton />}>
        <AdminOverviewContent />
      </Suspense>
    </AdminPageShell>
  );
}
