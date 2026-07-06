import { prisma } from "./db";
import { getShiftRosterState, type RosterWeekSummary } from "./weekly-shift-roster-import";

export type ShiftRosterDashboard = {
  activeWeekLabel: string | null;
  nextWeekLabel: string | null;
  updatedAt: string | null;
  active: RosterWeekSummary | null;
  next: RosterWeekSummary | null;
};

export async function getShiftRosterForDashboard(now = new Date()): Promise<ShiftRosterDashboard> {
  return getShiftRosterState(prisma, now);
}
