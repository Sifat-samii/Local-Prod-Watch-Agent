import { DashboardNav } from "@/components/dashboard-nav";
import { AdminDashboardShell } from "@/components/admin/shell/admin-dashboard-shell";
import { getAdminNavigationGroups, getShiftInchargeNavLinks } from "@/lib/navigation";
import type { SessionUser } from "@/lib/session-types";

export function DashboardShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  if (user.role === "admin") {
    return (
      <AdminDashboardShell user={user} groups={getAdminNavigationGroups(user.role)}>
        {children}
      </AdminDashboardShell>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <DashboardNav user={user} links={getShiftInchargeNavLinks()} />
      <main className="flex-1 overflow-auto">
        <div className="w-full p-4 lg:p-6">{children}</div>
      </main>
    </div>
  );
}

