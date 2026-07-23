import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { FLOOR_LEAD_ROLES } from "@/lib/role-access";
import { arrangeOrderToFinalDone } from "@/lib/qc2-arrange";
import type { Qc2ArrangeMode } from "@/lib/qc2-delivery";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireSession(FLOOR_LEAD_ROLES);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const mode: Qc2ArrangeMode = body.mode === "execute" ? "execute" : "dry_run";

    const result = await arrangeOrderToFinalDone(id, {
      mode,
      triggeredById: session.id,
    });

    if (!result.ok && result.error === "Order not found") {
      return NextResponse.json({ error: result.error }, { status: 404 });
    }
    if (!result.ok && result.preflight && !result.preflight.ok) {
      return NextResponse.json({ ...result }, { status: 409 });
    }
    if (!result.ok) {
      return NextResponse.json({ ...result }, { status: 207 });
    }

    return NextResponse.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
