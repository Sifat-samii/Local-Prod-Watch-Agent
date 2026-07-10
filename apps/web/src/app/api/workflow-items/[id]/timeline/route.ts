import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { buildWorkflowItemTimeline } from "@/lib/workflow-item-timeline";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireSession(["shift_incharge", "admin"]);
    const { id } = await params;

    const item = await prisma.workflowItem.findUnique({
      where: { id },
      select: {
        id: true,
        baseName: true,
        rawFileName: true,
        needQcFileName: true,
        completedFileName: true,
        rawRelativePath: true,
        status: true,
        hasFinalQc: true,
        finalQcAt: true,
        finalQcCompletedAt: true,
        finalQcFileName: true,
        claimedAt: true,
        inProgressAt: true,
        needQcAt: true,
        inQcAt: true,
        qcInProgressAt: true,
        completedAt: true,
        wrongFolderAt: true,
        order: {
          select: {
            folderPath: true,
            finalDonePath: true,
            registeredAt: true,
          },
        },
        fileEvents: {
          select: {
            eventType: true,
            filePath: true,
            fromPath: true,
            toPath: true,
            occurredAt: true,
          },
          orderBy: { occurredAt: "asc" },
        },
        fileInstances: {
          select: {
            relativePath: true,
            folderType: true,
            detectedAt: true,
          },
          orderBy: { detectedAt: "desc" },
        },
        revertLogs: {
          select: {
            revertType: true,
            previousStatus: true,
            revertedByDesigner: true,
            occurredAt: true,
            reclaimedAt: true,
            reclaimedBy: true,
          },
          orderBy: { occurredAt: "asc" },
        },
        correctionLogs: {
          select: {
            correctionNumber: true,
            qcName: true,
            occurredAt: true,
            reclaimedAt: true,
            reclaimedByDesigner: true,
          },
          orderBy: { occurredAt: "asc" },
        },
      },
    });

    if (!item) {
      return NextResponse.json({ error: "Workflow item not found" }, { status: 404 });
    }

    const timeline = buildWorkflowItemTimeline(item);
    return NextResponse.json(timeline);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
