import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { prisma } from "@/lib/db";
import { getActiveRosterGrid } from "@/lib/weekly-shift-roster-import";

export async function GET() {
  try {
    await requireSession(OPERATOR_ROLES);
    const grid = await getActiveRosterGrid(prisma);
    if (!grid) {
      return NextResponse.json({ error: "No active shift roster week loaded" }, { status: 404 });
    }
    return NextResponse.json(grid);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
