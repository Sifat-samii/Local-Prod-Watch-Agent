import { describe, expect, it } from "vitest";
import { getShifts } from "@/lib/analytics";
import { getCurrentShiftFromHour } from "@/lib/performance";
import { parseAdminFilters } from "@/lib/admin-filters";
import { buildAdminOverview } from "@/lib/admin-analytics";
import { getAdminOverviewTool } from "@/lib/assistant/tools/get-admin-overview";
import type { AnalyticsRequestContext } from "@/lib/analytics/request-context";
import type { SessionUser } from "@/lib/session-types";

/**
 * Accuracy lock: tool facts must match buildAdminOverview for the same window.
 * Requires a seeded DB (same as other vitest integration tests).
 */
describe("assistant overview tool accuracy", () => {
  it("facts match buildAdminOverview KPIs for the current shift window", async () => {
    const now = new Date();
    const shifts = await getShifts();
    if (shifts.length === 0) return;

    const current = getCurrentShiftFromHour(now.getHours(), shifts);
    const parsed = parseAdminFilters({}, { shifts, now, currentShiftId: current?.id ?? null });
    if (!parsed.shiftWindow) return;

    const user: SessionUser = { id: "assistant-test", username: "admin", role: "admin" };
    const context: AnalyticsRequestContext = {
      user,
      now,
      timezone: "Asia/Dhaka",
      filters: { workDate: parsed.filters.workDate, shiftId: parsed.filters.shiftId },
      shifts,
      currentShift: current,
      window: parsed.shiftWindow,
      isLive: true,
    };

    const [overview, tool] = await Promise.all([
      buildAdminOverview(parsed, now, context),
      getAdminOverviewTool({ context, parsed }),
    ]);

    expect(overview).not.toBeNull();
    expect(tool.status).toBe("ok");

    const byKey = new Map(tool.facts.map((f) => [f.key, f.value]));
    expect(byKey.get("needCorrection")).toBe(overview!.kpis.needCorrection);
    expect(byKey.get("filesInProduction")).toBe(overview!.kpis.filesInProduction);
    expect(byKey.get("filesInQc")).toBe(overview!.kpis.filesInQc);
    expect(byKey.get("submittedToQc")).toBe(overview!.kpis.submittedToQc);
    expect(byKey.get("qcCompleted")).toBe(overview!.kpis.qcCompleted);
    expect(byKey.get("openIssues")).toBe(overview!.kpis.openIssues);
    expect(byKey.get("activeOvertimeSessions")).toBe(overview!.kpis.activeOvertimeSessions);
  });
});
