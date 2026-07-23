import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { FLOOR_LEAD_ROLES } from "@/lib/role-access";
import { getQc2OrdersSummary } from "@/lib/qc2-summary";

export async function GET() {
  try {
    await requireSession(FLOOR_LEAD_ROLES);
    const mainOrders = await getQc2OrdersSummary();
    return NextResponse.json({ mainOrders });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
