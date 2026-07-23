"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, RefreshCw } from "lucide-react";
import { Button, Label } from "@/components/ui";
import { adminFiltersToSearchParams } from "@/lib/admin-filters";
import { cn } from "@/lib/utils";

export type AdminShiftOption = {
  id: string;
  name: string;
};

export function AdminFilterBar({
  workDate,
  fromDate,
  toDate,
  shiftId,
  shifts,
  isLive,
  shiftName,
  windowLabel,
  onRefresh,
  refreshing = false,
  className,
}: {
  workDate: string;
  fromDate?: string;
  toDate?: string;
  shiftId: string;
  shifts: AdminShiftOption[];
  isLive?: boolean;
  shiftName?: string;
  windowLabel?: string;
  onRefresh?: () => void;
  refreshing?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [localFromDate, setLocalFromDate] = useState(fromDate ?? workDate);
  const [localToDate, setLocalToDate] = useState(toDate ?? fromDate ?? workDate);
  const [localShift, setLocalShift] = useState(shiftId);

  useEffect(() => {
    setLocalFromDate(fromDate ?? workDate);
    setLocalToDate(toDate ?? fromDate ?? workDate);
    setLocalShift(shiftId);
  }, [fromDate, shiftId, toDate, workDate]);

  const applyFilters = useCallback(
    (next: { fromDate?: string; toDate?: string; shiftId?: string }) => {
      const nextFromDate = next.fromDate ?? localFromDate;
      const nextToDate = next.toDate ?? localToDate;
      const params = adminFiltersToSearchParams({
        workDate: nextFromDate,
        fromDate: nextFromDate,
        toDate: nextToDate,
        shiftId: next.shiftId ?? localShift,
      });
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [localFromDate, localShift, localToDate, pathname, router]
  );

  return (
    <div
      className={cn(
        "sticky top-[57px] z-20 -mx-4 mb-5 border-b border-border/70 bg-background/90 px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6",
        className
      )}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="admin-from-date" className="text-[11px] text-muted-foreground">
              From
            </Label>
            <div className="relative">
              <CalendarDays className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                id="admin-from-date"
                type="date"
                value={localFromDate}
                onChange={(e) => {
                  const nextFromDate = e.target.value;
                  setLocalFromDate(nextFromDate);
                  if (localToDate && nextFromDate > localToDate) {
                    setLocalToDate(nextFromDate);
                    applyFilters({ fromDate: nextFromDate, toDate: nextFromDate });
                  } else if (nextFromDate) {
                    applyFilters({ fromDate: nextFromDate });
                  }
                }}
                className="h-9 rounded-lg border border-border bg-card pl-8 pr-3 text-sm"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="admin-to-date" className="text-[11px] text-muted-foreground">
              To
            </Label>
            <input
              id="admin-to-date"
              type="date"
              value={localToDate}
              min={localFromDate || undefined}
              onChange={(e) => {
                setLocalToDate(e.target.value);
                if (e.target.value) applyFilters({ toDate: e.target.value });
              }}
              className="h-9 rounded-lg border border-border bg-card px-3 text-sm"
            />
          </div>

          <div className="space-y-1">
            <div className="text-[11px] font-medium text-muted-foreground">Shift</div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => {
                  setLocalShift("all");
                  applyFilters({ shiftId: "all" });
                }}
                className={cn(
                  "h-9 rounded-lg border px-2.5 text-xs font-medium transition-colors",
                  localShift === "all" || !localShift
                    ? "border-primary/40 bg-primary-muted text-primary"
                    : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
                )}
                aria-pressed={localShift === "all" || !localShift}
              >
                All
              </button>
              {shifts.map((shift) => {
                const active = localShift === shift.id;
                return (
                  <button
                    key={shift.id}
                    type="button"
                    onClick={() => {
                      setLocalShift(shift.id);
                      applyFilters({ shiftId: shift.id });
                    }}
                    className={cn(
                      "h-9 rounded-lg border px-2.5 text-xs font-medium transition-colors",
                      active
                        ? "border-primary/40 bg-primary-muted text-primary"
                        : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
                    )}
                    aria-pressed={active}
                  >
                    {shift.name}
                  </button>
                );
              })}
            </div>
          </div>

          {onRefresh ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onRefresh}
              disabled={refreshing}
              className="h-9"
            >
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", refreshing && "animate-spin")} />
              Refresh
            </Button>
          ) : null}
        </div>

        <div className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{shiftName ?? "Shift"}</span>
          {isLive ? (
            <span className="ml-2 inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
              Live
            </span>
          ) : null}
          {windowLabel ? <span className="ml-2">{windowLabel}</span> : null}
          {searchParams.toString() ? (
            <span className="ml-2 hidden sm:inline opacity-70">· filtered</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
