import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import path from "path";
import { prisma } from "@/lib/db";
import { deleteTestOrderById } from "@/lib/__tests__/test-db-cleanup";
import { POST } from "../route";

const AGENT_KEY = "test-agent-key";

function ingestRequest(events: unknown[]) {
  return new NextRequest("http://localhost/api/events/ingest", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-agent-key": AGENT_KEY,
    },
    body: JSON.stringify({ events }),
  });
}

describe("ingest idempotency", () => {
  const createdEventIds: string[] = [];
  const createdOrderIds: string[] = [];

  beforeAll(() => {
    process.env.AGENT_API_KEY = AGENT_KEY;
  });

  afterEach(async () => {
    for (const orderId of createdOrderIds.splice(0)) {
      await deleteTestOrderById(orderId);
    }
    if (createdEventIds.length > 0) {
      await prisma.processedAgentEvent.deleteMany({
        where: { eventId: { in: createdEventIds.splice(0) } },
      });
    }
  });

  it("short-circuits an event whose eventId was already processed", async () => {
    const eventId = `dup-${Date.now()}`;
    createdEventIds.push(eventId);
    await prisma.processedAgentEvent.create({
      data: { eventId, eventType: "file_created", orderId: null },
    });

    const res = await POST(
      ingestRequest([
        {
          eventId,
          orderId: "nonexistent-order",
          orderPath: "/tmp/order",
          eventType: "file_created",
          filePath: "/tmp/order/a.jpg",
          fileName: "a.jpg",
          occurredAt: new Date().toISOString(),
        },
      ])
    );

    const body = (await res.json()) as { ok: boolean; results: Array<{ duplicate?: boolean }> };
    expect(body.ok).toBe(true);
    expect(body.results[0]?.duplicate).toBe(true);
  });

  it("does not record events that failed to process", async () => {
    const eventId = `fail-${Date.now()}`;
    createdEventIds.push(eventId);

    const res = await POST(
      ingestRequest([
        {
          eventId,
          orderId: "nonexistent-order",
          orderPath: "/tmp/order",
          eventType: "file_created",
          filePath: "/tmp/order/a.jpg",
          fileName: "a.jpg",
          occurredAt: new Date().toISOString(),
        },
      ])
    );

    const body = (await res.json()) as { ok: boolean; results: Array<{ ok: boolean }> };
    expect(body.ok).toBe(true);
    expect(body.results[0]?.ok).toBe(false);

    const recorded = await prisma.processedAgentEvent.findUnique({ where: { eventId } });
    expect(recorded).toBeNull();
  });

  it("applies a multi-file move batch before returning one response", async () => {
    const shift = await prisma.shift.findFirst();
    if (!shift) throw new Error("Run pnpm db:seed before integration tests");

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const orderPath = path.resolve(`test-ingest-batch-${suffix}`);
    const designerName = "Abul Kalam_1474";
    const files = ["batch-one.jpg", "batch-two.jpg", "batch-three.jpg"];
    const order = await prisma.order.create({
      data: {
        folderName: `Ingest batch ${suffix}`,
        folderPath: orderPath,
        avgEditMinutes: 10,
        totalImageCount: files.length,
        shiftId: shift.id,
        assignedDesigners: {
          create: [{ designerName, shiftId: shift.id }],
        },
        workflowItems: {
          create: files.map((fileName) => ({
            baseName: fileName.replace(/\.[^.]+$/, ""),
            inventoryRelativePath: fileName,
            rawFileName: fileName,
            rawRelativePath: fileName,
            extension: "jpg",
            status: "not_started",
          })),
        },
      },
    });
    createdOrderIds.push(order.id);

    const occurredAt = new Date().toISOString();
    const events = files.map((fileName, index) => {
      const eventId = `batch-${suffix}-${index}`;
      createdEventIds.push(eventId);
      return {
        eventId,
        orderId: order.id,
        orderPath,
        eventType: "file_moved" as const,
        filePath: path.join(orderPath, designerName, fileName),
        fileName,
        fromPath: path.join(orderPath, fileName),
        toPath: path.join(orderPath, designerName, fileName),
        occurredAt,
      };
    });

    const res = await POST(ingestRequest(events));
    const body = (await res.json()) as { ok: boolean; results: Array<{ ok: boolean }> };

    expect(body.ok).toBe(true);
    expect(body.results).toHaveLength(files.length);
    expect(body.results.every((result) => result.ok)).toBe(true);
    expect(
      await prisma.workflowItem.count({
        where: { orderId: order.id, status: "in_progress" },
      })
    ).toBe(files.length);
    expect((await prisma.order.findUnique({ where: { id: order.id } }))?.status).toBe(
      "in_progress"
    );
  });

  it("rejects requests without a valid agent key", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/events/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-agent-key": "wrong" },
        body: JSON.stringify({ events: [] }),
      })
    );
    expect(res.status).toBe(401);
  });
});
