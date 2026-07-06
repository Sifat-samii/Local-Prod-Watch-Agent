import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { resolveAdminFiltersFromRequest } from "@/lib/admin-filters";
import { buildRosterComparisonReport } from "@/lib/roster-analytics";
import { listPerformanceShifts } from "@/lib/performance-report";
import { getCurrentShift } from "@/lib/analytics";

export async function GET(req: NextRequest) {
  try {
    await requireSession(["admin"]);
    const parsed = await resolveAdminFiltersFromRequest(req.nextUrl.searchParams);
    if (parsed.error) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const [report, shifts, currentShift] = await Promise.all([
      buildRosterComparisonReport(parsed),
      listPerformanceShifts(),
      getCurrentShift(),
    ]);

    if (!report) {
      return NextResponse.json({ error: "Unable to build roster report" }, { status: 404 });
    }

    return NextResponse.json({ report, shifts, currentShift, filters: parsed.filters });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
