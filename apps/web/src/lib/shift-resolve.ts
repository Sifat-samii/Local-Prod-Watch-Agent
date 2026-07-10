import { prisma } from "./db";
import { getShiftForTimestamp, type ShiftInfo } from "./performance";

export class NoShiftConfiguredError extends Error {
  constructor() {
    super("NO_SHIFT_CONFIGURED");
    this.name = "NoShiftConfiguredError";
  }
}

const SHIFT_CACHE_MS = 5_000;
let cachedShifts: { expiresAt: number; value: ShiftInfo[] } | null = null;
let shiftsInFlight: Promise<ShiftInfo[]> | null = null;

export async function getShiftsFromDb(): Promise<ShiftInfo[]> {
  const now = Date.now();
  if (cachedShifts && cachedShifts.expiresAt > now) return cachedShifts.value;
  if (shiftsInFlight) return shiftsInFlight;

  shiftsInFlight = prisma.shift
    .findMany({ orderBy: { startHour: "asc" } })
    .then((shifts) => {
      const value = shifts.map((shift) => ({
        id: shift.id,
        name: shift.name,
        startHour: shift.startHour,
        endHour: shift.endHour,
      }));
      cachedShifts = { expiresAt: Date.now() + SHIFT_CACHE_MS, value };
      return value;
    })
    .finally(() => {
      shiftsInFlight = null;
    });
  return shiftsInFlight;
}

export async function resolveShiftIdForTimestamp(occurredAt: Date): Promise<string | null> {
  const shifts = await getShiftsFromDb();
  if (shifts.length === 0) return null;
  const shift = getShiftForTimestamp(occurredAt, shifts) ?? shifts[0];
  return shift?.id ?? null;
}

export async function requireShiftIdForTimestamp(occurredAt: Date): Promise<string> {
  const shiftId = await resolveShiftIdForTimestamp(occurredAt);
  if (!shiftId) throw new NoShiftConfiguredError();
  return shiftId;
}

export async function requireCurrentShiftId(): Promise<string> {
  return requireShiftIdForTimestamp(new Date());
}
