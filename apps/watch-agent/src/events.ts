import { randomUUID } from "crypto";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import type { AgentConfig } from "./config";
import type { WatchEntry } from "./types";

type RequiredEventFields = Pick<AgentEventPayload, "eventType" | "filePath" | "fileName">;

/**
 * Builds a fully-populated agent event. Every event gets a stable `eventId`
 * (UUID) so the server can dedupe safely across retries, plus detection
 * metadata used for observability and idempotency.
 */
export function createEventFactory(config: Pick<AgentConfig, "hostname">) {
  return function makeEvent(
    entry: WatchEntry,
    partial: Partial<AgentEventPayload> & RequiredEventFields
  ): AgentEventPayload {
    const now = new Date().toISOString();
    return {
      eventId: randomUUID(),
      orderId: entry.orderId,
      orderPath: entry.orderPath,
      workstationName: config.hostname,
      detectedAt: now,
      occurredAt: now,
      ...partial,
    };
  };
}

export type MakeEvent = ReturnType<typeof createEventFactory>;
