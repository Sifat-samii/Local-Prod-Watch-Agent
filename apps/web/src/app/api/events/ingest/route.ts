import { NextRequest, NextResponse } from "next/server";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import {
  getActiveWatches,
  routeAgentEvent,
  type AgentEventOrder,
  type RouteAgentEventResult,
} from "@/lib/event-router";
import { prisma } from "@/lib/db";
import { designerKeysMatch } from "@/lib/folder-utils";
import { publishWorkflowActivity } from "@/lib/publish-workflow-activity";
import { recalculateOrderStatus } from "@/lib/workflow-reset";

function debugEnabled() {
  const value = process.env.DEBUG_LOCAL_OPEN_FLOW;
  return !!value && ["true", "1", "yes", "on"].includes(value.trim().toLowerCase());
}

const PROCESSED_EVENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const INGEST_CONCURRENCY = 8;

type IngestResult = RouteAgentEventResult & { duplicate?: boolean };

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const output = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      output[index] = await fn(items[index]!);
    }
  });
  await Promise.all(workers);
  return output;
}

function canProcessConcurrently(events: AgentEventPayload[]): boolean {
  const supported = new Set(["file_created", "file_moved", "file_deleted"]);
  const fileKeys = new Set<string>();
  for (const event of events) {
    if (!supported.has(event.eventType) || !event.orderId || !event.fileName) return false;
    const baseName = event.fileName.replace(/\.[^.]+$/, "").toLowerCase();
    const key = `${event.orderId}:${baseName}`;
    if (fileKeys.has(key)) return false;
    fileKeys.add(key);
  }
  return true;
}

/** Best-effort, low-frequency cleanup of the idempotency ledger. */
async function pruneProcessedEvents() {
  if (Math.random() >= 0.02) return;
  try {
    const cutoff = new Date(Date.now() - PROCESSED_EVENT_RETENTION_MS);
    await prisma.processedAgentEvent.deleteMany({ where: { processedAt: { lt: cutoff } } });
  } catch {
    /* best effort */
  }
}

