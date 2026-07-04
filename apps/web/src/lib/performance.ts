import type { HourlyStatus } from "@production-tracker/shared-types";

export interface HourlyFileDetail {
  fileName: string;
  baseName: string;
  orderId: string;
  orderName?: string;
  avgMinutes: number;
  inProgressMinutes: number;
  bucketMinutes?: number;
  overByMinutes?: number;
  startedAt?: string;
  endedAt?: string | null;
  currentStatus?: string;
  paceStatus?: HourlyStatus;
  arrow: "up" | "down" | "neutral";
  active?: boolean;
}

export const DEV_REPORT_BUCKET_MINUTES = 5;
export const DEV_REPORT_BUCKET_COUNT = 8;

export function evaluateEditingPaceStatus(
  totalAvg: number,
  totalInProgress: number
): HourlyStatus {
  if (totalAvg <= 0) return "slow";
  if (totalInProgress > totalAvg) return "slow";
  if (totalInProgress <= totalAvg * 0.8) return "pro_active";
  return "active";
}

export function perFileArrow(
  avgMinutes: number,
  inProgressMinutes: number
): "up" | "down" | "neutral" {
  if (inProgressMinutes < avgMinutes - 0.5) return "up";
  if (inProgressMinutes > avgMinutes + 0.5) return "down";
  return "neutral";
}

export function getShiftHourBuckets(
  shiftStartHour: number,
  shiftEndHour: number,
  date: Date
): { start: Date; end: Date; label: string }[] {
  const buckets: { start: Date; end: Date; label: string }[] = [];
  const base = new Date(date);
  base.setHours(0, 0, 0, 0);

  if (shiftStartHour < shiftEndHour) {
    for (let h = shiftStartHour; h < shiftEndHour; h++) {
      const start = new Date(base);
      start.setHours(h, 0, 0, 0);
      const end = new Date(base);
      end.setHours(h + 1, 0, 0, 0);
      buckets.push({
        start,
        end,
        label: `${pad(h)}:00–${pad(h + 1)}:00`,
      });
    }
  } else {
    for (let h = shiftStartHour; h < 24; h++) {
      const start = new Date(base);
      start.setHours(h, 0, 0, 0);
      const end = new Date(base);
      end.setHours(h + 1, 0, 0, 0);
      buckets.push({
        start,
        end,
        label: `${pad(h)}:00–${pad((h + 1) % 24)}:00`,
      });
    }
    const nextDay = new Date(base);
    nextDay.setDate(nextDay.getDate() + 1);
    for (let h = 0; h < shiftEndHour; h++) {
      const start = new Date(nextDay);
      start.setHours(h, 0, 0, 0);
      const end = new Date(nextDay);
      end.setHours(h + 1, 0, 0, 0);
      buckets.push({
        start,
        end,
        label: `${pad(h)}:00–${pad(h + 1)}:00`,
      });
    }
  }
  return buckets;
}

export function getRecentReportBuckets(
  date: Date,
  bucketMinutes = DEV_REPORT_BUCKET_MINUTES,
  count = DEV_REPORT_BUCKET_COUNT
): { start: Date; end: Date; label: string }[] {
  const current = new Date(date);
  current.setSeconds(0, 0);
  const minute = current.getMinutes();
  current.setMinutes(Math.floor(minute / bucketMinutes) * bucketMinutes);

  const buckets: { start: Date; end: Date; label: string }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const start = new Date(current);
    start.setMinutes(current.getMinutes() - i * bucketMinutes);
    const end = new Date(start);
    end.setMinutes(start.getMinutes() + bucketMinutes);
    buckets.push({
      start,
      end,
      label: `${timeLabel(start)}-${timeLabel(end)}`,
    });
  }
  return buckets;
}

function pad(n: number): string {
  return n.toString().padStart(2, "0");
}

function timeLabel(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export interface ShiftInfo {
  id: string;
  name: string;
  startHour: number;
  endHour: number;
}

export function getCurrentShiftFromHour(
  hour: number,
  shifts: ShiftInfo[]
): ShiftInfo | null {
  for (const shift of shifts) {
    if (shift.startHour < shift.endHour) {
      if (hour >= shift.startHour && hour < shift.endHour) return shift;
    } else {
      if (hour >= shift.startHour || hour < shift.endHour) return shift;
    }
  }
  return shifts[0] ?? null;
}

export function getShiftForTimestamp(date: Date, shifts: ShiftInfo[]): ShiftInfo | null {
  return getCurrentShiftFromHour(date.getHours(), shifts);
}
