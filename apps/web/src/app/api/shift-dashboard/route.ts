import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { buildShiftDashboard, type ShiftDashboardFilter } from "@/lib/shift-dashboard";
import { readShiftDashboardCache } from "@/lib/shift-dashboard-cache";

export const dynamic = "force-dynamic";

const VALID_FILTERS = new Set<ShiftDashboardFilter>([
  "all",
  "all_active",
  "active",
  "registered_this_shift",
  "from_last_shift",
  "priority",
  "has_issues",
]);

export async function GET(req: NextRequest) {
  try {
    await requireSession(OPERATOR_ROLES);
    const filterParam = req.nextUrl.searchParams.get("filter") ?? "all";
    const filter = VALID_FILTERS.has(filterParam as ShiftDashboardFilter)
      ? (filterParam as ShiftDashboardFilter)
      : "all";

    const data = await readShiftDashboardCache(filter, () => buildShiftDashboard(filter));
    if ("error" in data && data.error === "NO_SHIFT_CONFIGURED") {
      return NextResponse.json({ error: "No shift configured" }, { status: 503 });
    }
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
