import { NextRequest, NextResponse } from "next/server";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { getActiveWatches, routeAgentEvent } from "@/lib/event-router";
import { publishEvent } from "@/lib/realtime";
import { prisma } from "@/lib/db";
import { designerKeysMatch } from "@/lib/folder-utils";

function debugEnabled() {
  const value = process.env.DEBUG_LOCAL_OPEN_FLOW;
  return !!value && ["true", "1", "yes", "on"].includes(value.trim().toLowerCase());
}

const PROCESSED_EVENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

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

  const results = [];
  const instantOrderIds = new Set<string>();
  const deferredOrderIds = new Set<string>();

  for (const event of events) {
    if (debugEnabled()) {
      console.log(JSON.stringify({ event: "api_ingest_payload_received", payload: event }));
    }

    // Idempotency: skip events already processed (safe agent retries).
    if (event.eventId) {
      const seen = await prisma.processedAgentEvent.findUnique({
        where: { eventId: event.eventId },
        select: { eventId: true },
      });
      if (seen) {
        results.push({ ok: true, duplicate: true, skipped: true, refreshTier: "none" as const });
        continue;
      }
    }

    const result = await routeAgentEvent(event);
    results.push(result);

    if (event.eventId && result.ok) {
      await prisma.processedAgentEvent.upsert({
        where: { eventId: event.eventId },
        create: {
          eventId: event.eventId,
          eventType: event.eventType,
          orderId: result.orderId ?? event.orderId ?? null,
        },
        update: {},
      });
    }

    const refreshOrderId = result.orderId ?? event.orderId;
    if (result.ok && !result.skipped && result.refreshTier !== "none") {
      if (result.refreshTier === "deferred") {
        if (refreshOrderId) deferredOrderIds.add(refreshOrderId);
      } else {
        if (refreshOrderId) instantOrderIds.add(refreshOrderId);
      }
    }
  }

  void pruneProcessedEvents();

  for (const orderId of instantOrderIds) {
    publishEvent("activity_instant", { orderId });
    deferredOrderIds.delete(orderId);
  }
  for (const orderId of deferredOrderIds) {
    publishEvent("activity_deferred", { orderId });
  }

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
