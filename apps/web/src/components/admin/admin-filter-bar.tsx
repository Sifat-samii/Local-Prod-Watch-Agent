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
  const [localDate, setLocalDate] = useState(workDate);
  const [localShift, setLocalShift] = useState(shiftId);

  useEffect(() => {
    setLocalDate(workDate);
    setLocalShift(shiftId);
  }, [workDate, shiftId]);

  const applyFilters = useCallback(
    (next: { workDate?: string; shiftId?: string }) => {
      const params = adminFiltersToSearchParams({
        workDate: next.workDate ?? localDate,
        shiftId: next.shiftId ?? localShift,
      });
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [localDate, localShift, pathname, router]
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
            <Label htmlFor="admin-work-date" className="text-[11px] text-muted-foreground">
              Work date
            </Label>
            <div className="relative">
              <CalendarDays className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                id="admin-work-date"
                type="date"
                value={localDate}
                onChange={(e) => {
                  setLocalDate(e.target.value);
                  if (e.target.value) applyFilters({ workDate: e.target.value });
                }}
                className="h-9 rounded-lg border border-border bg-card pl-8 pr-3 text-sm"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="admin-shift" className="text-[11px] text-muted-foreground">
              Shift
            </Label>
            <select
              id="admin-shift"
              value={localShift}
              onChange={(e) => {
                setLocalShift(e.target.value);
                applyFilters({ shiftId: e.target.value });
              }}
              className="h-9 min-w-[140px] rounded-lg border border-border bg-card px-3 text-sm"
            >
              {shifts.map((shift) => (
                <option key={shift.id} value={shift.id}>
                  {shift.name}
                </option>
              ))}
            </select>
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
