import { AdminDashboardShell } from "@/components/admin/shell/admin-dashboard-shell";
import { DashboardNav } from "@/components/dashboard-nav";
import { EmployeeDashboardShell } from "@/components/employee/employee-dashboard-shell";
import {
  getAccountsNavLinks,
  getAdminNavigationGroups,
  getShiftInchargeNavLinks,
} from "@/lib/navigation";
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

  if (user.role === "employee") {
    return <EmployeeDashboardShell user={user}>{children}</EmployeeDashboardShell>;
  }

  const links = user.role === "accounts" ? getAccountsNavLinks() : getShiftInchargeNavLinks();

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <DashboardNav user={user} links={links} />
      <main className="flex-1 overflow-auto">
        <div className="w-full p-4 lg:p-6">{children}</div>
      </main>
    </div>
  );
}
