"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getEmployeeNavLinks, type AppNavLink } from "@/lib/navigation";
import type { SessionUser } from "@/lib/session-types";
import { employeeIdFromAssignmentLabel } from "@/lib/employee-directory";

const NAV_ICONS = {
  layoutDashboard: LayoutDashboard,
  clipboardList: ClipboardList,
  users: Users,
} as const;

function isActiveRoute(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function EmployeeDashboardShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const links = getEmployeeNavLinks();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const employeeId = employeeIdFromAssignmentLabel(user.username);
  const displayName = user.username.replace(/_\d+(?:_.*)?$/, "").replace(/_/g, " ");

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {pendingHref ? (
        <div className="fixed left-0 top-0 z-[60] h-0.5 w-full bg-primary/10">
          <div className="h-full w-2/3 animate-pulse bg-primary" />
        </div>
      ) : null}

      <header className="sticky top-0 z-30 border-b border-border/50 bg-sidebar/95 backdrop-blur-md supports-[backdrop-filter]:bg-sidebar/85">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-3 px-4 lg:px-6">
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary shadow-sm shadow-primary/25">
              <Activity className="h-4 w-4 text-white" strokeWidth={2.5} />
            </div>
            <div className="hidden sm:block leading-tight">
              <p className="text-sm font-semibold tracking-tight">My Workspace</p>
              <p className="text-[11px] text-muted-foreground">
                {displayName}
                {employeeId ? ` · ${employeeId}` : ""}
              </p>
            </div>
          </div>

          <nav className="flex min-w-0 flex-1 items-center justify-center gap-1 rounded-xl border border-border/40 bg-muted/20 p-1">
            {links.map((link: AppNavLink) => {
              const Icon = NAV_ICONS[link.icon as keyof typeof NAV_ICONS] ?? ClipboardList;
              const active = isActiveRoute(pathname, link.href);
              const pending = pendingHref === link.href && !active;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  prefetch
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    if (!active) setPendingHref(link.href);
                  }}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
                    active
                      ? "bg-background text-primary shadow-sm ring-1 ring-primary/15"
                      : pending
                        ? "bg-background/80 text-primary"
                        : "text-muted-foreground hover:bg-background/70 hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-auto">
        <div className="mx-auto w-full max-w-7xl p-4 lg:p-6">{children}</div>
      </main>
    </div>
  );
}
