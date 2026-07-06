import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { resolveAdminFiltersFromRequest } from "@/lib/admin-filters";
import { buildAdminEmployeeDetail } from "@/lib/admin-employee-detail";
import { listPerformanceShifts } from "@/lib/performance-report";
import { getCurrentShift } from "@/lib/analytics";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ employeeId: string }> }
) {
  try {
    await requireSession(["admin"]);
    const { employeeId } = await params;
    if (!employeeId?.trim()) {
      return NextResponse.json({ error: "Employee ID is required" }, { status: 400 });
    }

    const parsed = await resolveAdminFiltersFromRequest(req.nextUrl.searchParams);
    if (parsed.error) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const [detail, shifts, currentShift] = await Promise.all([
      buildAdminEmployeeDetail(employeeId.trim(), parsed),
      listPerformanceShifts(),
      getCurrentShift(),
    ]);

    if (!detail) {
      return NextResponse.json({ error: "Unable to build employee detail" }, { status: 404 });
    }

    return NextResponse.json({ detail, shifts, currentShift, filters: parsed.filters });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
