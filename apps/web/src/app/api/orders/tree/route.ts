import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { validateTrackedDrive } from "@/lib/drive-policy";

type TreeEntry = {
  name: string;
  path: string;
  relativePath: string;
  type: "file" | "folder";
  children?: TreeEntry[];
};

async function readTree(rootPath: string, dirPath: string, depth = 0): Promise<TreeEntry[]> {
  if (depth > 8) return [];

  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const sorted = entries.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });

  const tree: TreeEntry[] = [];
  for (const entry of sorted) {
    const fullPath = path.join(dirPath, entry.name);
    const relativePath = path.relative(rootPath, fullPath).split(path.sep).join("/");
    if (entry.isDirectory()) {
      tree.push({
        name: entry.name,
        path: fullPath,
        relativePath,
        type: "folder",
        children: await readTree(rootPath, fullPath, depth + 1),
      });
    } else if (entry.isFile()) {
      tree.push({
        name: entry.name,
        path: fullPath,
        relativePath,
        type: "file",
      });
    }
  }

  return tree;
}

export async function POST(req: NextRequest) {
  try {
    await requireSession(OPERATOR_ROLES);
    const { folderPath } = await req.json();
    if (!folderPath) {
      return NextResponse.json({ error: "folderPath required" }, { status: 400 });
    }
    const driveCheck = validateTrackedDrive(folderPath, "Folder path");
    if (!driveCheck.ok) {
      return NextResponse.json({ error: driveCheck.error }, { status: 400 });
    }

    try {
      const stat = await fs.stat(folderPath);
      if (!stat.isDirectory()) {
        return NextResponse.json({ error: "Path must be a folder" }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ error: "Folder path does not exist" }, { status: 400 });
    }

    return NextResponse.json({
      folderPath,
      folderName: path.basename(folderPath),
      tree: await readTree(folderPath, folderPath),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
