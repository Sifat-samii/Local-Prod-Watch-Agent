import { afterEach, describe, expect, it, vi } from "vitest";
import { publishEvent } from "@/lib/realtime";
import {
  invalidateShiftDashboardCache,
  readShiftDashboardCache,
  SHIFT_DASHBOARD_CACHE_TTL_MS,
} from "@/lib/shift-dashboard-cache";

describe("shift-dashboard-cache", () => {
  afterEach(() => {
    invalidateShiftDashboardCache();
  });

  it("singleflights concurrent reads for the same filter", async () => {
    let builds = 0;
    const loader = async () => {
      builds += 1;
      await new Promise((r) => setTimeout(r, 20));
      return { builds };
    };

    const [a, b] = await Promise.all([
      readShiftDashboardCache("all", loader),
      readShiftDashboardCache("all", loader),
    ]);

    expect(builds).toBe(1);
    expect(a).toBe(b);
  });

  it("invalidates coalesced results when a realtime event is published", async () => {
    let builds = 0;
    const loader = async () => {
      builds += 1;
      return { builds };
    };

    await readShiftDashboardCache("all", loader);
    expect(builds).toBe(1);

    publishEvent("order_updated", { id: "o1" });

    await readShiftDashboardCache("all", loader);
    expect(builds).toBe(2);
  });

  it("reuses a settled payload until the short TTL expires", async () => {
    vi.useFakeTimers();
    try {
      let builds = 0;
      const loader = async () => {
        builds += 1;
        return { builds };
      };

      const first = await readShiftDashboardCache("active", loader);
      const second = await readShiftDashboardCache("active", loader);
      expect(builds).toBe(1);
      expect(first).toEqual(second);

      await vi.advanceTimersByTimeAsync(SHIFT_DASHBOARD_CACHE_TTL_MS + 1);
      await readShiftDashboardCache("active", loader);
      expect(builds).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
