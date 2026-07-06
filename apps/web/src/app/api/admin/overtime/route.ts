import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { resolveAdminFiltersFromRequest } from "@/lib/admin-filters";
import {
  buildAdminOvertimeReport,
  type OvertimeStatusFilter,
} from "@/lib/admin-overtime";
import { listPerformanceShifts } from "@/lib/performance-report";
import { getCurrentShift } from "@/lib/analytics";

const STATUS_VALUES = new Set<OvertimeStatusFilter>([
  "all",
  "active",
  "ended",
  "approved",
]);

export async function GET(req: NextRequest) {
  try {
    await requireSession(["admin"]);
    const parsed = await resolveAdminFiltersFromRequest(req.nextUrl.searchParams);
    if (parsed.error) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const statusParam = (req.nextUrl.searchParams.get("status") ?? "all") as OvertimeStatusFilter;
    const statusFilter = STATUS_VALUES.has(statusParam) ? statusParam : "all";

    const [report, shifts, currentShift] = await Promise.all([
      buildAdminOvertimeReport(parsed, statusFilter),
      listPerformanceShifts(),
      getCurrentShift(),
    ]);

    return NextResponse.json({
      report,
      shifts,
      currentShift,
      filters: parsed.filters,
      statusFilter,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
