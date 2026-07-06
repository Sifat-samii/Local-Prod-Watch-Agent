import type { ParsedAdminFilters } from "./admin-filters";
import type { ShiftWindow } from "./shift-window";
import {
  getOvertimeSessionsForWorkDate,
  serializeOvertimeSession,
} from "./overtime-tracking";
import { rowsToCsv } from "./csv-export";

const SHIFT_CODE_BY_ID: Record<string, string> = {
  morning: "A",
  evening: "B",
  night: "C",
};

export type OvertimeStatusFilter = "all" | "active" | "ended" | "approved";

export type SerializedOvertimeSession = ReturnType<typeof serializeOvertimeSession>;

function sessionMatchesShiftWindow(
  session: Awaited<ReturnType<typeof getOvertimeSessionsForWorkDate>>[number],
  window: ShiftWindow
): boolean {
  const shiftCode = SHIFT_CODE_BY_ID[window.shift.id];
  if (
    session.scheduledShiftId === shiftCode ||
    session.scheduledShiftId === window.shift.id
  ) {
    return true;
  }
  return (
    session.scheduledStartAt < window.windowEnd &&
    session.scheduledEndAt > window.windowStart
  );
}

export async function buildAdminOvertimeReport(
  parsed: ParsedAdminFilters,
  statusFilter: OvertimeStatusFilter = "all"
) {
  const workDate = parsed.filters.workDate;
  let sessions = await getOvertimeSessionsForWorkDate(workDate);

  if (parsed.shiftWindow) {
    sessions = sessions.filter((session) =>
      sessionMatchesShiftWindow(session, parsed.shiftWindow!)
    );
  }

  if (statusFilter !== "all") {
    sessions = sessions.filter((session) => session.status === statusFilter);
  }

  const serialized = sessions.map(serializeOvertimeSession);

  return {
    workDate,
    shift: parsed.shiftWindow?.shift ?? null,
    window: parsed.shiftWindow
      ? {
          windowStart: parsed.shiftWindow.windowStart.toISOString(),
          windowEnd: parsed.shiftWindow.windowEnd.toISOString(),
        }
      : null,
    kpis: {
      active: serialized.filter((session) => session.status === "active").length,
      ended: serialized.filter((session) => session.status === "ended").length,
      approved: serialized.filter((session) => session.status === "approved").length,
      totalOvertimeSeconds: serialized.reduce(
        (sum, session) => sum + session.totalOvertimeSeconds,
        0
      ),
    },
    sessions: serialized,
  };
}

export function approvedOvertimeToCsv(sessions: SerializedOvertimeSession[]): string {
  const approved = sessions.filter((session) => session.status === "approved");
  return rowsToCsv(
    [
      "Employee ID",
      "Employee Name",
      "Work Date",
      "Scheduled Shift",
      "OT Started",
      "OT Ended",
      "Production (min)",
      "QC (min)",
      "Total OT (min)",
      "Approved At",
      "Notes",
    ],
    approved.map((session) => [
      session.employeeId,
      session.employeeName,
      session.workDate,
      session.scheduledShiftId ?? "",
      session.overtimeStartedAt,
      session.overtimeEndedAt ?? "",
      Math.round(session.totalProductionSeconds / 60),
      Math.round(session.totalQcSeconds / 60),
      Math.round(session.totalOvertimeSeconds / 60),
      session.approvedAt ?? "",
      session.notes ?? "",
    ])
  );
}
