import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { POST } from "../route";
import { classifyHealth, listAgentStatuses } from "@/lib/agent-status";

const AGENT_KEY = "test-agent-key";

function heartbeatRequest(body: unknown, key = AGENT_KEY) {
  return new NextRequest("http://localhost/api/events/agent-heartbeat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-agent-key": key },
    body: JSON.stringify(body),
  });
}

describe("agent heartbeat", () => {
  const agentIds: string[] = [];

  beforeAll(() => {
    process.env.AGENT_API_KEY = AGENT_KEY;
  });

  afterEach(async () => {
    if (agentIds.length > 0) {
      await prisma.agentHeartbeat.deleteMany({ where: { agentId: { in: agentIds.splice(0) } } });
    }
  });

  it("upserts a heartbeat row", async () => {
    const agentId = `agent-${Date.now()}`;
    agentIds.push(agentId);

    const res = await POST(
      heartbeatRequest({
        agentId,
        hostname: "FLOOR-PC",
        version: "2.0.0",
        profile: "network",
        startedAt: new Date().toISOString(),
        watchedOrderCount: 3,
        queueDepth: 2,
        deadLetterCount: 0,
        lastSuccessfulIngestAt: new Date().toISOString(),
      })
    );
    expect(res.status).toBe(200);

    const row = await prisma.agentHeartbeat.findUnique({ where: { agentId } });
    expect(row?.hostname).toBe("FLOOR-PC");
    expect(row?.watchedOrderCount).toBe(3);
    expect(row?.queueDepth).toBe(2);

    const statuses = await listAgentStatuses();
    const status = statuses.find((s) => s.agentId === agentId);
    expect(status?.health).toBe("healthy");
    expect(status?.profile).toBe("network");
  });

  it("rejects a heartbeat without an agentId", async () => {
    const res = await POST(heartbeatRequest({ hostname: "x" }));
    expect(res.status).toBe(400);
  });

  it("rejects a heartbeat with an invalid agent key", async () => {
    const res = await POST(heartbeatRequest({ agentId: "nope" }, "wrong-key"));
    expect(res.status).toBe(401);
  });
});

describe("classifyHealth", () => {
  const now = 1_000_000_000_000;
  it("is healthy within 30s", () => {
    expect(classifyHealth(now - 10_000, now)).toBe("healthy");
  });
  it("is degraded between 30s and 120s", () => {
    expect(classifyHealth(now - 60_000, now)).toBe("degraded");
  });
  it("is offline after 120s", () => {
    expect(classifyHealth(now - 200_000, now)).toBe("offline");
  });
});
