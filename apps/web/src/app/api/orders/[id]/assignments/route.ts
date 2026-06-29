import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/realtime";
import { purgeDesignerFromOrder } from "@/lib/remove-designer-from-order";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireSession(["shift_incharge"]);
    const { id: orderId } = await params;
    const body = await req.json();
    const { assignmentId } = body as { assignmentId?: string };

    if (!assignmentId) {
      return NextResponse.json({ error: "assignmentId required" }, { status: 400 });
    }

    const assignment = await prisma.orderAssignedDesigner.findFirst({
      where: { id: assignmentId, orderId },
    });

    if (!assignment) {
      return NextResponse.json({ error: "Assignment not found" }, { status: 404 });
    }

    const result = await purgeDesignerFromOrder(orderId, assignment.designerName);

    publishEvent("order_updated", {
      orderId,
      removedDesigner: assignment.designerName,
      resetFileCount: result.resetFileCount,
    });

    return NextResponse.json({
      ok: true,
      designerName: assignment.designerName,
      resetFileCount: result.resetFileCount,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
