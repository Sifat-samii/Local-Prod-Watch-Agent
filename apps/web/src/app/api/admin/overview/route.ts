import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { buildAdminOverview } from "@/lib/admin-analytics";
import { resolveAnalyticsRequestContext } from "@/lib/analytics/request-context";
import { buildAnalyticsResponseMetadata } from "@/lib/analytics/dto";
import {
  adminOverviewCacheKey,
  readAdminOverviewCache,
} from "@/lib/admin-overview-cache";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSession(["admin"]);
    const resolved = await resolveAnalyticsRequestContext({
      searchParams: req.nextUrl.searchParams,
      user,
    });

    if ("error" in resolved) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }
    const { context } = resolved;
    const parsed = {
      filters: context.filters,
      shiftWindow: context.window,
      shifts: context.shifts,
      currentShiftId: context.currentShift?.id ?? null,
    };

    const cached = await readAdminOverviewCache(adminOverviewCacheKey(context), () =>
      buildAdminOverview(parsed, context.now, context)
    );
    const overview = cached.value;

    if (!overview) {
      return NextResponse.json({ error: "Unable to build overview" }, { status: 404 });
    }

    return NextResponse.json({
      overview,
      shifts: context.shifts,
      currentShift: context.currentShift,
      filters: context.filters,
      meta: buildAnalyticsResponseMetadata({
        generatedAt: new Date(overview.generatedAt),
        workDate: context.filters.workDate,
        shiftId: context.filters.shiftId,
        windowStart: context.window.windowStart,
        windowEnd: context.window.windowEnd,
        isLive: context.isLive,
        warnings: [
          "Current-state metrics are snapshots; workflow milestone metrics use latest-cycle timestamps.",
        ],
      }),
    }, {
      headers: {
        "Cache-Control": "private, no-store",
        "X-Data-Cache": cached.cacheStatus,
        "X-Data-Generated-At": overview.generatedAt,
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
