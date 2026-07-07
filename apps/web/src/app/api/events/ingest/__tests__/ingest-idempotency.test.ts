import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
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

  beforeAll(() => {
    process.env.AGENT_API_KEY = AGENT_KEY;
  });

  afterEach(async () => {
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
      data: { eventId, eventType: "file_created", orderId: "nonexistent-order" },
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
