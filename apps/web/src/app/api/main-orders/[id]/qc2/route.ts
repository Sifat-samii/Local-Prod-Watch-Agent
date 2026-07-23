import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { FLOOR_LEAD_ROLES } from "@/lib/role-access";
import { getMainOrderQc2Summary } from "@/lib/qc2-summary";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireSession(FLOOR_LEAD_ROLES);
    const { id } = await params;
    const mainOrder = await getMainOrderQc2Summary(id);
    if (!mainOrder) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ mainOrder });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
