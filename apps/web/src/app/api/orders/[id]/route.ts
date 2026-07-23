import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { prisma } from "@/lib/db";
import { getOrderStats } from "@/lib/analytics";
import { deleteOrderById } from "@/lib/delete-order";
import { disableAgentWatchForOrder } from "@/lib/event-router";
import { isCategoryFinalQcCompleted } from "@/lib/order-progress";
import { publishEvent } from "@/lib/realtime";
import { executeAuditedCommand } from "@/lib/audit-event";
import { randomUUID } from "node:crypto";
import { setWorkflowItemsReference } from "@/lib/workflow-item-reference";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireSession(OPERATOR_ROLES);
    const { id } = await params;
    const stats = await getOrderStats(id);
    if (!stats) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(stats);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireSession(["shift_incharge"]);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    if (body.confirm !== "delete") {
      return NextResponse.json(
        { error: 'Type "delete" to confirm removal' },
        { status: 400 }
      );
    }

    const result = await deleteOrderById(id, {
      actorUserId: session.id,
      actorName: session.username,
      reason:
        typeof body.reason === "string" && body.reason.trim()
          ? body.reason.trim()
          : "Confirmed order deletion through existing API",
      requestId: req.headers.get("x-request-id") ?? randomUUID(),
    });
    if (!result) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    publishEvent("order_deleted", {
      orderId: id,
      folderName: result.folderName,
      mainOrderId: result.mainOrderId,
    });

    return NextResponse.json({
      ok: true,
      folderName: result.folderName,
      mainOrderId: result.mainOrderId,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    // Surface a clearer message for common Prisma FK/timeout failures.
    if (typeof msg === "string" && (msg.includes("Foreign key constraint") || msg.includes("P2003"))) {
      return NextResponse.json(
        { error: "Order could not be deleted because related records are still locked. Retry in a moment." },
        { status: 409 }
      );
    }
    if (typeof msg === "string" && msg.toLowerCase().includes("transaction")) {
      return NextResponse.json(
        { error: "Delete timed out while cleaning related data. Retry the delete." },
        { status: 504 }
      );
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireSession(OPERATOR_ROLES);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));

    if (body.action === "set_priority") {
      const order = await prisma.order.findUnique({ where: { id } });
      if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });

      const requestId = req.headers.get("x-request-id") ?? randomUUID();
      const updated = await executeAuditedCommand({
        execute: (tx) =>
          tx.order.update({
            where: { id },
            data: { isPriority: Boolean(body.isPriority) },
          }),
        audit: (result) => ({
          eventType: "order.priority_updated",
          entityType: "Order",
          entityId: id,
          orderId: id,
          mainOrderId: order.mainOrderId,
          actorUserId: session.id,
          actorName: session.username,
          source: "api.orders",
          correlationId: requestId,
          requestId,
          reason: typeof body.reason === "string" ? body.reason : null,
          previousState: { isPriority: order.isPriority },
          newState: { isPriority: result.isPriority },
        }),
      });

      publishEvent("order_updated", { orderId: id, isPriority: updated.isPriority });
      return NextResponse.json({ ok: true, order: updated });
    }

    if (body.action === "set_reference") {
      const updatesRaw = Array.isArray(body.updates) ? body.updates : [];
      const updates = updatesRaw
        .map((entry: unknown) => {
          if (!entry || typeof entry !== "object") return null;
          const row = entry as { id?: unknown; isReference?: unknown };
          if (typeof row.id !== "string" || typeof row.isReference !== "boolean") return null;
          return { id: row.id, isReference: row.isReference };
        })
        .filter((entry: { id: string; isReference: boolean } | null): entry is { id: string; isReference: boolean } => entry != null);

      if (updates.length === 0) {
        return NextResponse.json({ error: "updates must be a non-empty array of { id, isReference }" }, { status: 400 });
      }

      const requestId = req.headers.get("x-request-id") ?? randomUUID();
      try {
        const result = await setWorkflowItemsReference({
          orderId: id,
          updates,
          actorUserId: session.id,
          actorName: session.username,
          requestId,
          reason: typeof body.reason === "string" ? body.reason : null,
        });
        publishEvent("order_updated", {
          orderId: id,
          totalImageCount: result.totalImageCount,
          referenceCount: result.referenceCount,
        });
        return NextResponse.json({ ok: true, ...result });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Error";
        if (msg === "Order not found") {
          return NextResponse.json({ error: "Not found" }, { status: 404 });
        }
        if (msg.startsWith("Workflow item") || msg.startsWith("No reference")) {
          return NextResponse.json({ error: msg }, { status: 400 });
        }
        throw err;
      }
    }

    if (body.action === "pause_time_tracking" || body.action === "resume_time_tracking") {
      const requestId = req.headers.get("x-request-id") ?? randomUUID();
      try {
        const {
          pauseOrderTimeTracking,
          resumeOrderTimeTracking,
        } = await import("@/lib/order-time-pause");
        const updated =
          body.action === "pause_time_tracking"
            ? await pauseOrderTimeTracking({
                orderId: id,
                actorUserId: session.id,
                actorName: session.username,
                requestId,
                reason: typeof body.reason === "string" ? body.reason : null,
              })
            : await resumeOrderTimeTracking({
                orderId: id,
                actorUserId: session.id,
                actorName: session.username,
                requestId,
                reason: typeof body.reason === "string" ? body.reason : null,
              });
        publishEvent("order_updated", {
          orderId: id,
          timeTrackingPausedAt: updated.timeTrackingPausedAt,
        });
        return NextResponse.json({ ok: true, order: updated });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Error";
        if (msg === "Order not found") {
          return NextResponse.json({ error: "Not found" }, { status: 404 });
        }
        if (
          msg.includes("already paused") ||
          msg.includes("not paused") ||
          msg.includes("not eligible")
        ) {
          return NextResponse.json({ error: msg }, { status: 400 });
        }
        throw err;
      }
    }

    if (body.action !== "ready_to_upload") {
      return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: { workflowItems: { select: { status: true, hasFinalQc: true, isReference: true } } },
    });
    if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (order.mainOrderId) {
      return NextResponse.json(
        { error: "Use Ready to Upload on the main order panel when all categories are complete" },
        { status: 400 }
      );
    }

    const allFinalQcCompleted =
      order.finalQcCompletedAt != null ||
      isCategoryFinalQcCompleted(order.workflowItems, order.totalImageCount);
    if (!allFinalQcCompleted) {
      return NextResponse.json(
        { error: "All files must reach QC Completed + Final QC Completed before Ready to Upload" },
        { status: 409 }
      );
    }

    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const updated = await executeAuditedCommand({
      execute: (tx) =>
        tx.order.update({
          where: { id },
          data: {
            status: "ready_to_upload",
            readyToUploadAt: new Date(),
            readyToUploadById: session.id,
          },
        }),
      audit: (result) => ({
        eventType: "order.ready_to_upload_marked",
        entityType: "Order",
        entityId: id,
        orderId: id,
        actorUserId: session.id,
        actorName: session.username,
        source: "api.orders",
        previousStatus: order.status,
        newStatus: result.status,
        correlationId: requestId,
        requestId,
        reason: typeof body.reason === "string" ? body.reason : null,
        previousState: { status: order.status, readyToUploadAt: order.readyToUploadAt },
        newState: { status: result.status, readyToUploadAt: result.readyToUploadAt },
      }),
    });

    await disableAgentWatchForOrder(id);
    publishEvent("order_updated", { orderId: id, status: "ready_to_upload" });
    return NextResponse.json({ ok: true, order: updated });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
