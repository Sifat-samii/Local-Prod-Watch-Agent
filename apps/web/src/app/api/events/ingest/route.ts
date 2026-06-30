import { NextRequest, NextResponse } from "next/server";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { getActiveWatches, isDesignerCopyReadEvent, routeAgentEvent } from "@/lib/event-router";
import { publishEvent } from "@/lib/realtime";
import { processDesignerCopyReadBatch } from "@/lib/state-engine";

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

  const designerCopyReads = new Map<string, { orderPath: string; events: AgentEventPayload[] }>();
  const otherEvents: AgentEventPayload[] = [];

  for (const event of events) {
    if (isDesignerCopyReadEvent(event.orderPath, event)) {
      const bucket = designerCopyReads.get(event.orderId);
      if (bucket) {
        bucket.events.push(event);
      } else {
        designerCopyReads.set(event.orderId, { orderPath: event.orderPath, events: [event] });
      }
    } else {
      otherEvents.push(event);
    }
  }

  for (const event of otherEvents) {
    const result = await routeAgentEvent(event);
    results.push(result);
    if (result.ok && !result.skipped && result.refreshTier !== "none") {
      if (result.refreshTier === "deferred") {
        deferredOrderIds.add(event.orderId);
      } else {
        instantOrderIds.add(event.orderId);
      }
    }
  }

  for (const [orderId, { orderPath, events: reads }] of designerCopyReads) {
    const { promoted } = await processDesignerCopyReadBatch(orderId, orderPath, reads);
    results.push({ ok: true, promoted, refreshTier: promoted > 0 ? "instant" : "none" });
    if (promoted > 0) instantOrderIds.add(orderId);
  }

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
  return NextResponse.json({ watches });
}
