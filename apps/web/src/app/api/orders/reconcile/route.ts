import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { prisma } from "@/lib/db";
import {
  reconcileAllOrdersFromDisk,
  reconcileOrderFromDisk,
  reconcileOrdersFromDisk,
} from "@/lib/order-reconcile";
import { publishWorkflowActivity } from "@/lib/publish-workflow-activity";
import { publishEvent } from "@/lib/realtime";
import { runTrackedReconciliation } from "@/lib/reconciliation-history";

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession(OPERATOR_ROLES);

    let orderId: string | undefined;
    let orderIds: string[] | undefined;
    let reason: string | undefined;
    try {
      const body = (await req.json()) as {
        orderId?: string;
        orderIds?: unknown;
        reason?: string;
      };
      orderId = body.orderId;
      reason = body.reason;
      orderIds = Array.isArray(body.orderIds)
        ? body.orderIds.filter((id): id is string => typeof id === "string" && id.length > 0)
        : undefined;
    } catch {
      /* Empty body is fine: reconcile all orders. */
    }

    let trackedOrderIds: string[];
    let operation: () => Promise<number>;
    if (orderIds && orderIds.length > 0) {
      trackedOrderIds = [...new Set(orderIds)];
      operation = () => reconcileOrdersFromDisk(trackedOrderIds);
    } else if (orderId) {
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        select: { id: true, folderPath: true },
      });
      if (!order) {
        return NextResponse.json({ error: "Order not found" }, { status: 404 });
      }
      trackedOrderIds = [order.id];
      operation = async () => ((await reconcileOrderFromDisk(order.id, order.folderPath)) ? 1 : 0);
    } else {
      const orders = await prisma.order.findMany({ select: { id: true } });
      trackedOrderIds = orders.map((order) => order.id);
      operation = reconcileAllOrdersFromDisk;
    }
    const tracked = await runTrackedReconciliation({
      orderIds: trackedOrderIds,
      scope: orderId ? "order" : orderIds?.length ? "orders" : "all_orders",
      source: "manual",
      // Existing clients predate the reason field. Preserve their behavior while
      // still making the stored reason mandatory and explicit.
      reason: reason?.trim() || "Manual reconciliation requested through existing API",
      actorUserId: session.id,
      actorName: session.username,
      correlationId: req.headers.get("x-request-id"),
      operation,
    });
    const synced = tracked.result;

    if (orderId && !(orderIds && orderIds.length > 0)) {
      await publishWorkflowActivity(orderId, "instant", { reconciled: synced });
    } else {
      publishEvent("activity_instant", { reconciled: synced });
    }

    return NextResponse.json({ ok: true, synced, reconciliationRunId: tracked.runId });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
