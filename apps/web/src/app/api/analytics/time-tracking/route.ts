import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import {
  getCategoryTimeReport,
  getMainOrderTimeReport,
  listMainOrdersForTimeTracking,
  type MainOrderTimeTrackingListItem,
} from "@/lib/time-tracking-report";
import { buildClientGapRollup } from "@/lib/client-analytics";

export async function GET(req: NextRequest) {
  try {
    await requireSession(["shift_incharge", "admin"]);

    const mainOrderId = req.nextUrl.searchParams.get("mainOrderId");
    const orderId = req.nextUrl.searchParams.get("orderId");
    const list = req.nextUrl.searchParams.get("list");
    const rollup = req.nextUrl.searchParams.get("rollup");

    if (rollup === "clients") {
      const clients = await buildClientGapRollup();
      return NextResponse.json({ clients });
    }

    if (list === "mainOrders") {
      const mainOrders = await listMainOrdersForTimeTracking();
      return NextResponse.json({
        mainOrders: mainOrders.map((order: MainOrderTimeTrackingListItem) => ({
          id: order.id,
          mainFolderName: order.mainFolderName,
          clientName: order.clientName,
          status: order.status,
          readyToUploadAt: order.readyToUploadAt?.toISOString() ?? null,
          categoryCount: order._count.categoryOrders,
          categoryOrders: order.categoryOrders.map((category) => ({
            id: category.id,
            folderName: category.folderName,
            orderCategoryName: category.orderCategoryName,
            imageCategory: category.imageCategory,
          })),
        })),
      });
    }

    if (mainOrderId) {
      const report = await getMainOrderTimeReport(mainOrderId);
      if (!report) return NextResponse.json({ error: "Main order not found" }, { status: 404 });
      return NextResponse.json({ report });
    }

    if (orderId) {
      const report = await getCategoryTimeReport(orderId);
      if (!report) return NextResponse.json({ error: "Order not found" }, { status: 404 });
      return NextResponse.json({ report });
    }

    return NextResponse.json(
      { error: "Provide mainOrderId, orderId, or list=mainOrders" },
      { status: 400 }
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
