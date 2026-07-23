import { getShifts, getCurrentShift } from "./analytics";
import { formatWorkDate, type ShiftWindow } from "./shift-window";
import {
  ALL_SHIFTS_ID,
  defaultShiftIdForNow,
  resolveAllShiftsWindow,
  resolveShiftWindow,
} from "./performance-report";
import type { ShiftInfo } from "./performance";

export type AdminFilterParams = {
  workDate: string;
  shiftId: string;
  fromDate?: string;
  toDate?: string;
};

export type ParsedAdminFilters = {
  filters: AdminFilterParams;
  shiftWindow: ShiftWindow | null;
  shifts: ShiftInfo[];
  currentShiftId: string | null;
  error?: string;
};

const WORK_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isAllShiftsFilter(shiftId: string | null | undefined): boolean {
  return shiftId === ALL_SHIFTS_ID || shiftId === "";
}

export function isValidWorkDate(value: string): boolean {
  if (!WORK_DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

export function readAdminFilterSearchParams(
  input: URLSearchParams | Record<string, string | null | undefined>
): { workDate?: string; fromDate?: string; toDate?: string; shiftId?: string } {
  if (input instanceof URLSearchParams) {
    return {
      workDate: input.get("workDate") ?? undefined,
      fromDate: input.get("fromDate") ?? undefined,
      toDate: input.get("toDate") ?? undefined,
      // Preserve empty string so All (shiftId=) is distinct from missing (default current).
      shiftId: input.has("shiftId") ? (input.get("shiftId") ?? "") : undefined,
    };
  }
  return {
    workDate: input.workDate ?? undefined,
    fromDate: input.fromDate ?? undefined,
    toDate: input.toDate ?? undefined,
    shiftId: input.shiftId ?? undefined,
  };
}

export function parseAdminFilters(
  raw: { workDate?: string; fromDate?: string; toDate?: string; shiftId?: string },
  options: {
    shifts: ShiftInfo[];
    now?: Date;
    currentShiftId?: string | null;
  }
): ParsedAdminFilters {
  const now = options.now ?? new Date();
  const shifts = options.shifts;
  const currentShiftId =
    options.currentShiftId ?? defaultShiftIdForNow(shifts, now);

  if (shifts.length === 0) {
    return {
      filters: {
        workDate: formatWorkDate(now),
        shiftId: "",
        fromDate: formatWorkDate(now),
        toDate: formatWorkDate(now),
      },
      shiftWindow: null,
      shifts,
      currentShiftId,
      error: "No shifts configured",
    };
  }

  const rawShiftId = raw.shiftId;
  let shiftId: string;
  if (rawShiftId === undefined) {
    shiftId = currentShiftId ?? shifts[0]!.id;
  } else if (isAllShiftsFilter(rawShiftId)) {
    shiftId = ALL_SHIFTS_ID;
  } else if (shifts.some((s) => s.id === rawShiftId)) {
    shiftId = rawShiftId;
  } else {
    shiftId = currentShiftId ?? shifts[0]!.id;
  }

  const requestedFromDate = raw.fromDate?.trim() || raw.workDate?.trim();
  const requestedToDate = raw.toDate?.trim() || requestedFromDate;
  let workDate = requestedFromDate;
  if (workDate && !isValidWorkDate(workDate)) {
    return {
      filters: { workDate, shiftId, fromDate: workDate, toDate: requestedToDate },
      shiftWindow: null,
      shifts,
      currentShiftId,
      error: "Invalid workDate",
    };
  }
  if (requestedToDate && !isValidWorkDate(requestedToDate)) {
    return {
      filters: {
        workDate: workDate || requestedToDate,
        shiftId,
        fromDate: workDate,
        toDate: requestedToDate,
      },
      shiftWindow: null,
      shifts,
      currentShiftId,
      error: "Invalid workDate",
    };
  }

  if (!workDate) {
    const referenceWindow = resolveShiftWindow(
      shifts,
      shiftId === ALL_SHIFTS_ID ? shifts[0]!.id : shiftId,
      { reference: now }
    );
    workDate = referenceWindow?.workDate ?? formatWorkDate(now);
  }
  const from = requestedFromDate || workDate;
  const to = requestedToDate || from;
  const [normalizedFromDate, normalizedToDate] = from <= to ? [from, to] : [to, from];

  let shiftWindow: ShiftWindow | null;
  if (shiftId === ALL_SHIFTS_ID) {
    shiftWindow = resolveAllShiftsWindow(shifts, normalizedFromDate, normalizedToDate);
  } else {
    shiftWindow = resolveShiftWindow(shifts, shiftId, {
      workDate: normalizedFromDate,
      reference: now,
    });
    const endWindow =
      normalizedToDate === normalizedFromDate
        ? shiftWindow
        : resolveShiftWindow(shifts, shiftId, {
            workDate: normalizedToDate,
            reference: now,
          });
    if (shiftWindow && endWindow) {
      shiftWindow.windowEnd = endWindow.windowEnd;
    }
  }

  return {
    filters: {
      workDate: normalizedFromDate,
      shiftId,
      fromDate: normalizedFromDate,
      toDate: normalizedToDate,
    },
    shiftWindow,
    shifts,
    currentShiftId,
  };
}

export async function resolveAdminFiltersFromRequest(
  searchParams: URLSearchParams,
  now = new Date()
): Promise<ParsedAdminFilters> {
  const [shifts, current] = await Promise.all([getShifts(), getCurrentShift()]);
  const raw = readAdminFilterSearchParams(searchParams);
  return parseAdminFilters(raw, {
    shifts,
    now,
    currentShiftId: current?.id ?? null,
  });
}

export function adminFiltersToSearchParams(filters: AdminFilterParams): URLSearchParams {
  const params = new URLSearchParams();
  params.set("workDate", filters.workDate);
  params.set("fromDate", filters.fromDate ?? filters.workDate);
  params.set("toDate", filters.toDate ?? filters.fromDate ?? filters.workDate);
  params.set("shiftId", filters.shiftId || ALL_SHIFTS_ID);
  return params;
}
