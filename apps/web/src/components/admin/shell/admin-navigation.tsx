"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ComponentType } from "react";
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
  Menu,
  Package,
  PackageCheck,
  Timer,
  Users,
  X,
} from "lucide-react";
import {
  isAdminNavItemActive,
  type AdminNavGroup,
  type AdminNavItem,
  type NavIconKey,
} from "@/lib/navigation";
import {
  SHIFT_CLOCK_LABELS,
  SHIFT_SHORT_NAMES,
  shiftCodeFromHour,
  type ShiftCode,
} from "@/lib/shift-clock";
import type { SessionUser } from "@/lib/session-types";
import { cn } from "@/lib/utils";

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

function AdminNavItemLink({
  item,
  pathname,
  pendingHref,
  compact = false,
  onNavigate,
  onPrefetch,
}: {
  item: AdminNavItem;
  pathname: string;
  pendingHref: string | null;
  compact?: boolean;
  onNavigate: (href: string, active: boolean) => void;
  onPrefetch: (href: string) => void;
}) {
  const Icon = NAV_ICONS[item.icon] ?? ClipboardList;
  const active = isAdminNavItemActive(pathname, item);
  const pending = pendingHref === item.href && !active;

  return (
    <Link
      href={item.href}
      prefetch={false}
      title={compact ? item.label : undefined}
      aria-current={active ? "page" : undefined}
      aria-busy={pending || undefined}
      data-nav-id={item.id}
      data-permission={item.permission}
      onClick={() => onNavigate(item.href, active)}
      onMouseEnter={() => onPrefetch(item.href)}
      onFocus={() => onPrefetch(item.href)}
      className={cn(
        "group flex min-h-10 items-center rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar",
        compact ? "justify-center px-2" : "gap-3 px-3",
        active
          ? "bg-primary/10 text-primary ring-1 ring-inset ring-primary/15"
          : pending
            ? "bg-primary/5 text-primary"
            : "text-muted-foreground hover:bg-card-hover hover:text-foreground"
      )}
    >
      <Icon
        className={cn(
          "h-4 w-4 shrink-0",
          active || pending ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
        )}
        aria-hidden
      />
      {compact ? <span className="sr-only">{item.label}</span> : <span>{item.label}</span>}
      {pending ? (
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full bg-primary animate-pulse", compact && "sr-only")} />
      ) : null}
    </Link>
  );
}

function AdminGroupedNav({
  groups,
  pathname,
  pendingHref,
  compact = false,
  idPrefix,
  onNavigate,
  onPrefetch,
}: {
  groups: readonly AdminNavGroup[];
  pathname: string;
  pendingHref: string | null;
  compact?: boolean;
  idPrefix: string;
  onNavigate: (href: string, active: boolean) => void;
  onPrefetch: (href: string) => void;
}) {
  return (
    <nav aria-label="Admin navigation" className="space-y-4">
      {groups.map((group, groupIndex) => (
        <section key={group.id} aria-labelledby={`${idPrefix}-${group.id}`}>
          {compact ? (
            groupIndex > 0 ? (
              <div className="mx-auto mb-2 h-px w-8 bg-border/80" aria-hidden />
            ) : null
          ) : (
            <h2
              id={`${idPrefix}-${group.id}`}
              className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"
            >
              {group.label}
            </h2>
          )}
          {compact ? <span id={`${idPrefix}-${group.id}`} className="sr-only">{group.label}</span> : null}
          <div className="space-y-1">
            {group.items.map((item) => (
              <AdminNavItemLink
                key={item.id}
                item={item}
                pathname={pathname}
                pendingHref={pendingHref}
                compact={compact}
                onNavigate={onNavigate}
                onPrefetch={onPrefetch}
              />
            ))}
          </div>
        </section>
      ))}
    </nav>
  );
}

