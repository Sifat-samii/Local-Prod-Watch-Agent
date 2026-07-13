import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/realtime";
import { executeAuditedCommand } from "@/lib/audit-event";
import { randomUUID } from "node:crypto";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireSession(["admin"]);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const reviewed = body.reviewed !== false;

    const existing = await prisma.fileRevertLog.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const updated = await executeAuditedCommand({
      execute: async (tx) => {
        const result = await tx.fileRevertLog.update({
          where: { id },
          data: {
            reviewed,
            reviewedAt: reviewed ? new Date() : null,
          },
        });
        if (reviewed) {
          await tx.issueOccurrence.updateMany({
            where: {
              orderKey: existing.orderId,
              workflowItemKey: existing.workflowItemId,
              issueType: "qc_revert",
              status: "open",
            },
            data: {
              status: "acknowledged",
              actingUserId: session.id,
              correlationId: requestId,
            },
          });
        }
        return result;
      },
      audit: {
        eventType: reviewed ? "issue.acknowledged" : "issue.review_reopened",
        entityType: "FileRevertLog",
        entityId: id,
        orderId: existing.orderId,
        workflowItemId: existing.workflowItemId,
        actorUserId: session.id,
        actorName: session.username,
        source: "api.reverts",
        correlationId: requestId,
        requestId,
        reason: typeof body.reason === "string" ? body.reason : null,
        previousState: { reviewed: existing.reviewed },
        newState: { reviewed },
      },
    });

    publishEvent("order_updated", { orderId: updated.orderId, revertLogId: id });
    return NextResponse.json({ updated });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
