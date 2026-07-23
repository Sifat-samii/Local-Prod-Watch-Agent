import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { getCategoryOverviewDetail, getOrdersOverview } from "@/lib/order-overview";

export async function GET(req: NextRequest) {
  try {
    await requireSession(OPERATOR_ROLES);

    const orderId = req.nextUrl.searchParams.get("orderId");

    if (orderId) {
      const categoryDetail = await getCategoryOverviewDetail(orderId);
      if (!categoryDetail) {
        return NextResponse.json({ error: "Order not found" }, { status: 404 });
      }
      return NextResponse.json({ categoryDetail });
    }

    const overview = await getOrdersOverview();
    return NextResponse.json(overview);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
