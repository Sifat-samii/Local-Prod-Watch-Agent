import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { ApiClient } from "../api";

afterEach(() => {
  vi.unstubAllGlobals();
});

function event(): AgentEventPayload {
  return {
    eventId: "timeout-event",
    orderId: "order-1",
    orderPath: "C:/orders/order-1",
    eventType: "file_created",
    filePath: "C:/orders/order-1/photo.jpg",
    fileName: "photo.jpg",
    occurredAt: new Date().toISOString(),
  };
}

describe("ApiClient", () => {
  it("aborts a stalled ingest request at the configured deadline", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        })
      )
    );
    const api = new ApiClient({
      apiUrl: "http://localhost:3000",
      agentKey: "test-key",
      requestTimeoutMs: 10,
    });

    const result = await api.postEvents([event()]);

    expect(result.ok).toBe(false);
    expect(result.status).toBe(0);
  });

  it("normalizes a trailing slash in the configured API URL", async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify({ watches: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    const api = new ApiClient({
      apiUrl: "http://localhost:3000/",
      agentKey: "test-key",
      requestTimeoutMs: 1_000,
    });

    await api.fetchWatches();

    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:3000/api/events/ingest");
  });
});
