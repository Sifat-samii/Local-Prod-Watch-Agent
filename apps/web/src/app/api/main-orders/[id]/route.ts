import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { prisma } from "@/lib/db";
import { canMainOrderReadyToUpload, enrichMainOrder, recalculateMainOrderStatus } from "@/lib/main-order";
import { computeCategoryDisplayStatus } from "@/lib/order-progress";
import { publishEvent } from "@/lib/realtime";
import { executeAuditedCommand } from "@/lib/audit-event";
import { randomUUID } from "node:crypto";
import { disableAgentWatchesForMainOrder } from "@/lib/event-router";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireSession(OPERATOR_ROLES);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    if (body.action !== "ready_to_upload") {
      return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    }

    const mainOrder = await prisma.mainOrder.findUnique({
      where: { id },
      include: {
        categoryOrders: {
          include: {
            workflowItems: { select: { status: true, hasFinalQc: true, isReference: true } },
          },
        },
      },
    });
    if (!mainOrder) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const categories = mainOrder.categoryOrders.map((order) =>
      computeCategoryDisplayStatus(order.workflowItems, order.totalImageCount, order.status)
    );
    if (!canMainOrderReadyToUpload(categories)) {
      return NextResponse.json(
        { error: "All category orders must reach QC Completed + Final QC Completed before Ready to Upload" },
        { status: 409 }
      );
    }

    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const updated = await executeAuditedCommand({
      execute: (tx) =>
        tx.mainOrder.update({
          where: { id },
          data: {
            status: "ready_to_upload",
            readyToUploadAt: new Date(),
            readyToUploadById: session.id,
          },
        }),
      audit: (result) => ({
        eventType: "main_order.ready_to_upload_marked",
        entityType: "MainOrder",
        entityId: id,
        mainOrderId: id,
        actorUserId: session.id,
        actorName: session.username,
        source: "api.main-orders",
        previousStatus: mainOrder.status,
        newStatus: result.status,
        correlationId: requestId,
        requestId,
        reason: typeof body.reason === "string" ? body.reason : null,
        previousState: {
          status: mainOrder.status,
          readyToUploadAt: mainOrder.readyToUploadAt,
        },
        newState: {
          status: result.status,
          readyToUploadAt: result.readyToUploadAt,
        },
      }),
    });

    await disableAgentWatchesForMainOrder(id);
    publishEvent("order_updated", { mainOrderId: id, status: "ready_to_upload" });
    return NextResponse.json({ ok: true, mainOrder: updated });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireSession(OPERATOR_ROLES);
    const { id } = await params;
    await recalculateMainOrderStatus(id);
    const mainOrder = await prisma.mainOrder.findUnique({
      where: { id },
      include: {
        categoryOrders: {
          include: {
            assignedDesigners: true,
            assignedQcs: true,
            workflowItems: {
              select: {
                id: true,
                baseName: true,
                rawFileName: true,
                status: true,
                hasFinalQc: true,
                imageCategory: true,
                targetEditMinutes: true,
                designerName: true,
                qcName: true,
                isReverted: true,
                hasWrongFolderStatus: true,
                wrongFolderDetails: true,
                wrongFolderAt: true,
              },
              orderBy: { baseName: "asc" },
            },
          },
          orderBy: { orderCategoryName: "asc" },
        },
      },
    });
    if (!mainOrder) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ mainOrder: enrichMainOrder(mainOrder) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
