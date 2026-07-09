import { DashboardNav } from "@/components/dashboard-nav";
import { getNavLinks } from "@/lib/navigation";
import type { SessionUser } from "@/lib/session-types";

export function DashboardShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const links = getNavLinks(user.role);

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <DashboardNav user={user} links={links} />
      <main className="flex-1 overflow-auto">
        <div className="w-full p-4 lg:p-6">{children}</div>
      </main>
    </div>
  );
}

