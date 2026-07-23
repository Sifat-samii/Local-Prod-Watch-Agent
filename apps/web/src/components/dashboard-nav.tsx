"use client";

import Link from "next/link";
import { useEffect, useState, type ComponentType } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  AlarmClock,
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarDays,
  ClipboardList,
  Clock,
  LayoutDashboard,
  LogOut,
  Package,
  PackageCheck,
  Timer,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  SHIFT_CLOCK_LABELS,
  SHIFT_SHORT_NAMES,
  shiftCodeFromHour,
  type ShiftCode,
} from "@/lib/shift-clock";
import type { AppNavLink, NavIconKey } from "@/lib/navigation";
import type { SessionUser } from "@/lib/session-types";

const NAV_ICONS: Record<NavIconKey, React.ComponentType<{ className?: string }>> = {
  alarmClock: AlarmClock,
  alertTriangle: AlertTriangle,
  barChart3: BarChart3,
  building2: Building2,
  calendarDays: CalendarDays,
  clipboardList: ClipboardList,
  clock: Clock,
  layoutDashboard: LayoutDashboard,
  package: Package,
  packageCheck: PackageCheck,
  timer: Timer,
  users: Users,
};

type ShiftDisplayInfo = {
  code: ShiftCode;
  period: string;
  timeRange: string;
  full: string;
};

type ShiftRosterPopupComponent = ComponentType<{
  open: boolean;
  onClose: () => void;
}>;

function getCurrentClockShift(date: Date): ShiftDisplayInfo {
  const code = shiftCodeFromHour(date.getHours());
  const full = SHIFT_CLOCK_LABELS[code];
  const match = full.match(/Shift - ([A-C]) \((.+)\)/);
  return {
    code,
    period: SHIFT_SHORT_NAMES[code],
    timeRange: match?.[2] ?? full,
    full,
  };
}

function isActiveRoute(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DashboardNav({ user, links }: { user: SessionUser; links: readonly AppNavLink[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const compactNav = links.length > 8;
  const roleLabel =
    user.designation?.trim() ||
    (user.role === "admin"
      ? "Administrator"
      : user.role === "accounts"
        ? "Deputy Manager"
        : user.role === "employee"
          ? "Employee"
          : "Shift Incharge");
  const [currentShift, setCurrentShift] = useState<ShiftDisplayInfo>(() =>
    getCurrentClockShift(new Date())
  );
  const [rosterOpen, setRosterOpen] = useState(false);
  const [RosterPopup, setRosterPopup] = useState<ShiftRosterPopupComponent | null>(null);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const initials = user.username
    .split(/\s+/)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    function updateShift() {
      setCurrentShift(getCurrentClockShift(new Date()));
    }

    updateShift();
    const interval = window.setInterval(updateShift, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  async function openRoster() {
    setRosterOpen(true);
    if (!RosterPopup) {
      const mod = await import("@/components/shift-roster-popup");
      setRosterPopup(() => mod.ShiftRosterPopup);
    }
  }

  return (
    <>
      {pendingHref ? (
        <div className="fixed left-0 top-0 z-[60] h-0.5 w-full bg-primary/10">
          <div className="h-full w-2/3 animate-pulse bg-primary" />
        </div>
      ) : null}

      <header className="sticky top-0 z-30 border-b border-border/50 bg-sidebar/95 backdrop-blur-md supports-[backdrop-filter]:bg-sidebar/85 shadow-[0_4px_18px_rgba(15,23,42,0.08)]">
        <div className="w-full px-3 lg:px-5">
          <div className="flex h-[60px] items-center gap-2.5 lg:gap-3">
            <div className="flex shrink-0 items-center gap-2 rounded-xl border border-border/50 bg-background/80 px-2 py-1.5 shadow-sm">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary shadow-sm shadow-primary/30">
                <Activity className="h-3.5 w-3.5 text-white" strokeWidth={2.5} />
              </div>
              <p className="hidden sm:block text-xs font-semibold tracking-tight text-foreground whitespace-nowrap">
                Prod Tracker
              </p>
            </div>

            <nav className="flex min-w-0 flex-1 items-center justify-center gap-1 rounded-2xl border border-border/40 bg-muted/20 p-1">
              {links.map((link) => {
                const Icon = NAV_ICONS[link.icon] ?? ClipboardList;
                const active = isActiveRoute(pathname, link.href);
                const pending = pendingHref === link.href && !active;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    prefetch
                    title={link.label}
                    aria-current={active ? "page" : undefined}
                    aria-busy={pending || undefined}
                    onClick={() => {
                      if (!active) setPendingHref(link.href);
                    }}
                    className={cn(
                      "group flex items-center gap-1.5 rounded-xl font-semibold transition-all duration-150 whitespace-nowrap",
                      compactNav ? "px-2 py-1.5 text-[11px]" : "px-3 py-2 text-[12px]",
                      active
                        ? "bg-background text-primary shadow-sm ring-1 ring-primary/20"
                        : pending
                          ? "bg-background/90 text-primary shadow-sm ring-1 ring-primary/10"
                          : "text-muted-foreground hover:bg-background/80 hover:text-foreground"
                    )}
                  >
                    <Icon
                      className={cn(
                        "shrink-0",
                        compactNav ? "h-3.5 w-3.5" : "h-4 w-4",
                        active || pending
                          ? "text-primary"
                          : "text-muted-foreground/80 group-hover:text-foreground"
                      )}
                    />
                    <span>{link.label}</span>
                    {pending ? (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary animate-pulse" />
                    ) : null}
                  </Link>
                );
              })}
            </nav>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void openRoster()}
                aria-label={`View shift roster - ${currentShift.full}`}
                title="Open shift roster"
                className="group hidden sm:flex items-center gap-2.5 rounded-xl border border-primary/20 bg-background px-2.5 py-1.5 shadow-sm transition-all hover:border-primary/35 hover:shadow-md"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 ring-1 ring-primary/15 transition-colors group-hover:bg-primary/15">
                  <Clock className="h-4 w-4 text-primary" strokeWidth={2.2} />
                </div>
                <div className="hidden md:block min-w-0 text-left leading-tight">
                  <div className="flex items-center gap-1.5">
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/50" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20" />
                    </span>
                    <span className="text-[11px] font-bold text-foreground">
                      Shift {currentShift.code}
                    </span>
                    <span className="text-[10px] font-medium text-muted-foreground">
                      - {currentShift.period}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] font-semibold text-primary/90">
                    {currentShift.timeRange}
                  </p>
                </div>
                <span className="md:hidden text-[11px] font-bold text-foreground whitespace-nowrap">
                  Shift {currentShift.code}
                </span>
              </button>

              <div
                className="flex items-center gap-1.5 rounded-xl border border-border/50 bg-background/80 px-2 py-1.5"
                title={`${user.username} - ${roleLabel}`}
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/12 border border-primary/20 text-[10px] font-bold text-primary">
                  {initials}
                </div>
                <div className="hidden xl:block leading-none">
                  <p className="text-[11px] font-semibold text-foreground truncate max-w-[92px]">
                    {user.username}
                  </p>
                  <p className="mt-0.5 text-[10px] font-medium text-muted-foreground">{roleLabel}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={logout}
                title="Sign out"
                className="flex shrink-0 items-center justify-center h-8 w-8 rounded-xl border border-border/50 bg-background/80 text-muted-foreground transition-colors hover:bg-red-50 hover:border-red-200/80 hover:text-red-600"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {rosterOpen && RosterPopup ? (
        <RosterPopup open onClose={() => setRosterOpen(false)} />
      ) : null}
    </>
  );
}
