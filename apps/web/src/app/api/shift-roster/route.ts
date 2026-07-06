import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getShiftRosterForDashboard } from "@/lib/shift-roster";

export async function GET() {
  try {
    await requireSession(["shift_incharge", "admin"]);
    const roster = await getShiftRosterForDashboard();
    return NextResponse.json(roster);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