export function AdminNavigation({
  user,
  groups,
}: {
  user: SessionUser;
  groups: readonly AdminNavGroup[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [RosterPopup, setRosterPopup] = useState<ShiftRosterPopupComponent | null>(null);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [currentShift, setCurrentShift] = useState<ShiftDisplayInfo>(() =>
    getCurrentClockShift(new Date())
  );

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
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;

    const previousOverflow = document.body.style.overflow;
    const menuButton = menuButtonRef.current;
    document.body.style.overflow = "hidden";
    const drawer = drawerRef.current;
    const focusable = drawer?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    focusable?.[0]?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setDrawerOpen(false);
        return;
      }
      if (event.key !== "Tab" || !focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      menuButton?.focus();
    };
  }, [drawerOpen]);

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

  function onNavigate(href: string, active: boolean) {
    if (!active) setPendingHref(href);
    setDrawerOpen(false);
  }

  return (
    <>
      <a
        href="#admin-main-content"
        className="fixed left-3 top-3 z-[100] -translate-y-20 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-white shadow-lg transition-transform focus:translate-y-0"
      >
        Skip to content
      </a>

      {pendingHref ? (
        <div className="fixed left-0 top-0 z-[70] h-0.5 w-full bg-primary/10" aria-hidden>
          <div className="h-full w-2/3 animate-pulse bg-primary" />
        </div>
      ) : null}

      <aside className="fixed inset-y-0 left-0 z-40 hidden border-r border-border/70 bg-sidebar/95 lg:flex lg:w-[4.75rem] lg:flex-col xl:w-64">
        <div className="flex h-16 shrink-0 items-center border-b border-border/60 px-4 lg:justify-center xl:justify-start">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary shadow-sm shadow-primary/25">
            <Activity className="h-4 w-4 text-white" strokeWidth={2.5} aria-hidden />
          </div>
          <div className="ml-3 hidden min-w-0 xl:block">
            <p className="truncate text-sm font-semibold text-foreground">Production Tracker</p>
            <p className="text-[11px] font-medium text-muted-foreground">Admin workspace</p>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-4 xl:px-3">
          <div className="hidden xl:block">
            <AdminGroupedNav
              groups={groups}
              pathname={pathname}
              pendingHref={pendingHref}
              idPrefix="admin-sidebar-full"
              onNavigate={onNavigate}
              onPrefetch={(href) => router.prefetch(href)}
            />
          </div>
          <div className="xl:hidden">
            <AdminGroupedNav
              groups={groups}
              pathname={pathname}
              pendingHref={pendingHref}
              compact
              idPrefix="admin-sidebar-rail"
              onNavigate={onNavigate}
              onPrefetch={(href) => router.prefetch(href)}
            />
          </div>
        </div>
        <div className="hidden border-t border-border/60 p-3 xl:block">
          <p className="truncate text-xs font-semibold text-foreground">{user.username}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">Administrator</p>
        </div>
      </aside>

      <header className="sticky top-0 z-30 border-b border-border/60 bg-sidebar/95 shadow-sm backdrop-blur-md supports-[backdrop-filter]:bg-sidebar/85 lg:ml-[4.75rem] xl:ml-64">
        <div className="flex h-16 items-center gap-2 px-3 sm:gap-3 lg:px-5">
          <button
            ref={menuButtonRef}
            type="button"
            aria-label="Open Admin navigation"
            aria-expanded={drawerOpen}
            aria-controls="admin-mobile-navigation"
            onClick={() => setDrawerOpen(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-background text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
          >
            <Menu className="h-4 w-4" aria-hidden />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-2 lg:hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary shadow-sm shadow-primary/25">
              <Activity className="h-3.5 w-3.5 text-white" strokeWidth={2.5} aria-hidden />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-foreground">Production Tracker</p>
              <p className="truncate text-[10px] text-muted-foreground">Admin workspace</p>
            </div>
          </div>
          <div className="hidden min-w-0 flex-1 lg:block">
            <p className="text-sm font-semibold text-foreground">Admin workspace</p>
            <p className="text-[11px] text-muted-foreground">Operations, people, delivery, and client oversight</p>
          </div>

          <button
            type="button"
            onClick={() => void openRoster()}
            aria-label={`View shift roster - ${currentShift.full}`}
            title="Open shift roster"
            className="group hidden items-center gap-2 rounded-xl border border-primary/20 bg-background px-2.5 py-1.5 shadow-sm transition-all hover:border-primary/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:flex"
          >
            <Clock className="h-4 w-4 text-primary" aria-hidden />
            <span className="hidden text-left leading-tight md:block">
              <span className="block text-[11px] font-bold text-foreground">Shift {currentShift.code}</span>
              <span className="block text-[10px] font-medium text-muted-foreground">
                {currentShift.period} · {currentShift.timeRange}
              </span>
            </span>
          </button>

          <div
            className="flex items-center gap-1.5 rounded-xl border border-border/50 bg-background/80 px-2 py-1.5"
            title={`${user.username} - Administrator`}
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-[10px] font-bold text-primary">
              {initials}
            </div>
            <div className="hidden leading-none xl:block">
              <p className="max-w-[120px] truncate text-[11px] font-semibold text-foreground">{user.username}</p>
              <p className="mt-0.5 text-[10px] font-medium text-muted-foreground">Administrator</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void logout()}
            aria-label="Sign out"
            title="Sign out"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/50 bg-background/80 text-muted-foreground transition-colors hover:border-red-200/80 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <LogOut className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </header>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close Admin navigation"
            className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            ref={drawerRef}
            id="admin-mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label="Admin navigation"
            className="relative flex h-full w-[min(88vw,22rem)] flex-col border-r border-border bg-sidebar shadow-2xl"
          >
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-border/60 px-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary">
                  <Activity className="h-4 w-4 text-white" aria-hidden />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">Production Tracker</p>
                  <p className="text-[11px] text-muted-foreground">Admin workspace</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close Admin navigation"
                onClick={() => setDrawerOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-card-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
              <AdminGroupedNav
                groups={groups}
                pathname={pathname}
                pendingHref={pendingHref}
                idPrefix="admin-mobile"
                onNavigate={onNavigate}
                onPrefetch={(href) => router.prefetch(href)}
              />
            </div>
            <div className="border-t border-border/60 p-4">
              <p className="truncate text-sm font-semibold text-foreground">{user.username}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Administrator</p>
            </div>
          </aside>
        </div>
      ) : null}

      {rosterOpen && RosterPopup ? (
        <RosterPopup open onClose={() => setRosterOpen(false)} />
      ) : null}
    </>
  );
}
