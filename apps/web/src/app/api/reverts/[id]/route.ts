import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/realtime";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireSession(["admin"]);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const reviewed = body.reviewed !== false;

    const updated = await prisma.fileRevertLog.update({
      where: { id },
      data: {
        reviewed,
        reviewedAt: reviewed ? new Date() : null,
      },
    });

    publishEvent("order_updated", { orderId: updated.orderId, revertLogId: id });
    return NextResponse.json({ updated });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
