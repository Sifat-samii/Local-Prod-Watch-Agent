import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { resolveAnalyticsRequestContext } from "@/lib/analytics/request-context";
import { buildEmployeePerformanceTable } from "@/lib/employee-performance-table";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSession(OPERATOR_ROLES);
    const resolved = await resolveAnalyticsRequestContext({
      searchParams: req.nextUrl.searchParams,
      user,
    });
    if ("error" in resolved) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }
    const { context } = resolved;
    const search = req.nextUrl.searchParams.get("search") ?? "";

    const result = await buildEmployeePerformanceTable({
      window: context.window,
      shifts: context.shifts,
      currentShift: context.currentShift,
      filters: context.filters,
      search,
      isLive: context.isLive,
    });

    return NextResponse.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
