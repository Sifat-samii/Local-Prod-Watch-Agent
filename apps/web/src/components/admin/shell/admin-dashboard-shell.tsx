import { AdminNavigation } from "@/components/admin/shell/admin-navigation";
import type { AdminNavGroup } from "@/lib/navigation";
import type { SessionUser } from "@/lib/session-types";

/**
 * Server-rendered Admin shell. Only AdminNavigation hydrates; page content and
 * page-owned data stay outside the client navigation island.
 */
export function AdminDashboardShell({
  user,
  groups,
  children,
}: {
  user: SessionUser;
  groups: readonly AdminNavGroup[];
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-background">
      <AdminNavigation user={user} groups={groups} />
      <main
        id="admin-main-content"
        tabIndex={-1}
        className="min-w-0 lg:ml-[4.75rem] xl:ml-64"
      >
        <div className="w-full p-4 lg:p-6">{children}</div>
      </main>
    </div>
  );
}
