import { afterEach, describe, expect, it } from "vitest";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { EventQueue } from "../queue";

let queue: EventQueue | null = null;
afterEach(() => {
  queue?.close();
  queue = null;
});

function makeQueue() {
  return new EventQueue({
    dbPath: ":memory:",
    maxAttempts: 20,
    initialRetryMs: 1_000,
    maxRetryMs: 300_000,
    deadLetterRetentionMs: 60_000,
  });
}

let uid = 0;
function event(orderId: string): AgentEventPayload {
  uid += 1;
  return {
    eventId: `evt-${uid}`,
    orderId,
    orderPath: `/orders/${orderId}`,
    eventType: "file_created",
    filePath: `/orders/${orderId}/f-${uid}.jpg`,
    fileName: `f-${uid}.jpg`,
    occurredAt: new Date().toISOString(),
  };
}

describe("EventQueue load / concurrency", () => {
  it("drains 50 orders x 20 events preserving per-order FIFO", () => {
    queue = makeQueue();
    const ORDERS = 50;
    const PER_ORDER = 20;

    // Interleave enqueues across orders to simulate concurrent activity.
    const enqueueOrder: string[] = [];
    for (let i = 0; i < PER_ORDER; i++) {
      for (let o = 0; o < ORDERS; o++) {
        const orderId = `order-${o}`;
        queue.enqueue(event(orderId));
        enqueueOrder.push(orderId);
      }
    }
    expect(queue.stats().pending).toBe(ORDERS * PER_ORDER);

    // Drain via the same claim/deliver contract the delivery loop uses.
    const deliveredPerOrder = new Map<string, string[]>();
    let iterations = 0;
    let total = 0;
    while (true) {
      const batch = queue.claimBatch(25);
      if (batch.length === 0) break;
      iterations += 1;
      for (const item of batch) {
        const list = deliveredPerOrder.get(item.orderId) ?? [];
        list.push(item.payload.eventId!);
        deliveredPerOrder.set(item.orderId, list);
      }
      queue.markDelivered(batch.map((b) => b.id));
      total += batch.length;
      expect(iterations).toBeLessThan(10_000); // guard against infinite loops
    }

    expect(total).toBe(ORDERS * PER_ORDER);
    expect(queue.stats().pending).toBe(0);

    // Each order's events must have been delivered in enqueue (FIFO) order.
    for (let o = 0; o < ORDERS; o++) {
      const orderId = `order-${o}`;
      const expected = enqueueOrder
        .map((_, idx) => idx)
        .filter((idx) => enqueueOrder[idx] === orderId);
      const delivered = deliveredPerOrder.get(orderId) ?? [];
      expect(delivered).toHaveLength(PER_ORDER);
      // eventIds are assigned in enqueue order, so ascending numeric suffix == FIFO.
      const suffixes = delivered.map((id) => Number(id.replace("evt-", "")));
      const sorted = [...suffixes].sort((a, b) => a - b);
      expect(suffixes).toEqual(sorted);
      expect(expected).toHaveLength(PER_ORDER);
    }
  });
});
