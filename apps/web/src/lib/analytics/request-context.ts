import type { SessionUser } from "@/lib/session-types";
import type { ShiftInfo } from "@/lib/performance";
import { getCurrentShiftFromHour } from "@/lib/performance";
import { parseAdminFilters, readAdminFilterSearchParams } from "@/lib/admin-filters";
import type { ShiftWindow } from "@/lib/shift-window";
import { ANALYTICS_TIMEZONE } from "./contracts";
import { analyticsRepository } from "./repositories/analytics-repository";

type AnalyticsShiftRepository = {
  listShifts(): Promise<ShiftInfo[]>;
};

export type AnalyticsRequestContext = {
  user: SessionUser;
  now: Date;
  timezone: string;
  filters: { workDate: string; shiftId: string };
  shifts: ShiftInfo[];
  currentShift: ShiftInfo | null;
  window: ShiftWindow;
  isLive: boolean;
};

export type AnalyticsContextResult =
  | { context: AnalyticsRequestContext; error?: never }
  | { context?: never; error: string };

export async function resolveAnalyticsRequestContext(input: {
  searchParams: URLSearchParams;
  user: SessionUser;
  now?: Date;
  repository?: AnalyticsShiftRepository;
}): Promise<AnalyticsContextResult> {
  const now = input.now ?? new Date();
  const repository = input.repository ?? analyticsRepository;
  const shifts = await repository.listShifts();
  const currentShift = getCurrentShiftFromHour(now.getHours(), shifts);
  const parsed = parseAdminFilters(readAdminFilterSearchParams(input.searchParams), {
    shifts,
    now,
    currentShiftId: currentShift?.id ?? null,
  });

  if (parsed.error || !parsed.shiftWindow) {
    return { error: parsed.error ?? "Unable to resolve shift window" };
  }

  const liveWindow = currentShift
    ? parseAdminFilters({}, { shifts, now, currentShiftId: currentShift.id }).shiftWindow
    : null;
  const isLive =
    !!liveWindow &&
    liveWindow.windowStart.getTime() === parsed.shiftWindow.windowStart.getTime() &&
    liveWindow.shift.id === parsed.shiftWindow.shift.id;

  return {
    context: {
      user: input.user,
      now,
      timezone: ANALYTICS_TIMEZONE,
      filters: parsed.filters,
      shifts,
      currentShift,
      window: parsed.shiftWindow,
      isLive,
    },
  };
}
