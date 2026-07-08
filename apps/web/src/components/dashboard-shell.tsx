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
  PackageCheck,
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
  "/shift-incharge/qc2": PackageCheck,
  "/admin/qc2": PackageCheck,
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
    { href: "/shift-incharge/shift-dashboard", label: "Shift Dashboard" },
    { href: "/shift-incharge/production", label: "Live Workflow" },
    { href: "/shift-incharge/orders", label: "Orders" },
    { href: "/shift-incharge/qc2", label: "QC2 Final Delivery" },
    { href: "/shift-incharge/clients", label: "Clients" },
    { href: "/shift-incharge/time-tracking", label: "Time Tracking" },
    { href: "/shift-incharge/hourly", label: "Performance Report" },
  ];

  const adminLinks = [
    { href: "/admin/overview", label: "Overview" },
    { href: "/admin/workflow", label: "Live Workflow" },
    { href: "/admin/performance", label: "Performance" },
    { href: "/admin/shift-dashboard", label: "Shift Dashboard" },
    { href: "/admin/orders", label: "Orders Analysis" },
    { href: "/admin/qc2", label: "QC2 Final Delivery" },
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
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-sidebar/95 backdrop-blur-md supports-[backdrop-filter]:bg-sidebar/80 shadow-[0_10px_28px_rgba(15,23,42,0.12)]">
        <div className="w-full px-4 lg:px-6">
          <div className="flex h-16 items-center gap-3 lg:gap-4">

            {/* Brand */}
            <div className="flex shrink-0 items-center gap-2.5 rounded-xl border border-border/60 bg-background/70 px-2.5 py-1.5 shadow-sm">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary-hover shadow-sm shadow-primary/35">
                <Activity className="h-4 w-4 text-white" strokeWidth={2.4} />
              </div>
              <div className="hidden sm:block leading-tight">
                <p className="text-[13px] font-semibold tracking-tight text-foreground">Production Tracker</p>
                <p className="text-[10px] font-medium text-muted-foreground tracking-[0.12em] uppercase">Operations Panel</p>
              </div>
            </div>

            {/* Divider */}
            <div className="hidden sm:block h-7 w-px bg-border/60 shrink-0" />

            {/* Nav */}
            <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-2xl border border-border/60 bg-muted/30 p-1.5 shadow-inner">
              {links.map((l) => {
                const Icon = NAV_ICONS[l.href] ?? ClipboardList;
                const active = pathname === l.href;
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    className={cn(
                      "group flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold transition-all duration-200 whitespace-nowrap",
                      active
                        ? "border-primary/25 bg-background text-primary shadow-[0_1px_4px_rgba(15,23,42,0.08)]"
                        : "border-transparent text-muted-foreground hover:border-border/60 hover:bg-background/80 hover:text-foreground"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
                        active ? "text-primary" : "group-hover:scale-105"
                      )}
                    />
                    {active ? <span className="h-1.5 w-1.5 rounded-full bg-primary/80" /> : null}
                    {l.label}
                  </Link>
                );
              })}
            </nav>

            {/* Right side */}
            <div className="flex shrink-0 items-center gap-2.5">
              {/* Shift badge */}
              <button
                type="button"
                onClick={() => setRosterOpen(true)}
                aria-label="View shift roster"
                className="hidden sm:flex items-center gap-1.5 rounded-xl border border-border/70 bg-background/80 px-2.5 py-1.5 text-[11px] font-semibold text-foreground/80 transition-all duration-200 hover:bg-background hover:border-border hover:text-foreground shadow-sm"
              >
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary/35" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-primary/80" />
                </span>
                {currentShiftName}
              </button>

              {/* Divider */}
              <div className="hidden sm:block h-7 w-px bg-border/60" />

              {/* User */}
              <div className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-background/75 px-2 py-1.5 shadow-sm">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 border border-primary/20 text-[10px] font-bold text-primary">
                  {initials}
                </div>
                <div className="hidden md:block leading-tight">
                  <p className="text-[12px] font-semibold text-foreground truncate max-w-[150px]">{user.username}</p>
                  <p className="text-[10px] font-medium text-muted-foreground">{roleLabel}</p>
                </div>
              </div>

              {/* Sign out */}
              <button
                type="button"
                onClick={logout}
                title="Sign out"
                className="flex shrink-0 items-center justify-center h-8 w-8 rounded-xl border border-border/60 bg-background/75 text-muted-foreground transition-all duration-200 hover:-translate-y-0.5 hover:bg-red-50 hover:border-red-200 hover:text-red-600"
              >
                <LogOut className="h-3.5 w-3.5" />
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
