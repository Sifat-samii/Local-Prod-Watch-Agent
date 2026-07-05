import type { PrismaClient } from "@prisma/client";

export type EmployeeShiftAssignmentLabel = {
  label: string;
  weekLabel: string;
  startsAt: string;
  endsAt: string;
  realtime: boolean;
};

function formatShiftLabel(shiftCode: string): string {
  return `Shift ${shiftCode}`;
}

export async function getEmployeeShiftAssignmentLabels(
  prisma: PrismaClient,
  employeeIds: string[],
  now = new Date()
): Promise<Map<string, EmployeeShiftAssignmentLabel>> {
  const ids = [...new Set(employeeIds.filter(Boolean))];
  const labels = new Map<string, EmployeeShiftAssignmentLabel>();
  if (ids.length === 0) return labels;

  const active = await prisma.weeklyShiftAssignment.findMany({
    where: {
      employeeId: { in: ids },
      shiftStartAt: { lte: now },
      shiftEndAt: { gt: now },
    },
    orderBy: [{ shiftStartAt: "desc" }],
  });

  for (const row of active) {
    if (labels.has(row.employeeId)) continue;
    labels.set(row.employeeId, {
      label: formatShiftLabel(row.shiftCode),
      weekLabel: row.weekLabel,
      startsAt: row.shiftStartAt.toISOString(),
      endsAt: row.shiftEndAt.toISOString(),
      realtime: true,
    });
  }

  const missingIds = ids.filter((id) => !labels.has(id));
  if (missingIds.length === 0) return labels;

  const upcoming = await prisma.weeklyShiftAssignment.findMany({
    where: {
      employeeId: { in: missingIds },
      shiftStartAt: { gte: now },
    },
    orderBy: [{ shiftStartAt: "asc" }],
  });

  for (const row of upcoming) {
    if (labels.has(row.employeeId)) continue;
    labels.set(row.employeeId, {
      label: formatShiftLabel(row.shiftCode),
      weekLabel: row.weekLabel,
      startsAt: row.shiftStartAt.toISOString(),
      endsAt: row.shiftEndAt.toISOString(),
      realtime: false,
    });
  }

  return labels;
}

