import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { buildPerformanceReport } from "@/lib/performance-report";
import { resolveAnalyticsRequestContext } from "@/lib/analytics/request-context";
import { buildAnalyticsResponseMetadata } from "@/lib/analytics/dto";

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
    const summaryOnly = req.nextUrl.searchParams.get("view") === "summary";

    const report = await buildPerformanceReport({
      context,
      includeDetails: !summaryOnly,
    });

    return NextResponse.json({
      report,
      shifts: context.shifts,
      currentShift: context.currentShift,
      meta: buildAnalyticsResponseMetadata({
        generatedAt: report ? new Date(report.generatedAt) : context.now,
        workDate: context.filters.workDate,
        shiftId: context.filters.shiftId,
        windowStart: context.window.windowStart,
        windowEnd: context.window.windowEnd,
        isLive: context.isLive,
        warnings: [
          "Elapsed durations are not productive time; latest-cycle timestamps do not reconstruct attempts.",
        ],
      }),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
