export type ShiftCode = "A" | "B" | "C";

export const SHIFT_SHORT_NAMES: Record<ShiftCode, string> = {
  A: "Morning",
  B: "Evening",
  C: "Night",
};

export const SHIFT_CLOCK_LABELS: Record<ShiftCode, string> = {
  A: "Shift - A (7:00 AM - 3:00 PM)",
  B: "Shift - B (3:00 PM - 11:00 PM)",
  C: "Shift - C (11:00 PM - 7:00 AM)",
};

export function shiftCodeFromHour(hour: number): ShiftCode {
  if (hour >= 7 && hour < 15) return "A";
  if (hour >= 15 && hour < 23) return "B";
  return "C";
}

