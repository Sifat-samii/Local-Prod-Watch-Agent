import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/realtime";
import { purgeDesignerFromOrder } from "@/lib/remove-designer-from-order";
import { deleteQcFolder } from "@/lib/designer-folders";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireSession(["shift_incharge"]);
    const { id: orderId } = await params;
    const body = await req.json();
    const { assignmentId, assignmentType } = body as { assignmentId?: string; assignmentType?: "designer" | "qc" };

    if (!assignmentId) {
      return NextResponse.json({ error: "assignmentId required" }, { status: 400 });
    }

    if (assignmentType === "qc") {
      const assignment = await prisma.orderAssignedQc.findFirst({
        where: { id: assignmentId, orderId },
        include: { order: { select: { folderPath: true } } },
      });

      if (!assignment) {
        return NextResponse.json({ error: "Assignment not found" }, { status: 404 });
      }

      const folderDeleted = await deleteQcFolder(assignment.order.folderPath, assignment.qcName);
      await prisma.workflowFolder.deleteMany({
        where: { orderId, folderType: "qc", folderName: assignment.qcName },
      });
      await prisma.orderAssignedQc.delete({ where: { id: assignment.id } });

      publishEvent("order_updated", {
        orderId,
        removedQc: assignment.qcName,
        folderDeleted,
      });

      return NextResponse.json({
        ok: true,
        qcName: assignment.qcName,
        folderDeleted,
      });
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
      folderDeleted: result.folderDeleted,
    });

    return NextResponse.json({
      ok: true,
      designerName: assignment.designerName,
      resetFileCount: result.resetFileCount,
      folderDeleted: result.folderDeleted,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
