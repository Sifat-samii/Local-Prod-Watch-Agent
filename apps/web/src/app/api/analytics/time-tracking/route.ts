import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import {
  getCategoryTimeReport,
  getMainOrderTimeReport,
  listMainOrdersForTimeTracking,
  type MainOrderTimeTrackingListItem,
  type TimeTrackingReportFilters,
} from "@/lib/time-tracking-report";
import { buildClientGapRollup } from "@/lib/client-analytics";
import { getShifts } from "@/lib/analytics";

export async function GET(req: NextRequest) {
  try {
    await requireSession(OPERATOR_ROLES);

    const mainOrderId = req.nextUrl.searchParams.get("mainOrderId");
    const orderId = req.nextUrl.searchParams.get("orderId");
    const list = req.nextUrl.searchParams.get("list");
    const rollup = req.nextUrl.searchParams.get("rollup");
    const filters: TimeTrackingReportFilters = {
      fromDate: req.nextUrl.searchParams.get("fromDate"),
      toDate: req.nextUrl.searchParams.get("toDate"),
      shiftIds:
        req.nextUrl.searchParams
          .get("shiftIds")
          ?.split(",")
          .map((value) => value.trim())
          .filter(Boolean) ?? [],
    };

    if (rollup === "clients") {
      const clients = await buildClientGapRollup();
      return NextResponse.json({ clients });
    }

    if (list === "mainOrders") {
      const [mainOrders, shifts] = await Promise.all([
        listMainOrdersForTimeTracking(filters),
        getShifts(),
      ]);
      return NextResponse.json({
        shifts,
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
      const report = await getMainOrderTimeReport(mainOrderId, filters);
      if (!report) return NextResponse.json({ error: "Main order not found" }, { status: 404 });
      return NextResponse.json({ report });
    }

    if (orderId) {
      const report = await getCategoryTimeReport(orderId, filters);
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
    if (msg === "Invalid date range" || msg === "Invalid shift selection") {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
