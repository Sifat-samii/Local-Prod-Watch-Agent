import type { ShiftInfo } from "./performance";

export type ShiftWindow = {
  shift: ShiftInfo;
  windowStart: Date;
  windowEnd: Date;
  workDate: string;
};

function pad(n: number): string {
  return n.toString().padStart(2, "0");
}

export function formatWorkDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function getShiftWindow(now: Date, shift: ShiftInfo): ShiftWindow {
  const windowStart = new Date(now);
  windowStart.setSeconds(0, 0);

  const windowEnd = new Date(now);
  windowEnd.setSeconds(0, 0);

  if (shift.startHour < shift.endHour) {
    windowStart.setHours(shift.startHour, 0, 0, 0);
    windowEnd.setHours(shift.endHour, 0, 0, 0);
    if (now < windowStart) {
      windowStart.setDate(windowStart.getDate() - 1);
      windowEnd.setDate(windowEnd.getDate() - 1);
    }
  } else {
    const hour = now.getHours();
    if (hour >= shift.startHour) {
      windowStart.setHours(shift.startHour, 0, 0, 0);
      windowEnd.setDate(windowEnd.getDate() + 1);
      windowEnd.setHours(shift.endHour, 0, 0, 0);
    } else if (hour < shift.endHour) {
      windowStart.setDate(windowStart.getDate() - 1);
      windowStart.setHours(shift.startHour, 0, 0, 0);
      windowEnd.setHours(shift.endHour, 0, 0, 0);
    } else {
      windowStart.setHours(shift.startHour, 0, 0, 0);
      windowEnd.setDate(windowEnd.getDate() + 1);
      windowEnd.setHours(shift.endHour, 0, 0, 0);
    }
  }

  return {
    shift,
    windowStart,
    windowEnd,
    workDate: formatWorkDate(windowStart),
  };
}

export function isWithinWindow(at: Date, window: Pick<ShiftWindow, "windowStart" | "windowEnd">): boolean {
  return at >= window.windowStart && at < window.windowEnd;
}

/** Overlap of [segmentStart, segmentEnd] with [rangeStart, rangeEnd) in seconds. */
export function overlapSeconds(
  segmentStart: Date,
  segmentEnd: Date,
  rangeStart: Date,
  rangeEnd: Date
): number {
  const start = Math.max(segmentStart.getTime(), rangeStart.getTime());
  const end = Math.min(segmentEnd.getTime(), rangeEnd.getTime());
  if (end <= start) return 0;
  return Math.floor((end - start) / 1000);
}

export function overtimeSecondsAfterScheduledEnd(
  segmentStart: Date,
  segmentEnd: Date,
  scheduledEndAt: Date
): number {
  return overlapSeconds(segmentStart, segmentEnd, scheduledEndAt, segmentEnd);
}

/** Shift window immediately before the given current window. */
export function getPreviousShiftWindow(
  current: Pick<ShiftWindow, "windowStart" | "windowEnd" | "shift">,
  shifts: ShiftInfo[]
): ShiftWindow {
  const probe = new Date(current.windowStart.getTime() - 60_000);
  for (const shift of shifts) {
    const candidate = getShiftWindow(probe, shift);
    if (candidate.windowEnd.getTime() <= current.windowStart.getTime()) {
      return candidate;
    }
  }
  const durationMs = current.windowEnd.getTime() - current.windowStart.getTime();
  const windowStart = new Date(current.windowStart.getTime() - durationMs);
  const windowEnd = new Date(current.windowStart.getTime());
  return {
    shift: current.shift,
    windowStart,
    windowEnd,
    workDate: formatWorkDate(windowStart),
  };
}
