import { afterEach, describe, expect, it } from "vitest";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { EventQueue } from "../queue";

let queue: EventQueue | null = null;
afterEach(() => {
  queue?.close();
  queue = null;
});

function makeQueue(maxAttempts = 1) {
  return new EventQueue({
    dbPath: ":memory:",
    maxAttempts,
    initialRetryMs: 0,
    maxRetryMs: 1_000,
    deadLetterRetentionMs: 60_000,
  });
}

let uid = 0;
function event(orderId: string): AgentEventPayload {
  uid += 1;
  return {
    eventId: `dlq-${uid}`,
    orderId,
    orderPath: `/orders/${orderId}`,
    eventType: "file_created",
    filePath: `/orders/${orderId}/f-${uid}.jpg`,
    fileName: `f-${uid}.jpg`,
    occurredAt: new Date().toISOString(),
  };
}

function deadLetter(queue: EventQueue, orderId: string): string {
  const e = event(orderId);
  queue.enqueue(e);
  queue.markFailed([e.eventId!], "boom"); // maxAttempts=1 -> straight to dead
  return e.eventId!;
}

describe("dead-letter management", () => {
  it("lists dead-letter events", () => {
    queue = makeQueue();
    deadLetter(queue, "A");
    deadLetter(queue, "B");
    const rows = queue.listDeadLetters();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.status === "dead")).toBe(true);
  });

  it("replays selected dead letters back to pending", () => {
    queue = makeQueue();
    const id1 = deadLetter(queue, "A");
    deadLetter(queue, "B");

    const replayed = queue.replayDeadLetters([id1]);
    expect(replayed).toBe(1);
    expect(queue.stats()).toEqual({ pending: 1, dead: 1 });

    const claimable = queue.claimBatch(10);
    expect(claimable.map((c) => c.id)).toContain(id1);
  });

  it("replays all dead letters when no ids given", () => {
    queue = makeQueue();
    deadLetter(queue, "A");
    deadLetter(queue, "B");
    expect(queue.replayDeadLetters()).toBe(2);
    expect(queue.stats()).toEqual({ pending: 2, dead: 0 });
  });

  it("purges dead letters", () => {
    queue = makeQueue();
    const id1 = deadLetter(queue, "A");
    deadLetter(queue, "B");
    expect(queue.purgeDeadLetters([id1])).toBe(1);
    expect(queue.stats().dead).toBe(1);
    expect(queue.purgeDeadLetters()).toBe(1);
    expect(queue.stats().dead).toBe(0);
  });
});
