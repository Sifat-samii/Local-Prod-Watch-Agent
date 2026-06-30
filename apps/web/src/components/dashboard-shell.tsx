"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ClipboardList,
  LayoutDashboard,
  Clock,
  Package,
  Users,
  LogOut,
  Activity,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/lib/session-types";

const NAV_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "/shift-incharge/production": ClipboardList,
  "/shift-incharge/shift": LayoutDashboard,
  "/shift-incharge/hourly": Clock,
  "/admin/shifts": Clock,
  "/admin/orders": Package,
  "/admin/employees": Users,
};

export function DashboardShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const shiftLinks = [
    { href: "/shift-incharge/production", label: "Production Control" },
    { href: "/shift-incharge/shift", label: "Shift Dashboard" },
    { href: "/shift-incharge/hourly", label: "Hourly Report" },
  ];

  const adminLinks = [
    { href: "/admin/shifts", label: "Shift Overview" },
    { href: "/admin/orders", label: "Orders Analysis" },
    { href: "/admin/employees", label: "Employee Performance" },
  ];

  const links = user.role === "admin" ? adminLinks : shiftLinks;
  const roleLabel = user.role === "admin" ? "Administrator" : "Shift Incharge";
  const initials = user.username
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  return (
    <div className="min-h-screen flex">
      <aside className="w-64 shrink-0 border-r border-border bg-sidebar flex flex-col">
        <div className="p-5 border-b border-border/60">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary/15 border border-primary/25 flex items-center justify-center">
              <Activity className="w-4 h-4 text-primary" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-foreground">
                Production Tracker
              </h1>
              <p className="text-[11px] text-muted-foreground">Workflow monitor</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-0.5">
          <p className="px-3 py-2 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            Navigation
          </p>
          {links.map((l) => {
            const Icon = NAV_ICONS[l.href] ?? ClipboardList;
            const active = pathname === l.href;
            return (
              <Link
                key={l.href}
                href={l.href}
                className={cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150",
                  active
                    ? "bg-primary-muted text-primary border border-primary/20 shadow-sm shadow-primary/5"
                    : "text-muted hover:text-foreground hover:bg-card border border-transparent"
                )}
              >
                <Icon className={cn("w-4 h-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
                {l.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-border/60">
          <div className="flex items-center gap-3 px-3 py-2 mb-2">
            <div className="w-8 h-8 rounded-full bg-primary/15 border border-primary/20 flex items-center justify-center text-xs font-semibold text-primary">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium truncate">{user.username}</p>
              <p className="text-[11px] text-muted-foreground">{roleLabel}</p>
            </div>
          </div>
          <button
            onClick={logout}
            className="flex items-center gap-2.5 w-full px-3 py-2 rounded-lg text-sm text-muted hover:text-foreground hover:bg-card transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-auto">
        <div className="max-w-7xl mx-auto p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}
