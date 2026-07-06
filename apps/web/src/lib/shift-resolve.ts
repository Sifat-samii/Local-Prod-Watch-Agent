import { prisma } from "./db";
import { getShiftForTimestamp, type ShiftInfo } from "./performance";

export class NoShiftConfiguredError extends Error {
  constructor() {
    super("NO_SHIFT_CONFIGURED");
    this.name = "NoShiftConfiguredError";
  }
}

export async function getShiftsFromDb(): Promise<ShiftInfo[]> {
  const shifts = await prisma.shift.findMany({ orderBy: { startHour: "asc" } });
  return shifts.map((s) => ({
    id: s.id,
    name: s.name,
    startHour: s.startHour,
    endHour: s.endHour,
  }));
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
