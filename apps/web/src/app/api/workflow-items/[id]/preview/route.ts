import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getSessionEmployeeId, requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { assertEmployeeOwnsWorkflowItem } from "@/lib/employee-portal";
import { isImageFile } from "@/lib/folder-utils";
import { validateTrackedDrive } from "@/lib/drive-policy";
import {
  isPathAllowedForWorkflowPreview,
  renderWorkflowItemPreview,
} from "@/lib/workflow-item-preview";
import { resolveWorkflowItemReadablePath } from "@/lib/workflow-item-timeline";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireSession(["shift_incharge", "admin", "accounts", "employee"]);
    const { id } = await params;

    if (session.role === "employee") {
      const employeeId = getSessionEmployeeId(session);
      if (!employeeId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const owns = await assertEmployeeOwnsWorkflowItem(id, employeeId);
      if (!owns) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    const item = await prisma.workflowItem.findUnique({
      where: { id },
      select: {
        id: true,
        rawFileName: true,
        rawRelativePath: true,
        status: true,
        designerName: true,
        qcName: true,
        hasFinalQc: true,
        finalQcFileName: true,
        order: {
          select: {
            folderPath: true,
            finalDonePath: true,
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
      },
    });

    if (!item) {
      return NextResponse.json({ error: "Workflow item not found" }, { status: 404 });
    }

    const { fullPath } = resolveWorkflowItemReadablePath({
      orderFolderPath: item.order.folderPath,
      finalDonePath: item.order.finalDonePath,
      rawRelativePath: item.rawRelativePath,
      rawFileName: item.rawFileName,
      hasFinalQc: item.hasFinalQc,
      finalQcFileName: item.finalQcFileName,
      fileInstances: item.fileInstances,
      fileEvents: item.fileEvents,
      status: item.status,
      designerName: item.designerName,
      qcName: item.qcName,
    });

    if (!fullPath) {
      return NextResponse.json({ error: "File path not found" }, { status: 404 });
    }
    const driveCheck = validateTrackedDrive(fullPath, "File path");
    if (!driveCheck.ok) {
      return NextResponse.json({ error: driveCheck.error }, { status: 403 });
    }

    if (
      !isPathAllowedForWorkflowPreview(
        fullPath,
        item.order.folderPath,
        item.order.finalDonePath
      )
    ) {
      return NextResponse.json({ error: "File path not allowed" }, { status: 403 });
    }

    const fileName = path.basename(fullPath);
    if (!isImageFile(fileName)) {
      return NextResponse.json({ error: "Not an image file" }, { status: 415 });
    }

    let stat;
    try {
      stat = await fs.stat(fullPath);
    } catch {
      return NextResponse.json({ error: "File not found on disk" }, { status: 404 });
    }

    if (!stat.isFile()) {
      return NextResponse.json({ error: "Path is not a file" }, { status: 404 });
    }

    let preview;
    try {
      preview = await renderWorkflowItemPreview(fullPath, fileName);
    } catch (convErr) {
      const detail = convErr instanceof Error ? convErr.message : "Preview failed";
      return NextResponse.json({ error: detail }, { status: 415 });
    }

    return new NextResponse(new Uint8Array(preview.buffer), {
      headers: {
        "Content-Type": preview.contentType,
        "Content-Length": String(preview.buffer.length),
        "Cache-Control": "private, max-age=30",
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