export async function POST(req: NextRequest) {
  const apiKey = req.headers.get("x-agent-key");
  if (apiKey !== process.env.AGENT_API_KEY) {
    return NextResponse.json({ error: "Invalid agent key" }, { status: 401 });
  }

  const body = (await req.json()) as AgentEventPayload | { events: AgentEventPayload[] };
  const events = "events" in body ? body.events : [body];

  const results = new Array<IngestResult>(events.length);
  const instantOrderIds = new Set<string>();
  const deferredOrderIds = new Set<string>();
  const affectedOrderIds = new Set<string>();
  const processedLedgerRows: Array<{
    eventId: string;
    eventType: string;
    orderId: string | null;
  }> = [];
  const deferStatusRecalculation = events.length > 1;
  const eventIds = [
    ...new Set(events.flatMap((event) => (event.eventId ? [event.eventId] : []))),
  ];
  const orderIds = [
    ...new Set(events.flatMap((event) => (event.orderId ? [event.orderId] : []))),
  ];
  const [processedEvents, eventOrders] = await Promise.all([
    eventIds.length > 0
      ? prisma.processedAgentEvent.findMany({
          where: { eventId: { in: eventIds } },
          select: { eventId: true },
        })
      : Promise.resolve([]),
    orderIds.length > 0
      ? prisma.order.findMany({
          where: { id: { in: orderIds } },
          select: { id: true, folderPath: true },
        })
      : Promise.resolve([]),
  ]);
  const processedEventIds = new Set(processedEvents.map((event) => event.eventId));
  const ordersById = new Map<string, AgentEventOrder>(
    eventOrders.map((order) => [order.id, order])
  );

  const queuedEvents: Array<{ event: AgentEventPayload; index: number }> = [];
  for (const [index, event] of events.entries()) {
    if (debugEnabled()) {
      console.log(JSON.stringify({ event: "api_ingest_payload_received", payload: event }));
    }

    // Idempotency is loaded once for the entire HTTP batch. Adding new IDs to
    // this set also deduplicates repeated IDs inside the same request.
    if (event.eventId && processedEventIds.has(event.eventId)) {
      results[index] = {
        ok: true,
        duplicate: true,
        skipped: true,
        refreshTier: "none" as const,
      };
      continue;
    }
    if (event.eventId) processedEventIds.add(event.eventId);
    queuedEvents.push({ event, index });
  }

  const routeQueuedEvent = async ({ event }: { event: AgentEventPayload }) => {
    const prefetchedOrder = event.orderId ? ordersById.get(event.orderId) ?? null : undefined;
    return routeAgentEvent(event, prefetchedOrder, { deferStatusRecalculation });
  };
  const routedResults = canProcessConcurrently(queuedEvents.map(({ event }) => event))
    ? await mapWithConcurrency(queuedEvents, INGEST_CONCURRENCY, routeQueuedEvent)
    : await mapWithConcurrency(queuedEvents, 1, routeQueuedEvent);

  for (const [queuedIndex, { event, index }] of queuedEvents.entries()) {
    const result = routedResults[queuedIndex]!;
    results[index] = result;

    if (event.eventId && result.ok) {
      processedLedgerRows.push({
        eventId: event.eventId,
        eventType: event.eventType,
        orderId: result.orderId ?? event.orderId ?? null,
      });
    }

    const refreshOrderId = result.orderId ?? event.orderId;
    if (result.ok && !result.skipped && refreshOrderId) {
      affectedOrderIds.add(refreshOrderId);
      if (result.refreshTier === "instant") {
        instantOrderIds.add(refreshOrderId);
      } else {
        deferredOrderIds.add(refreshOrderId);
      }
    }
  }

  if (deferStatusRecalculation && affectedOrderIds.size > 0) {
    await Promise.all([...affectedOrderIds].map((orderId) => recalculateOrderStatus(orderId)));
  }

  if (processedLedgerRows.length > 0) {
    await prisma.processedAgentEvent.createMany({
      data: processedLedgerRows,
      skipDuplicates: true,
    });
  }

  void pruneProcessedEvents();

  for (const orderId of instantOrderIds) {
    deferredOrderIds.delete(orderId);
  }
  await Promise.all(
    [...instantOrderIds].map((orderId) => publishWorkflowActivity(orderId, "instant"))
  );
  await Promise.all(
    [...deferredOrderIds].map((orderId) => publishWorkflowActivity(orderId, "deferred"))
  );

  return NextResponse.json({ ok: true, results });
}

export async function GET(req: NextRequest) {
  const apiKey = req.headers.get("x-agent-key");
  if (apiKey !== process.env.AGENT_API_KEY) {
    return NextResponse.json({ error: "Invalid agent key" }, { status: 401 });
  }

  const watches = await getActiveWatches();
  if (req.nextUrl.searchParams.get("inProgress") === "1") {
    const fileName = req.nextUrl.searchParams.get("fileName") ?? undefined;
    const employeeId = req.nextUrl.searchParams.get("employeeId") ?? undefined;
    const baseName = fileName ? fileName.replace(/\.[^.]+$/, "") : undefined;
    const items = await prisma.workflowItem.findMany({
      where: {
        status: "in_progress",
        ...(baseName
          ? {
              OR: [
                { baseName: { equals: baseName } },
                { rawFileName: { equals: fileName } },
                { fileInstances: { some: { fileName: { equals: fileName } } } },
              ],
            }
          : {}),
      },
      include: {
        order: { select: { id: true, folderPath: true } },
        fileInstances: { where: { folderType: "designer" }, take: 1 },
      },
    });
    const inProgressItems = items.flatMap((item) => {
      if (employeeId && (!item.designerName || !designerKeysMatch(item.designerName, employeeId))) {
        return [];
      }
      const instance = item.fileInstances[0];
      if (!instance) return [];
      return [
        {
          orderId: item.orderId,
          orderPath: item.order.folderPath,
          workflowItemId: item.id,
          designerName: item.designerName,
          baseName: item.baseName,
          rawFileName: item.rawFileName,
          fileName: instance.fileName,
          sourcePath: `${item.order.folderPath}\\${instance.relativePath.replace(/\//g, "\\")}`,
        },
      ];
    });
    return NextResponse.json({ watches, inProgressItems });
  }

  return NextResponse.json({ watches });
}
