import { prisma } from "./db";
import type { ParsedAdminFilters } from "./admin-filters";
import { buildPerformanceReport } from "./performance-report";
import { getShiftRosterState } from "./weekly-shift-roster-import";

const SHIFT_CODE_BY_ID: Record<string, "A" | "B" | "C"> = {
  morning: "A",
  evening: "B",
  night: "C",
};

export type RosterComparisonRow = {
  employeeId: string;
  name: string;
  scheduledShift: string | null;
  onRoster: boolean;
  hadActivity: boolean;
  filesSubmitted: number;
  filesQcCompleted: number;
  paceStatus: string | null;
  designation: string | null;
  mismatch: "absent" | "unexpected" | null;
};

export async function buildRosterComparisonReport(parsed: ParsedAdminFilters) {
  const window = parsed.shiftWindow;
  if (!window) return null;

  const shiftCode = SHIFT_CODE_BY_ID[window.shift.id];

  const [rosterState, report, rosterRows] = await Promise.all([
    getShiftRosterState(prisma),
    buildPerformanceReport({
      workDate: parsed.filters.workDate,
      shiftId: parsed.filters.shiftId,
    }),
    prisma.weeklyShiftAssignment.findMany({
      where: {
        shiftStartAt: { lt: window.windowEnd },
        shiftEndAt: { gt: window.windowStart },
        ...(shiftCode ? { shiftCode } : {}),
      },
      select: {
        employeeId: true,
        employeeName: true,
        shiftCode: true,
        shiftName: true,
        shiftStartAt: true,
        shiftEndAt: true,
      },
    }),
  ]);

  const scheduledMap = new Map<string, (typeof rosterRows)[number]>();
  for (const row of rosterRows) {
    if (!scheduledMap.has(row.employeeId)) scheduledMap.set(row.employeeId, row);
  }

  const activeEmployees = (report?.employees ?? []).filter(
    (employee) =>
      employee.filesSubmitted +
        employee.filesQcCompleted +
        employee.filesStarted +
        employee.filesActive >
      0
  );
  const activeById = new Map(
    activeEmployees
      .filter((employee) => employee.employeeId)
      .map((employee) => [employee.employeeId!, employee])
  );

  const rows: RosterComparisonRow[] = [];
  const seen = new Set<string>();

  for (const [employeeId, roster] of scheduledMap) {
    const perf = activeById.get(employeeId);
    const hadActivity = !!perf;
    rows.push({
      employeeId,
      name: roster.employeeName,
      scheduledShift: roster.shiftCode,
      onRoster: true,
      hadActivity,
      filesSubmitted: perf?.filesSubmitted ?? 0,
      filesQcCompleted: perf?.filesQcCompleted ?? 0,
      paceStatus: perf?.paceStatus ?? null,
      designation: perf?.designation ?? null,
      mismatch: hadActivity ? null : "absent",
    });
    seen.add(employeeId);
  }

  for (const perf of activeEmployees) {
    if (!perf.employeeId || seen.has(perf.employeeId)) continue;
    rows.push({
      employeeId: perf.employeeId,
      name: perf.name,
      scheduledShift: perf.rosterShift,
      onRoster: false,
      hadActivity: true,
      filesSubmitted: perf.filesSubmitted,
      filesQcCompleted: perf.filesQcCompleted,
      paceStatus: perf.paceStatus,
      designation: perf.designation,
      mismatch: "unexpected",
    });
  }

  rows.sort((a, b) => a.name.localeCompare(b.name));

  return {
    rosterState,
    window: {
      windowStart: window.windowStart.toISOString(),
      windowEnd: window.windowEnd.toISOString(),
    },
    shift: window.shift,
    workDate: parsed.filters.workDate,
    kpis: {
      scheduled: scheduledMap.size,
      active: activeEmployees.length,
      absent: rows.filter((row) => row.mismatch === "absent").length,
      unexpected: rows.filter((row) => row.mismatch === "unexpected").length,
    },
    rows,
  };
}
