import { AdminNavigation } from "@/components/admin/shell/admin-navigation";
import { AssistantLauncher } from "@/components/admin/assistant/assistant-launcher";
import { isAssistantEnabled } from "@/lib/assistant/config";
import type { AdminNavGroup } from "@/lib/navigation";
import type { SessionUser } from "@/lib/session-types";

/**
 * Server-rendered Admin shell. Only AdminNavigation hydrates; page content and
 * page-owned data stay outside the client navigation island.
 *
 * The Assistant launcher is feature-flagged (`ASSISTANT_ENABLED`). The drawer
 * itself is click-lazy-loaded inside AssistantLauncher so overview bundles stay
 * light when the feature is on.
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
      {isAssistantEnabled() ? <AssistantLauncher /> : null}
    </div>
  );
}
