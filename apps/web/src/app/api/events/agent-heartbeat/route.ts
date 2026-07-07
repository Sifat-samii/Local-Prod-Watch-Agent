import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

interface HeartbeatBody {
  agentId?: string;
  hostname?: string;
  version?: string;
  profile?: string;
  startedAt?: string;
  watchedOrderCount?: number;
  queueDepth?: number;
  deadLetterCount?: number;
  lastSuccessfulIngestAt?: string | null;
  lastError?: string | null;
}

function toDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function POST(req: NextRequest) {
  const apiKey = req.headers.get("x-agent-key");
  if (apiKey !== process.env.AGENT_API_KEY) {
    return NextResponse.json({ error: "Invalid agent key" }, { status: 401 });
  }

  const body = (await req.json()) as HeartbeatBody;
  if (!body.agentId) {
    return NextResponse.json({ error: "agentId required" }, { status: 400 });
  }

  const data = {
    hostname: body.hostname ?? null,
    version: body.version ?? null,
    profile: body.profile ?? null,
    startedAt: toDate(body.startedAt),
    watchedOrderCount: body.watchedOrderCount ?? 0,
    queueDepth: body.queueDepth ?? 0,
    deadLetterCount: body.deadLetterCount ?? 0,
    lastSuccessfulIngestAt: toDate(body.lastSuccessfulIngestAt),
    lastError: body.lastError ?? null,
  };

  await prisma.agentHeartbeat.upsert({
    where: { agentId: body.agentId },
    create: { agentId: body.agentId, ...data },
    update: data,
  });

  return NextResponse.json({ ok: true });
}
