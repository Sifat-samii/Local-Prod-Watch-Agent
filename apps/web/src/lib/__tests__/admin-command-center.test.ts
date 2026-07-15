import { describe, expect, it } from "vitest";
import {
  COMMAND_CENTER_DRILLDOWNS,
  readWorkflowStatusFilter,
  workflowDrilldownHref,
} from "@/lib/admin-command-center";
import { attentionItemHref } from "@/components/admin/admin-attention-center";
import { parseAdminFilters } from "@/lib/admin-filters";
import { buildAdminOverview } from "@/lib/admin-analytics";
import { getShifts } from "@/lib/analytics";

describe("Command Center drill-downs", () => {
  it("maps widgets only to existing Admin destinations", () => {
    expect(Object.values(COMMAND_CENTER_DRILLDOWNS)).toEqual([
      "/admin/orders",
      "/admin/workflow",
      "/admin/issues",
      "/admin/qc2",
      "/admin/employees",
      "/admin/roster",
      "/admin/overtime",
      "/admin/performance",
    ]);
    expect(workflowDrilldownHref("need_qc")).toBe("/admin/workflow?status=need_qc");
    expect(workflowDrilldownHref("not-real")).toBe("/admin/workflow");
  });

  it("accepts supported workflow URL filters and rejects unknown values", () => {
    expect(readWorkflowStatusFilter(new URLSearchParams("status=qc_in_progress"))).toBe(
      "qc_in_progress"
    );
    expect(readWorkflowStatusFilter(new URLSearchParams("status=unknown"))).toBe("");
  });

  it("routes attention records to employee, order, or issues evidence", () => {
    expect(
      attentionItemHref({
        id: "employee",
        kind: "slow_employee",
        severity: "warning",
        title: "Slow",
        details: "Employee",
        employeeId: "1001",
      })
    ).toBe("/admin/employees/1001");
    expect(
      attentionItemHref({
        id: "order",
        kind: "priority_order",
        severity: "info",
        title: "Priority",
        details: "Order",
        orderId: "order 1",
      })
    ).toBe("/admin/orders?orderId=order%201");
    expect(
      attentionItemHref({
        id: "issue",
        kind: "open_flag",
        severity: "warning",
        title: "Flag",
        details: "Issue",
      })
    ).toBe("/admin/issues");
  });
});

describe("Command Center presentation DTO", () => {
  it("derives supported widgets from the Phase 1A summary dataset", async () => {
    const now = new Date(2026, 6, 13, 10, 0, 0);
    const shifts = await getShifts();
    const parsed = parseAdminFilters({}, { shifts, now });
    const overview = await buildAdminOverview(parsed, now);

    expect(overview).not.toBeNull();
    expect(overview?.commandCenter.workflow.map((row) => row.status)).toEqual([
      "not_started",
      "in_progress",
      "need_qc",
      "qc_in_progress",
      "need_correction",
      "completed",
      "final_qc_completed",
    ]);
    expect(overview?.commandCenter.performance.sampleSize).toBeGreaterThanOrEqual(0);
    expect(overview?.commandCenter.workforce.withoutTrackedActivity).toBeGreaterThanOrEqual(0);
    expect(overview?.commandCenter.delivery.readyToUpload).toBeNull();
    expect(overview?.commandCenter.clients.byVolume.length).toBeLessThanOrEqual(20);
    expect(overview?.commandCenter.clients.byPerformance.length).toBeLessThanOrEqual(20);
    expect(overview?.commandCenter.clients.top).toEqual(overview?.commandCenter.clients.byVolume);
    expect(overview?.commandCenter.clients.totalFilesInWindow).toBeGreaterThanOrEqual(0);
    expect(overview?.commandCenter.targetVsOutput.missedFiles).toBe(
      Math.max(
        0,
        (overview?.commandCenter.targetVsOutput.eligibleFiles ?? 0) -
          (overview?.commandCenter.targetVsOutput.achievedFiles ?? 0)
      )
    );
    expect(overview?.commandCenter.manpower.rosterOnDuty).toBeGreaterThanOrEqual(0);
    expect(overview?.commandCenter.manpower.pace).toEqual(
      expect.objectContaining({
        idle: expect.any(Number),
        active: expect.any(Number),
        slow: expect.any(Number),
        pro_active: expect.any(Number),
      })
    );
  });
});
