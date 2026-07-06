import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getEmployeeStats, getCurrentShift, getShifts } from "@/lib/analytics";
import { resolveAdminFiltersFromRequest } from "@/lib/admin-filters";

export async function GET(req: NextRequest) {
  try {
    await requireSession(["admin"]);
    const search = req.nextUrl.searchParams.get("search") ?? undefined;
    const parsed = await resolveAdminFiltersFromRequest(req.nextUrl.searchParams);

    if (parsed.error) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const [employees, shifts, currentShift] = await Promise.all([
      getEmployeeStats(search, {
        shiftId: parsed.filters.shiftId,
        workDate: parsed.filters.workDate,
      }),
      getShifts(),
      getCurrentShift(),
    ]);

    return NextResponse.json({
      employees,
      shifts,
      currentShift,
      filters: parsed.filters,
      window: parsed.shiftWindow
        ? {
            windowStart: parsed.shiftWindow.windowStart.toISOString(),
            windowEnd: parsed.shiftWindow.windowEnd.toISOString(),
          }
        : null,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
