import { prisma } from "./db";
import { getCurrentShiftFromHour, getShiftHourBuckets, type ShiftInfo } from "./performance";

export async function getShifts(): Promise<ShiftInfo[]> {
  const shifts = await prisma.shift.findMany({ orderBy: { startHour: "asc" } });
  return shifts.map((s) => ({
    id: s.id,
    name: s.name,
    startHour: s.startHour,
    endHour: s.endHour,
  }));
}

export async function getCurrentShift(): Promise<ShiftInfo | null> {
  const shifts = await getShifts();
  const now = new Date();
  return getCurrentShiftFromHour(now.getHours(), shifts);
}

export async function getHourlyReportForShift(shiftId: string, date?: Date) {
  const shift = await prisma.shift.findUnique({ where: { id: shiftId } });
  if (!shift) return null;

  const refDate = date ?? new Date();
  const buckets = getShiftHourBuckets(shift.startHour, shift.endHour, refDate);

  const performances = await prisma.hourlyPerformance.findMany({
    where: {
      shiftId,
      hourStart: {
        gte: buckets[0]?.start,
        lt: buckets[buckets.length - 1]?.end,
      },
    },
    orderBy: [{ hourStart: "asc" }, { designerName: "asc" }],
  });

  const designers = [...new Set(performances.map((p) => p.designerName))];

  return { shift, buckets: buckets.map((b) => ({ ...b, start: b.start.toISOString(), end: b.end.toISOString() })), performances, designers };
}

export async function getOrderStats(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      workflowItems: { orderBy: { baseName: "asc" } },
      fileFlags: { orderBy: { createdAt: "desc" } },
      fileRevertLogs: { orderBy: { occurredAt: "desc" } },
      assignedDesigners: true,
      discoveredDesigners: true,
      workflowFolders: true,
    },
  });
  if (!order) return null;

  const completed = order.workflowItems.filter((w) => w.status === "completed").length;
  const progress = order.totalImageCount > 0 ? Math.round((completed / order.totalImageCount) * 100) : 0;

  return {
    order,
    completed,
    progress,
    workflowItems: order.workflowItems,
    fileFlags: order.fileFlags,
    fileRevertLogs: order.fileRevertLogs,
  };
}

export async function getEmployeeStats(search?: string) {
  const items = await prisma.workflowItem.findMany({
    where: search
      ? {
          OR: [
            { designerName: { contains: search } },
            { qcName: { contains: search } },
            { baseName: { contains: search } },
          ],
        }
      : undefined,
    include: { order: true, fileFlags: true },
  });

  const byDesigner = new Map<
    string,
    {
      designerName: string;
      filesCompleted: number;
      totalEditSeconds: number;
      errors: number;
      slowHours: number;
      proActiveHours: number;
      orders: Set<string>;
    }
  >();

  for (const item of items) {
    if (!item.designerName) continue;
    const key = item.designerName;
    if (!byDesigner.has(key)) {
      byDesigner.set(key, {
        designerName: key,
        filesCompleted: 0,
        totalEditSeconds: 0,
        errors: 0,
        slowHours: 0,
        proActiveHours: 0,
        orders: new Set(),
      });
    }
    const d = byDesigner.get(key)!;
    d.orders.add(item.orderId);
    if (item.status === "completed") {
      d.filesCompleted++;
      d.totalEditSeconds += item.editDurationSeconds ?? 0;
    }
    if (item.status === "error_file_name" || item.status === "critical_error") {
      d.errors++;
    }
  }

  const hourly = await prisma.hourlyPerformance.findMany();
  for (const h of hourly) {
    const d = byDesigner.get(h.designerName);
    if (!d) continue;
    if (h.status === "slow" && !h.complexEditExcused) d.slowHours++;
    if (h.status === "pro_active") d.proActiveHours++;
  }

  return [...byDesigner.values()]
    .filter((d) => !search || d.designerName.toLowerCase().includes(search.toLowerCase()))
    .map((d) => ({ ...d, orders: [...d.orders] }))
    .sort((a, b) => b.filesCompleted - a.filesCompleted);
}
