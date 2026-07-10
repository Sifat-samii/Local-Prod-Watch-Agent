import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { EventQueue } from "../queue";

function makeQueue(overrides: Partial<ConstructorParameters<typeof EventQueue>[0]> = {}) {
  return new EventQueue({
    dbPath: ":memory:",
    maxAttempts: 3,
    initialRetryMs: 1_000,
    maxRetryMs: 60_000,
    deadLetterRetentionMs: 7 * 24 * 60 * 60 * 1_000,
    ...overrides,
  });
}

let counter = 0;
function event(orderId: string, over: Partial<AgentEventPayload> = {}): AgentEventPayload {
  counter += 1;
  return {
    eventId: `evt-${counter}`,
    orderId,
    orderPath: `/orders/${orderId}`,
    eventType: "file_created",
    filePath: `/orders/${orderId}/file-${counter}.jpg`,
    fileName: `file-${counter}.jpg`,
    occurredAt: new Date().toISOString(),
    ...over,
  };
}

let queue: EventQueue | null = null;
afterEach(() => {
  queue?.close();
  queue = null;
});

describe("EventQueue.enqueue", () => {
  it("assigns increasing per-order sequences", () => {
    queue = makeQueue();
    expect(queue.enqueue(event("A"))).toBe(1);
    expect(queue.enqueue(event("A"))).toBe(2);
    expect(queue.enqueue(event("B"))).toBe(1);
    expect(queue.enqueue(event("A"))).toBe(3);
    expect(queue.stats().pending).toBe(4);
  });

  it("ignores duplicate eventIds", () => {
    queue = makeQueue();
    const e = event("A");
    queue.enqueue(e);
    queue.enqueue(e);
    expect(queue.stats().pending).toBe(1);
  });
});

describe("EventQueue.claimBatch", () => {
  it("returns a same-order burst in one FIFO batch", () => {
    queue = makeQueue();
    const first = event("A");
    const second = event("A");
    queue.enqueue(first);
    queue.enqueue(second);
    queue.enqueue(event("B"));

    const batch = queue.claimBatch(10);
    expect(batch).toHaveLength(3);
    expect(batch.filter((entry) => entry.orderId === "A").map((entry) => entry.id)).toEqual([
      first.eventId,
      second.eventId,
    ]);
  });

  it("advances to the next chunk after a batch limit", () => {
    queue = makeQueue();
    const first = event("A");
    const second = event("A");
    queue.enqueue(first);
    queue.enqueue(second);

    let batch = queue.claimBatch(1);
    expect(batch).toHaveLength(1);
    expect(batch[0]!.id).toBe(first.eventId);

    queue.markDelivered([first.eventId!]);

    batch = queue.claimBatch(10);
    expect(batch).toHaveLength(1);
    expect(batch[0]!.id).toBe(second.eventId);
  });

  it("respects the batch limit", () => {
    queue = makeQueue();
    queue.enqueue(event("A"));
    queue.enqueue(event("B"));
    queue.enqueue(event("C"));
    expect(queue.claimBatch(2)).toHaveLength(2);
  });
});

describe("EventQueue.markFailed", () => {
  it("schedules a backoff retry and blocks the event until due", () => {
    queue = makeQueue();
    const e = event("A");
    queue.enqueue(e);

    const now = new Date("2026-01-01T00:00:00Z");
    queue.markFailed([e.eventId!], "boom", now);

    // Not due immediately after failure.
    expect(queue.claimBatch(10, new Date(now.getTime() + 500))).toHaveLength(0);
    // Due after the initial retry delay.
    expect(queue.claimBatch(10, new Date(now.getTime() + 2_000))).toHaveLength(1);
  });

  it("keeps per-order ordering: a failed event blocks later ones", () => {
    queue = makeQueue();
    const first = event("A");
    const second = event("A");
    queue.enqueue(first);
    queue.enqueue(second);

    const now = new Date("2026-01-01T00:00:00Z");
    queue.markFailed([first.eventId!], "boom", now);

    expect(queue.claimBatch(10, new Date(now.getTime() + 500))).toHaveLength(0);

    const batch = queue.claimBatch(10, new Date(now.getTime() + 2_000));
    expect(batch.map((entry) => entry.id)).toEqual([first.eventId, second.eventId]);
  });

  it("moves events to dead-letter after maxAttempts", () => {
    queue = makeQueue({ maxAttempts: 2 });
    const e = event("A");
    queue.enqueue(e);

    let now = new Date("2026-01-01T00:00:00Z");
    queue.markFailed([e.eventId!], "boom", now); // attempts=1 -> pending
    expect(queue.stats().pending).toBe(1);

    now = new Date(now.getTime() + 5_000);
    queue.markFailed([e.eventId!], "boom", now); // attempts=2 -> dead
    expect(queue.stats()).toEqual({ pending: 0, dead: 1 });
    expect(queue.claimBatch(10, new Date(now.getTime() + 60_000))).toHaveLength(0);
  });
});

describe("EventQueue.pruneDeadLetters", () => {
  it("removes dead-letter events older than the retention window", () => {
    queue = makeQueue({ maxAttempts: 1, deadLetterRetentionMs: 1_000 });
    const e = event("A");
    queue.enqueue(e);
    queue.markFailed([e.eventId!], "boom");
    expect(queue.stats().dead).toBe(1);

    const later = new Date(Date.now() + 10_000);
    expect(queue.pruneDeadLetters(later)).toBe(1);
    expect(queue.stats().dead).toBe(0);
  });
});

describe("EventQueue persistence (crash recovery)", () => {
  it("recovers pending events from disk after reopening", () => {
    const dbPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "agent-queue-")), "queue.db");

    const q1 = new EventQueue({
      dbPath,
      maxAttempts: 3,
      initialRetryMs: 1_000,
      maxRetryMs: 60_000,
      deadLetterRetentionMs: 1_000,
    });
    q1.enqueue(event("A"));
    q1.enqueue(event("A"));
    expect(q1.stats().pending).toBe(2);
    q1.close();

    const q2 = new EventQueue({
      dbPath,
      maxAttempts: 3,
      initialRetryMs: 1_000,
      maxRetryMs: 60_000,
      deadLetterRetentionMs: 1_000,
    });
    expect(q2.stats().pending).toBe(2);
    // Sequence continues from persisted state.
    expect(q2.enqueue(event("A"))).toBe(3);
    q2.close();
  });
});
