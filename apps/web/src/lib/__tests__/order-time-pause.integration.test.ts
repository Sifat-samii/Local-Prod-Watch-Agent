import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "../db";
import {
  pauseOrderTimeTracking,
  resumeOrderTimeTracking,
} from "../order-time-pause";
import { deleteTestOrderById } from "./test-db-cleanup";

describe("order time tracking pause/resume", () => {
  const createdOrderIds: string[] = [];
  let actorUserId: string | undefined;

  afterEach(async () => {
    for (const id of createdOrderIds.splice(0)) {
      await deleteTestOrderById(id);
    }
  });

  async function actorId() {
    if (actorUserId) return actorUserId;
    const user = await prisma.user.findFirst({ select: { id: true } });
    if (!user) throw new Error("No user in test database");
    actorUserId = user.id;
    return actorUserId;
  }

  async function createInProgressOrder() {
    const order = await prisma.order.create({
      data: {
        folderName: `Pause Test ${Date.now()}`,
        folderPath: `C:\\tmp\\pause-test-${Date.now()}`,
        avgEditMinutes: 5,
        status: "in_progress",
        totalImageCount: 1,
      },
    });
    createdOrderIds.push(order.id);
    return order;
  }

  it("pauses and resumes an in_progress order", async () => {
    const order = await createInProgressOrder();
    const userId = await actorId();
    const paused = await pauseOrderTimeTracking({
      orderId: order.id,
      actorUserId: userId,
      actorName: "tester",
      requestId: "req-1",
    });
    expect(paused.timeTrackingPausedAt).not.toBeNull();
    const open = await prisma.orderTimePause.findFirst({
      where: { orderId: order.id, resumedAt: null },
    });
    expect(open).not.toBeNull();

    const resumed = await resumeOrderTimeTracking({
      orderId: order.id,
      actorUserId: userId,
      actorName: "tester",
      requestId: "req-2",
    });
    expect(resumed.timeTrackingPausedAt).toBeNull();
    const stillOpen = await prisma.orderTimePause.findFirst({
      where: { orderId: order.id, resumedAt: null },
    });
    expect(stillOpen).toBeNull();
  });

  it("rejects double pause and resume when not paused", async () => {
    const order = await createInProgressOrder();
    const userId = await actorId();
    await pauseOrderTimeTracking({
      orderId: order.id,
      actorUserId: userId,
      actorName: "tester",
      requestId: "req-1",
    });
    await expect(
      pauseOrderTimeTracking({
        orderId: order.id,
        actorUserId: userId,
        actorName: "tester",
        requestId: "req-2",
      })
    ).rejects.toThrow(/already paused/i);

    await resumeOrderTimeTracking({
      orderId: order.id,
      actorUserId: userId,
      actorName: "tester",
      requestId: "req-3",
    });
    await expect(
      resumeOrderTimeTracking({
        orderId: order.id,
        actorUserId: userId,
        actorName: "tester",
        requestId: "req-4",
      })
    ).rejects.toThrow(/not paused/i);
  });

  it("rejects pause when not_started", async () => {
    const order = await prisma.order.create({
      data: {
        folderName: `Pause NS ${Date.now()}`,
        folderPath: `C:\\tmp\\pause-ns-${Date.now()}`,
        avgEditMinutes: 5,
        status: "not_started",
        totalImageCount: 0,
      },
    });
    createdOrderIds.push(order.id);
    const userId = await actorId();
    await expect(
      pauseOrderTimeTracking({
        orderId: order.id,
        actorUserId: userId,
        actorName: "tester",
        requestId: "req-1",
      })
    ).rejects.toThrow(/not eligible/i);
  });
});
