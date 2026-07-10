import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  disableAgentWatchForOrder,
  disableAgentWatchesForMainOrder,
  getActiveWatches,
  registerWatch,
} from "../event-router";
import {
  deleteTestMainOrderById,
  deleteTestOrderById,
} from "./test-db-cleanup";

const createdOrderIds: string[] = [];
const createdMainOrderIds: string[] = [];

function uniquePath(label: string) {
  return `Z:/agent-watch-lifecycle/${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

async function createTestMainOrder() {
  const mainOrder = await prisma.mainOrder.create({
    data: {
      mainFolderName: "Agent Watch Main",
      mainFolderPath: uniquePath("main"),
      clientName: "Agent Watch Client",
      status: "in_progress",
    },
  });
  createdMainOrderIds.push(mainOrder.id);
  return mainOrder;
}

async function createTestOrder(mainOrderId?: string | null) {
  const order = await prisma.order.create({
    data: {
      folderName: "Agent Watch Category",
      folderPath: uniquePath("category"),
      clientName: "Agent Watch Client",
      imageCategory: "Retouch",
      orderCategoryName: "Retouch",
      status: "in_progress",
      avgEditMinutes: 10,
      totalImageCount: 1,
      mainOrderId: mainOrderId ?? null,
    },
  });
  createdOrderIds.push(order.id);
  return order;
}

afterEach(async () => {
  while (createdMainOrderIds.length > 0) {
    const id = createdMainOrderIds.pop()!;
    await deleteTestMainOrderById(id);
  }
  while (createdOrderIds.length > 0) {
    const id = createdOrderIds.pop()!;
    await deleteTestOrderById(id);
  }
});

describe("agent watch lifecycle", () => {
  it("disables the watch for a single category order", async () => {
    const order = await createTestOrder();
    await registerWatch(order.id, order.folderPath);

    await disableAgentWatchForOrder(order.id);

    const watch = await prisma.agentWatch.findUnique({ where: { orderId: order.id } });
    expect(watch?.active).toBe(false);
  });

  it("disables watches for every category under a main order", async () => {
    const mainOrder = await createTestMainOrder();
    const first = await createTestOrder(mainOrder.id);
    const second = await createTestOrder(mainOrder.id);
    await registerWatch(first.id, first.folderPath);
    await registerWatch(second.id, second.folderPath);

    await disableAgentWatchesForMainOrder(mainOrder.id);

    const watches = await prisma.agentWatch.findMany({
      where: { orderId: { in: [first.id, second.id] } },
      orderBy: { orderId: "asc" },
    });
    expect(watches.map((watch) => watch.active)).toEqual([false, false]);
  });

  it("getActiveWatches excludes disabled watches", async () => {
    const order = await createTestOrder();
    await registerWatch(order.id, order.folderPath);
    await disableAgentWatchForOrder(order.id);

    const watches = await getActiveWatches();

    expect(watches.some((watch) => watch.orderId === order.id)).toBe(false);
  });

  it("registerWatch re-enables a disabled watch", async () => {
    const order = await createTestOrder();
    await registerWatch(order.id, order.folderPath);
    await disableAgentWatchForOrder(order.id);

    await registerWatch(order.id, order.folderPath);

    const watch = await prisma.agentWatch.findUnique({ where: { orderId: order.id } });
    expect(watch?.active).toBe(true);
  });
});
