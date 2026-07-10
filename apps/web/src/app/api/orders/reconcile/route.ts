import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { reconcileAllOrdersFromDisk, reconcileOrderFromDisk } from "@/lib/order-reconcile";
import { publishWorkflowActivity } from "@/lib/publish-workflow-activity";
import { publishEvent } from "@/lib/realtime";

export async function POST(req: NextRequest) {
  try {
    await requireSession(["shift_incharge", "admin"]);

    let orderId: string | undefined;
    try {
      const body = (await req.json()) as { orderId?: string };
      orderId = body.orderId;
    } catch {
      /* empty body is fine — reconcile all */
    }

    let synced = 0;

    if (orderId) {
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        select: { id: true, folderPath: true },
      });
      if (!order) {
        return NextResponse.json({ error: "Order not found" }, { status: 404 });
      }
      if (await reconcileOrderFromDisk(order.id, order.folderPath)) {
        synced = 1;
      }
    } else {
      synced = await reconcileAllOrdersFromDisk();
    }

    if (orderId) {
      await publishWorkflowActivity(orderId, "instant", { reconciled: synced });
    } else {
      publishEvent("activity_instant", { reconciled: synced });
    }
    return NextResponse.json({ ok: true, synced });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
