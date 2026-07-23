import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { getShiftRosterForDashboard } from "@/lib/shift-roster";

export async function GET() {
  try {
    await requireSession(OPERATOR_ROLES);
    const roster = await getShiftRosterForDashboard();
    return NextResponse.json(roster);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
