import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { enrichCorrectionLogsForHistory } from "@/lib/correction-workflow";
import { prisma } from "@/lib/db";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireSession(OPERATOR_ROLES);
    const { id } = await params;

    const order = await prisma.order.findUnique({
      where: { id },
      select: { id: true, folderName: true },
    });
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    const [revertLogs, correctionLogs] = await Promise.all([
      prisma.fileRevertLog.findMany({
        where: { orderId: id },
        orderBy: { occurredAt: "desc" },
        select: {
          id: true,
          fileName: true,
          baseName: true,
          revertedByDesigner: true,
          previousStatus: true,
          revertType: true,
          occurredAt: true,
          reclaimedBy: true,
          reclaimedAt: true,
          revertDurationSeconds: true,
        },
      }),
      prisma.correctionLog.findMany({
        where: { orderId: id },
        orderBy: { occurredAt: "desc" },
        select: {
          id: true,
          fileName: true,
          baseName: true,
          correctionNumber: true,
          workflowItemId: true,
          designerName: true,
          qcName: true,
          occurredAt: true,
          reclaimedByDesigner: true,
          reclaimedAt: true,
          correctionFolderDurationSeconds: true,
          correctionDurationSeconds: true,
        },
      }),
    ]);

    return NextResponse.json({
      order: { id: order.id, folderName: order.folderName },
      revertLogs,
      correctionLogs: enrichCorrectionLogsForHistory(correctionLogs),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
