import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { deleteOrderById } from "@/lib/delete-order";
import { deleteTestOrderById } from "@/lib/__tests__/test-db-cleanup";

describe("deleteOrderById", () => {
  const orderIds: string[] = [];
  const overtimeSessionIds: string[] = [];
  const employeeIds: string[] = [];

  afterEach(async () => {
    for (const orderId of orderIds.splice(0)) {
      await deleteTestOrderById(orderId);
    }
    for (const sessionId of overtimeSessionIds.splice(0)) {
      await prisma.overtimeActivity.deleteMany({ where: { overtimeSessionId: sessionId } });
      await prisma.overtimeSession.deleteMany({ where: { id: sessionId } });
    }
    if (employeeIds.length > 0) {
      await prisma.employee.deleteMany({
        where: { employeeId: { in: employeeIds.splice(0) } },
      });
    }
  });

  it("deletes restricted overtime activities and recalculates the shared session", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const employeeId = `delete-order-${suffix}`;
    employeeIds.push(employeeId);

    await prisma.employee.create({
      data: {
        employeeId,
        name: "Delete Order Test Employee",
        designation: "Designer",
      },
    });

    const [orderToDelete, remainingOrder] = await Promise.all([
      prisma.order.create({
        data: {
          folderName: `Delete order ${suffix}`,
          folderPath: `test://delete-order/${suffix}`,
          avgEditMinutes: 10,
        },
      }),
      prisma.order.create({
        data: {
          folderName: `Remaining order ${suffix}`,
          folderPath: `test://remaining-order/${suffix}`,
          avgEditMinutes: 10,
        },
      }),
    ]);
    orderIds.push(orderToDelete.id, remainingOrder.id);

    const now = new Date();
    const session = await prisma.overtimeSession.create({
      data: {
        employeeId,
        employeeName: "Delete Order Test Employee",
        workDate: "2099-01-01",
        scheduledStartAt: now,
        scheduledEndAt: now,
        overtimeStartedAt: now,
        totalProductionSeconds: 300,
        totalOvertimeSeconds: 300,
      },
    });
    overtimeSessionIds.push(session.id);

    await prisma.overtimeActivity.createMany({
      data: [
        {
          overtimeSessionId: session.id,
          orderId: orderToDelete.id,
          activityType: "production",
          startedAt: now,
          endedAt: now,
          durationSeconds: 100,
        },
        {
          overtimeSessionId: session.id,
          orderId: remainingOrder.id,
          activityType: "production",
          startedAt: now,
          endedAt: now,
          durationSeconds: 200,
        },
      ],
    });

    const result = await deleteOrderById(orderToDelete.id);

    expect(result?.folderName).toBe(orderToDelete.folderName);
    expect(await prisma.order.findUnique({ where: { id: orderToDelete.id } })).toBeNull();
    expect(await prisma.overtimeActivity.count({ where: { orderId: orderToDelete.id } })).toBe(0);

    const updatedSession = await prisma.overtimeSession.findUnique({
      where: { id: session.id },
    });
    expect(updatedSession?.totalProductionSeconds).toBe(200);
    expect(updatedSession?.totalQcSeconds).toBe(0);
    expect(updatedSession?.totalOvertimeSeconds).toBe(200);
  });
});
