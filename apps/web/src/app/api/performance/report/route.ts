import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getCurrentShift } from "@/lib/analytics";
import {
  buildPerformanceReport,
  listPerformanceShifts,
} from "@/lib/performance-report";

export async function GET(req: NextRequest) {
  try {
    await requireSession(["shift_incharge", "admin"]);
    const shiftId = req.nextUrl.searchParams.get("shiftId") ?? undefined;
    const workDate = req.nextUrl.searchParams.get("workDate") ?? undefined;

    const [report, shifts, currentShift] = await Promise.all([
      buildPerformanceReport({ shiftId, workDate }),
      listPerformanceShifts(),
      getCurrentShift(),
    ]);

    return NextResponse.json({
      report,
      shifts,
      currentShift,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
