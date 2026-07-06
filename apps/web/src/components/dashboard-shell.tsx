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
  Timer,
  BarChart3,
  AlertTriangle,
  CalendarDays,
  AlarmClock,
} from "lucide-react";
import { ShiftRosterPopup } from "@/components/shift-roster-popup";
import { cn } from "@/lib/utils";
import {
  SHIFT_CLOCK_LABELS,
  shiftCodeFromHour,
} from "@/lib/weekly-shift-roster-import";
import type { SessionUser } from "@/lib/session-types";

const NAV_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "/shift-incharge/production": ClipboardList,
  "/shift-incharge/orders": Package,
  "/shift-incharge/shift-dashboard": LayoutDashboard,
  "/shift-incharge/shift": LayoutDashboard,
  "/shift-incharge/hourly": Clock,
  "/admin/overview": BarChart3,
  "/admin/workflow": ClipboardList,
  "/admin/performance": Clock,
  "/admin/shift-dashboard": LayoutDashboard,
  "/admin/shifts": Clock,
  "/admin/orders": Package,
  "/admin/issues": AlertTriangle,
  "/admin/overtime": AlarmClock,
  "/admin/roster": CalendarDays,
  "/admin/employees": Users,
  "/admin/clients": Building2,
  "/admin/time-tracking": Timer,
  "/shift-incharge/clients": Building2,
  "/shift-incharge/time-tracking": Timer,
};

function getCurrentClockShift(date: Date): string {
  const code = shiftCodeFromHour(date.getHours());
  return SHIFT_CLOCK_LABELS[code];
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
    { href: "/shift-incharge/time-tracking", label: "Time Tracking" },
    { href: "/shift-incharge/shift-dashboard", label: "Shift Dashboard" },
    { href: "/shift-incharge/hourly", label: "Performance Report" },
  ];

  const adminLinks = [
    { href: "/admin/overview", label: "Overview" },
    { href: "/admin/workflow", label: "Live Workflow" },
    { href: "/admin/performance", label: "Performance" },
    { href: "/admin/shift-dashboard", label: "Shift Dashboard" },
    { href: "/admin/orders", label: "Orders Analysis" },
    { href: "/admin/issues", label: "Issues" },
    { href: "/admin/overtime", label: "Overtime" },
    { href: "/admin/roster", label: "Roster" },
    { href: "/admin/employees", label: "Employees" },
    { href: "/admin/clients", label: "Clients" },
    { href: "/admin/time-tracking", label: "Time Tracking" },
  ];

  const links = user.role === "admin" ? adminLinks : shiftLinks;
  const roleLabel = user.role === "admin" ? "Administrator" : "Shift Incharge";
  const [currentShiftName, setCurrentShiftName] = useState("Checking shift");
  const [rosterOpen, setRosterOpen] = useState(false);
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
        <div className="w-full px-4 py-2.5 lg:px-6">
          <div className="flex flex-col gap-2.5 xl:grid xl:grid-cols-[minmax(200px,1fr)_auto_minmax(200px,1fr)] xl:items-center xl:gap-3">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-primary/25 bg-primary/15">
                  <Activity className="h-3.5 w-3.5 text-primary" />
                </div>
                <div className="min-w-0 leading-tight">
                  <h1 className="whitespace-nowrap text-xs font-semibold tracking-tight text-foreground">
                    Production
                  </h1>
                  <p className="whitespace-nowrap text-[10px] text-muted-foreground">Workflow</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRosterOpen(true)}
                className="shrink-0 rounded-md border border-border/70 bg-background/60 px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:border-border hover:bg-background"
                aria-label="View shift roster"
              >
                {currentShiftName}
              </button>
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

            <div className="flex min-w-0 items-center justify-start gap-2 sm:justify-end">
              <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border/50 bg-background/40 px-2 py-1.5 sm:flex-initial">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/15 text-[10px] font-semibold text-primary">
                  {initials}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground max-w-[140px] sm:max-w-[180px] lg:max-w-[220px]">
                    {user.username}
                  </p>
                  <p className="text-[10px] leading-none text-muted-foreground">{roleLabel}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                className="flex shrink-0 items-center gap-1.5 rounded-md border border-border/60 px-2 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-border hover:bg-card hover:text-foreground"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-auto">
        <div className="w-full p-4 lg:p-6">{children}</div>
      </main>

      <ShiftRosterPopup open={rosterOpen} onClose={() => setRosterOpen(false)} />
    </div>
  );
}
