import { NextRequest, NextResponse } from "next/server";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { routeAgentEvent } from "@/lib/event-router";
import { publishEvent } from "@/lib/realtime";

export async function POST(req: NextRequest) {
  const apiKey = req.headers.get("x-agent-key");
  if (apiKey !== process.env.AGENT_API_KEY) {
    return NextResponse.json({ error: "Invalid agent key" }, { status: 401 });
  }

  const body = (await req.json()) as AgentEventPayload | { events: AgentEventPayload[] };
  const events = "events" in body ? body.events : [body];

  const results = [];
  for (const event of events) {
    const result = await routeAgentEvent(event);
    results.push(result);
    if (result.ok && !result.skipped) {
      publishEvent("activity_instant", { orderId: event.orderId, eventType: event.eventType });
    }
  }

  return NextResponse.json({ ok: true, results });
}

export async function GET() {
  const { getActiveWatches } = await import("@/lib/event-router");
  const watches = await getActiveWatches();
  return NextResponse.json({ watches });
}
