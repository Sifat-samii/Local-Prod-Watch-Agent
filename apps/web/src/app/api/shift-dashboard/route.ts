import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { buildShiftDashboard, type ShiftDashboardFilter } from "@/lib/shift-dashboard";

export const dynamic = "force-dynamic";

type ShiftDashboardResult = Awaited<ReturnType<typeof buildShiftDashboard>>;

const DASHBOARD_CACHE_TTL_MS = 750;
const dashboardCache = new Map<
  ShiftDashboardFilter,
  { expiresAt: number; promise: Promise<ShiftDashboardResult> }
>();

const VALID_FILTERS = new Set<ShiftDashboardFilter>([
  "all",
  "all_active",
  "active",
  "registered_this_shift",
  "from_last_shift",
  "priority",
  "has_issues",
]);

function getShiftDashboard(filter: ShiftDashboardFilter) {
  const now = Date.now();
  const cached = dashboardCache.get(filter);
  if (cached && cached.expiresAt > now) {
    return cached.promise;
  }

  // Coalesce repeated realtime/poll refreshes; the payload is expensive and live within seconds.
  const promise = buildShiftDashboard(filter);
  const entry = { expiresAt: now + DASHBOARD_CACHE_TTL_MS, promise };
  dashboardCache.set(filter, entry);
  promise.catch(() => {
    if (dashboardCache.get(filter) === entry) dashboardCache.delete(filter);
  });
  return promise;
}

export async function GET(req: NextRequest) {
  try {
    await requireSession(["shift_incharge", "admin"]);
    const filterParam = req.nextUrl.searchParams.get("filter") ?? "all";
    const filter = VALID_FILTERS.has(filterParam as ShiftDashboardFilter)
      ? (filterParam as ShiftDashboardFilter)
      : "all";

    const data = await getShiftDashboard(filter);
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
