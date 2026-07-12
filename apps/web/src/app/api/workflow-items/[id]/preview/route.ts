import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isImageFile } from "@/lib/folder-utils";
import { validateTrackedDrive } from "@/lib/drive-policy";
import {
  imagePreviewContentType,
  isPathAllowedForWorkflowPreview,
} from "@/lib/workflow-item-preview";
import { resolveWorkflowItemCurrentPath } from "@/lib/workflow-item-timeline";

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
        rawFileName: true,
        rawRelativePath: true,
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

    const { fullPath } = resolveWorkflowItemCurrentPath({
      orderFolderPath: item.order.folderPath,
      finalDonePath: item.order.finalDonePath,
      rawRelativePath: item.rawRelativePath,
      rawFileName: item.rawFileName,
      hasFinalQc: item.hasFinalQc,
      finalQcFileName: item.finalQcFileName,
      fileInstances: item.fileInstances,
      fileEvents: item.fileEvents,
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

    const contentType = imagePreviewContentType(fileName);
    if (!contentType) {
      return NextResponse.json({ error: "Unsupported image type" }, { status: 415 });
    }

    const buffer = await fs.readFile(fullPath);
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(buffer.length),
        "Cache-Control": "private, max-age=30",
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
