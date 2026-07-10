import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOrderStats } from "@/lib/analytics";
import { deleteOrderById } from "@/lib/delete-order";
import { disableAgentWatchForOrder } from "@/lib/event-router";
import { isCategoryFinalQcCompleted } from "@/lib/order-progress";
import { publishEvent } from "@/lib/realtime";
import { recordAuditEvent } from "@/lib/audit-event";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireSession(["shift_incharge", "admin"]);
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
    await requireSession(["shift_incharge"]);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    if (body.confirm !== "delete") {
      return NextResponse.json(
        { error: 'Type "delete" to confirm removal' },
        { status: 400 }
      );
    }

    const result = await deleteOrderById(id);
    if (!result) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    publishEvent("order_deleted", { orderId: id, folderName: result.folderName });

    return NextResponse.json({ ok: true, folderName: result.folderName });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireSession(["shift_incharge", "admin"]);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));

    if (body.action === "set_priority") {
      const order = await prisma.order.findUnique({ where: { id } });
      if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });

      const updated = await prisma.order.update({
        where: { id },
        data: { isPriority: Boolean(body.isPriority) },
      });

      await recordAuditEvent({
        eventType: "order.priority_updated",
        entityType: "Order",
        entityId: id,
        orderId: id,
        mainOrderId: order.mainOrderId,
        actorUserId: session.id,
        source: "api.orders",
        metadata: {
          previousPriority: order.isPriority,
          newPriority: updated.isPriority,
        },
      });

      publishEvent("order_updated", { orderId: id, isPriority: updated.isPriority });
      return NextResponse.json({ ok: true, order: updated });
    }

    if (body.action !== "ready_to_upload") {
      return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: { workflowItems: { select: { status: true, hasFinalQc: true } } },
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

    const updated = await prisma.order.update({
      where: { id },
      data: {
        status: "ready_to_upload",
        readyToUploadAt: new Date(),
        readyToUploadById: session.id,
      },
    });

    await recordAuditEvent({
      eventType: "order.ready_to_upload_marked",
      entityType: "Order",
      entityId: id,
      orderId: id,
      actorUserId: session.id,
      source: "api.orders",
      previousStatus: order.status,
      newStatus: updated.status,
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
