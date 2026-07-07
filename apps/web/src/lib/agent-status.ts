import { prisma } from "@/lib/db";

export type AgentHealth = "healthy" | "degraded" | "offline";

/** Seconds since last heartbeat that flip an agent to degraded / offline. */
export const AGENT_DEGRADED_AFTER_MS = 30_000;
export const AGENT_OFFLINE_AFTER_MS = 120_000;

export interface AgentStatus {
  agentId: string;
  hostname: string | null;
  version: string | null;
  profile: string | null;
  startedAt: string | null;
  watchedOrderCount: number;
  queueDepth: number;
  deadLetterCount: number;
  lastSuccessfulIngestAt: string | null;
  lastError: string | null;
  lastSeenAt: string;
  secondsSinceSeen: number;
  health: AgentHealth;
}

export function classifyHealth(lastSeenMs: number, now: number): AgentHealth {
  const age = now - lastSeenMs;
  if (age >= AGENT_OFFLINE_AFTER_MS) return "offline";
  if (age >= AGENT_DEGRADED_AFTER_MS) return "degraded";
  return "healthy";
}

/** Loads all known agents with a derived health status. */
export async function listAgentStatuses(now: number = Date.now()): Promise<AgentStatus[]> {
  const rows = await prisma.agentHeartbeat.findMany({ orderBy: { updatedAt: "desc" } });
  return rows.map((row) => {
    const lastSeenMs = row.updatedAt.getTime();
    return {
      agentId: row.agentId,
      hostname: row.hostname,
      version: row.version,
      profile: row.profile,
      startedAt: row.startedAt ? row.startedAt.toISOString() : null,
      watchedOrderCount: row.watchedOrderCount,
      queueDepth: row.queueDepth,
      deadLetterCount: row.deadLetterCount,
      lastSuccessfulIngestAt: row.lastSuccessfulIngestAt
        ? row.lastSuccessfulIngestAt.toISOString()
        : null,
      lastError: row.lastError,
      lastSeenAt: row.updatedAt.toISOString(),
      secondsSinceSeen: Math.max(0, Math.round((now - lastSeenMs) / 1000)),
      health: classifyHealth(lastSeenMs, now),
    };
  });
}
