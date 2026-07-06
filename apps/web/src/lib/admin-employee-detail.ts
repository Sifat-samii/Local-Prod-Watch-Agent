import { prisma } from "./db";
import type { ParsedAdminFilters } from "./admin-filters";
import { buildPerformanceReport } from "./performance-report";
import {
  getOvertimeSessionsForWorkDate,
  serializeOvertimeSession,
} from "./overtime-tracking";

export async function buildAdminEmployeeDetail(
  employeeId: string,
  parsed: ParsedAdminFilters
) {
  const window = parsed.shiftWindow;
  if (!window) return null;

  const [employee, report, otSessions] = await Promise.all([
    prisma.employee.findUnique({
      where: { employeeId },
      select: {
        employeeId: true,
        name: true,
        designation: true,
        createdAt: true,
      },
    }),
    buildPerformanceReport({
      workDate: parsed.filters.workDate,
      shiftId: parsed.filters.shiftId,
    }),
    getOvertimeSessionsForWorkDate(parsed.filters.workDate),
  ]);

  const performance =
    report?.employees.find((row) => row.employeeId === employeeId) ?? null;

  const overtime = otSessions
    .filter((session) => session.employeeId === employeeId)
    .map(serializeOvertimeSession);

  return {
    employee,
    performance,
    overtime,
    window: {
      shiftId: window.shift.id,
      shiftName: window.shift.name,
      workDate: parsed.filters.workDate,
      windowStart: window.windowStart.toISOString(),
      windowEnd: window.windowEnd.toISOString(),
      isLive: report?.window.isLive ?? false,
    },
    filters: parsed.filters,
  };
}
