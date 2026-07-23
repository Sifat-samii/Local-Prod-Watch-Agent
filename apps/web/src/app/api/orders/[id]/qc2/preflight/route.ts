import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { FLOOR_LEAD_ROLES } from "@/lib/role-access";
import { getQc2Preflight } from "@/lib/qc2-arrange";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireSession(FLOOR_LEAD_ROLES);
    const { id } = await params;
    const result = await getQc2Preflight(id);
    if (!result.ok) {
      return NextResponse.json({ error: result.error ?? "Order not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, preflight: result.preflight });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
