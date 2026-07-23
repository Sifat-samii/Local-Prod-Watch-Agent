import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import {
  approveOvertimeSession,
  endOvertimeSession,
  serializeOvertimeSession,
} from "@/lib/overtime-tracking";
import { prisma } from "@/lib/db";
import { randomUUID } from "node:crypto";

type RouteContext = { params: Promise<{ sessionId: string }> };

export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    await requireSession(OPERATOR_ROLES);
    const { sessionId } = await context.params;
    const session = await prisma.overtimeSession.findUnique({
      where: { id: sessionId },
      include: { activities: { orderBy: { startedAt: "desc" } } },
    });
    if (!session) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ session: serializeOvertimeSession(session) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireSession(OPERATOR_ROLES);
    const { sessionId } = await context.params;
    const body = (await req.json()) as { action?: string; notes?: string };
    const requestId = req.headers.get("x-request-id") ?? randomUUID();

    if (body.action === "approve") {
      const session = await approveOvertimeSession(sessionId, user.id, body.notes, {
        actorName: user.username,
        requestId,
        reason: body.notes,
      });
      if (!session) return NextResponse.json({ error: "Not found" }, { status: 404 });
      return NextResponse.json({ session: serializeOvertimeSession(session) });
    }

    if (body.action === "end") {
      const session = await endOvertimeSession(sessionId, {
        actorUserId: user.id,
        actorName: user.username,
        requestId,
        reason: body.notes,
      });
      if (!session) return NextResponse.json({ error: "Not found or already approved" }, { status: 404 });
      return NextResponse.json({ session: serializeOvertimeSession(session) });
    }

    if (body.notes !== undefined) {
      const session = await prisma.overtimeSession.update({
        where: { id: sessionId },
        data: { notes: body.notes },
        include: { activities: { orderBy: { startedAt: "desc" } } },
      });
      return NextResponse.json({ session: serializeOvertimeSession(session) });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireSession(OPERATOR_ROLES);
    const { sessionId } = await context.params;
    const body = (await req.json()) as { action?: string };
    if (body.action !== "end") {
      return NextResponse.json({ error: "Use POST with action end" }, { status: 400 });
    }
    const session = await endOvertimeSession(sessionId, {
      actorUserId: user.id,
      actorName: user.username,
      requestId: req.headers.get("x-request-id") ?? randomUUID(),
      reason: "End overtime through existing API",
    });
    if (!session) return NextResponse.json({ error: "Not found or already approved" }, { status: 404 });
    return NextResponse.json({ session: serializeOvertimeSession(session) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
