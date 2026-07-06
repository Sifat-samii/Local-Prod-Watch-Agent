"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ClipboardList,
  LayoutDashboard,
  Clock,
  Package,
  Users,
  LogOut,
  Activity,
  Building2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/lib/session-types";

const NAV_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "/shift-incharge/production": ClipboardList,
  "/shift-incharge/orders": Package,
  "/shift-incharge/shift": LayoutDashboard,
  "/shift-incharge/hourly": Clock,
  "/admin/shifts": Clock,
  "/admin/orders": Package,
  "/admin/employees": Users,
  "/admin/clients": Building2,
  "/shift-incharge/clients": Building2,
};

function getCurrentClockShift(date: Date): string {
  const hour = date.getHours();
  if (hour >= 7 && hour < 15) return "Shift - A (7:00 AM - 3:00 PM)";
  if (hour >= 15 && hour < 23) return "Shift - B (3:00 PM - 11:00 PM)";
  return "Shift - C (11:00 PM - 7:00 AM)";
}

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
    { href: "/shift-incharge/production", label: "Live Workflow" },
    { href: "/shift-incharge/orders", label: "Orders" },
    { href: "/shift-incharge/clients", label: "Clients" },
    { href: "/shift-incharge/shift", label: "Shift Dashboard" },
    { href: "/shift-incharge/hourly", label: "Performance Report" },
  ];

  const adminLinks = [
    { href: "/admin/shifts", label: "Shift Overview" },
    { href: "/admin/orders", label: "Orders Analysis" },
    { href: "/admin/employees", label: "Employee Performance" },
    { href: "/admin/clients", label: "Clients" },
  ];

  const links = user.role === "admin" ? adminLinks : shiftLinks;
  const roleLabel = user.role === "admin" ? "Administrator" : "Shift Incharge";
  const [currentShiftName, setCurrentShiftName] = useState("Checking shift");
  const initials = user.username
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    function updateShift() {
      setCurrentShiftName(getCurrentClockShift(new Date()));
    }

    updateShift();
    const interval = window.setInterval(updateShift, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-sidebar/95 backdrop-blur supports-[backdrop-filter]:bg-sidebar/85">
        <div className="w-full px-4 py-3 lg:px-6">
          <div className="flex flex-col gap-3 xl:grid xl:grid-cols-[minmax(220px,1fr)_auto_minmax(220px,1fr)] xl:items-center">
            <div className="flex min-w-0 items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary/15 border border-primary/25 flex items-center justify-center">
                  <Activity className="w-4 h-4 text-primary" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-sm font-semibold tracking-tight text-foreground">
                    Production Tracker
                  </h1>
                  <p className="text-[11px] text-muted-foreground">Workflow monitor</p>
                </div>
              </div>
              <div className="rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs font-semibold text-foreground">
                {currentShiftName}
              </div>
            </div>

            <nav className="mx-auto flex max-w-full min-w-0 justify-center gap-1 overflow-x-auto rounded-xl border border-border bg-background/60 p-1">
              {links.map((l) => {
                const Icon = NAV_ICONS[l.href] ?? ClipboardList;
                const active = pathname === l.href;
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    className={cn(
                      "flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150",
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

            <div className="flex min-w-0 flex-wrap items-center justify-start gap-3 sm:justify-end">
              <div className="hidden sm:flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary/15 border border-primary/20 flex items-center justify-center text-xs font-semibold text-primary">
                  {initials}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate max-w-[220px]">{user.username}</p>
                  <p className="text-[11px] text-muted-foreground">{roleLabel}</p>
                </div>
              </div>
              <button
                onClick={logout}
                className="flex shrink-0 items-center justify-center gap-2.5 px-3 py-2 rounded-lg text-sm text-muted hover:text-foreground hover:bg-card border border-border/60 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-auto">
        <div className="w-full p-4 lg:p-6">{children}</div>
      </main>
    </div>
  );
}
