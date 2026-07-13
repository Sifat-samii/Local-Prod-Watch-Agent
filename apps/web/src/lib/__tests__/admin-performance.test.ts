import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  adminOverviewCacheKey,
  invalidateAdminOverviewCache,
  readAdminOverviewCache,
} from "@/lib/admin-overview-cache";
import { applyIssueTransitionToPayload } from "@/lib/operations/client-state";
import { publishEvent, shouldHandleRealtimeEvent } from "@/lib/realtime";
import type { AnalyticsRequestContext } from "@/lib/analytics/request-context";

function context(userId = "admin-1", shiftId = "shift-a"): AnalyticsRequestContext {
  return {
    user: { id: userId, username: userId, role: "admin" },
    now: new Date("2026-07-13T04:00:00.000Z"),
    timezone: "Asia/Dhaka",
    filters: { workDate: "2026-07-13", shiftId },
    shifts: [{ id: shiftId, name: "Shift A", startHour: 7, endHour: 15 }],
    currentShift: { id: shiftId, name: "Shift A", startHour: 7, endHour: 15 },
    window: {
      shift: { id: shiftId, name: "Shift A", startHour: 7, endHour: 15 },
      workDate: "2026-07-13",
      windowStart: new Date("2026-07-13T01:00:00.000Z"),
      windowEnd: new Date("2026-07-13T09:00:00.000Z"),
    },
    isLive: true,
  };
}

describe("Admin overview request coalescing", () => {
  beforeEach(() => invalidateAdminOverviewCache());

  it("coalesces concurrent requests for one user and filter window", async () => {
    const loader = vi.fn(async () => ({ total: 42 }));
    const key = adminOverviewCacheKey(context());
    const [first, second] = await Promise.all([
      readAdminOverviewCache(key, loader, 1_000),
      readAdminOverviewCache(key, loader, 1_001),
    ]);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(first.value).toEqual(second.value);
    expect(first.cacheStatus).toBe("miss");
    expect(second.cacheStatus).toBe("hit");
  });

  it("isolates users and filters and invalidates after realtime mutations", async () => {
    const loader = vi.fn(async () => ({ generated: loader.mock.calls.length }));
    await readAdminOverviewCache(adminOverviewCacheKey(context("admin-1", "shift-a")), loader, 1_000);
    await readAdminOverviewCache(adminOverviewCacheKey(context("admin-2", "shift-a")), loader, 1_000);
    await readAdminOverviewCache(adminOverviewCacheKey(context("admin-1", "shift-b")), loader, 1_000);
    expect(loader).toHaveBeenCalledTimes(3);
    publishEvent("order_updated", { orderId: "order-1" });
    await readAdminOverviewCache(adminOverviewCacheKey(context("admin-1", "shift-a")), loader, 1_001);
    expect(loader).toHaveBeenCalledTimes(4);
  });
});

describe("Admin scoped client updates", () => {
  it("updates issue summaries and removes a row that leaves the active filter", () => {
    const payload = {
      rows: [{ id: "issue-1", status: "open", issueType: "wrong_folder" }],
      page: { total: 1, hasMore: false, nextCursor: null },
      summary: { open: 1, resolved: 0 },
      generatedAt: "2026-07-13T00:00:00.000Z",
      options: { types: [{ value: "wrong_folder", label: "wrong_folder" }] },
    };
    const next = applyIssueTransitionToPayload(payload, "issue-1", "resolved", "open");
    expect(next.rows).toEqual([]);
    expect(next.page.total).toBe(0);
    expect(next.summary).toEqual({ open: 0, resolved: 1 });
    expect(next.options).toEqual(payload.options);
  });

  it("filters realtime domains without changing the global event contract", () => {
    const workflowEvents = new Set(["activity_instant", "order_updated"]);
    expect(shouldHandleRealtimeEvent("activity_instant", workflowEvents)).toBe(true);
    expect(shouldHandleRealtimeEvent("clients_updated", workflowEvents)).toBe(false);
  });
});
