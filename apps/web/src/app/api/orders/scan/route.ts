import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { FLOOR_LEAD_ROLES } from "@/lib/role-access";
import { scanOrderFolder } from "@/lib/state-engine";
import { validateTrackedDrive } from "@/lib/drive-policy";
import fs from "fs/promises";

export async function POST(req: NextRequest) {
  try {
    await requireSession(FLOOR_LEAD_ROLES);
    const { folderPath } = await req.json();
    if (!folderPath) {
      return NextResponse.json({ error: "folderPath required" }, { status: 400 });
    }
    const driveCheck = validateTrackedDrive(folderPath, "Folder path");
    if (!driveCheck.ok) {
      return NextResponse.json({ error: driveCheck.error }, { status: 400 });
    }
    try {
      await fs.access(folderPath);
    } catch {
      return NextResponse.json({ error: "Folder path does not exist" }, { status: 400 });
    }
    const files = await scanOrderFolder(folderPath);
    const images = files.filter(() => true);
    return NextResponse.json({
      folderPath,
      folderName: folderPath.split(/[/\\]/).pop(),
      imageCount: images.length,
      files: images.slice(0, 100),
      truncated: images.length > 100,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
