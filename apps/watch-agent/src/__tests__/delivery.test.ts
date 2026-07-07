import { afterEach, describe, expect, it } from "vitest";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { EventQueue } from "../queue";
import { DeliveryLoop } from "../delivery";
import type { ApiClient, PostResult } from "../api";
import type { AgentConfig } from "../config";

function makeConfig(over: Partial<AgentConfig> = {}): AgentConfig {
  return {
    queueBatchSize: 25,
    queueFlushMs: 10,
  } as AgentConfig & typeof over;
}

class FakeApi {
  posted: AgentEventPayload[][] = [];
  private failures: number;
  constructor(failuresBeforeSuccess = 0) {
    this.failures = failuresBeforeSuccess;
  }
  async postEvents(events: AgentEventPayload[]): Promise<PostResult> {
    if (this.failures > 0) {
      this.failures -= 1;
      return { ok: false, status: 503, error: "unavailable" };
    }
    this.posted.push(events);
    return { ok: true, status: 200 };
  }
}

let counter = 0;
function event(orderId: string): AgentEventPayload {
  counter += 1;
  return {
    eventId: `evt-${counter}`,
    orderId,
    orderPath: `/orders/${orderId}`,
    eventType: "file_created",
    filePath: `/orders/${orderId}/file-${counter}.jpg`,
    fileName: `file-${counter}.jpg`,
    occurredAt: new Date().toISOString(),
  };
}

let queue: EventQueue | null = null;
afterEach(() => {
  queue?.close();
  queue = null;
});

function makeQueue(initialRetryMs = 0) {
  return new EventQueue({
    dbPath: ":memory:",
    maxAttempts: 3,
    initialRetryMs,
    maxRetryMs: 60_000,
    deadLetterRetentionMs: 60_000,
  });
}

describe("DeliveryLoop.flushOnce", () => {
  it("delivers pending events and clears them from the queue", async () => {
    queue = makeQueue();
    const api = new FakeApi();
    const loop = new DeliveryLoop(queue, api as unknown as ApiClient, makeConfig());

    queue.enqueue(event("A"));
    queue.enqueue(event("B"));

    const result = await loop.flushOnce();
    expect(result.delivered).toBe(2);
    expect(queue.stats().pending).toBe(0);
    expect(loop.lastSuccessfulIngestAt).not.toBeNull();
  });

  it("retries after a transport failure and preserves per-order order", async () => {
    queue = makeQueue(0);
    const api = new FakeApi(1); // first POST fails, rest succeed
    const loop = new DeliveryLoop(queue, api as unknown as ApiClient, makeConfig());

    const a1 = event("A");
    const a2 = event("A");
    queue.enqueue(a1);
    queue.enqueue(a2);

    // First flush: A1 is the frontier; POST fails -> stays pending.
    let result = await loop.flushOnce();
    expect(result.failed).toBe(1);
    expect(queue.stats().pending).toBe(2);

    // Second flush: A1 retried and delivered first.
    result = await loop.flushOnce();
    expect(result.delivered).toBe(1);

    // Third flush: now A2 becomes deliverable.
    result = await loop.flushOnce();
    expect(result.delivered).toBe(1);
    expect(queue.stats().pending).toBe(0);

    const deliveredIds = api.posted.flat().map((e) => e.eventId);
    expect(deliveredIds).toEqual([a1.eventId, a2.eventId]);
  });

  it("does nothing when the queue is empty", async () => {
    queue = makeQueue();
    const api = new FakeApi();
    const loop = new DeliveryLoop(queue, api as unknown as ApiClient, makeConfig());
    const result = await loop.flushOnce();
    expect(result).toEqual({ delivered: 0, failed: 0 });
  });

  it("invokes onRecovered after success following a transport failure", async () => {
    queue = makeQueue();
    const api = new FakeApi(1);
    const loop = new DeliveryLoop(queue, api as unknown as ApiClient, makeConfig());
    let recovered = 0;
    loop.onRecovered = () => {
      recovered += 1;
    };

    queue.enqueue(event("A"));
    await loop.flushOnce();
    expect(recovered).toBe(0);

    await loop.flushOnce();
    expect(recovered).toBe(1);
  });
});
