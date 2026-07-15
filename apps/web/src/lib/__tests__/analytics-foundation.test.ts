import { describe, expect, it } from "vitest";
import {
  ANALYTICS_CONTRACT_VERSION,
  ANALYTICS_METRIC_CONTRACTS,
} from "@/lib/analytics/contracts";
import { buildAnalyticsResponseMetadata } from "@/lib/analytics/dto";
import { resolveAnalyticsRequestContext } from "@/lib/analytics/request-context";
import {
  percentile,
  summarizeDistribution,
  summarizeTargets,
} from "@/lib/analytics/statistics";

describe("analytics metric contracts", () => {
  it("defines required contract fields and keeps unsupported metrics unavailable", () => {
    for (const contract of Object.values(ANALYTICS_METRIC_CONTRACTS)) {
      expect(contract.id).toBeTruthy();
      expect(contract.name).toBeTruthy();
      expect(["snapshot", "window", "cohort"]).toContain(contract.type);
      expect(contract.population).toBeTruthy();
      expect(contract.grain).toBeTruthy();
      expect(contract.includes).toBeTruthy();
      expect(contract.excludes).toBeTruthy();
      expect(contract.nullHandling).toBeTruthy();
      expect(contract.zeroHandling).toBeTruthy();
      expect(Array.isArray(contract.caveats)).toBe(true);
      expect(Array.isArray(contract.source)).toBe(true);
    }

    expect(ANALYTICS_METRIC_CONTRACTS.firstPassApproval.availability).toBe("unavailable");
    expect(ANALYTICS_METRIC_CONTRACTS.productiveTime.availability).toBe("unavailable");
  });
});

describe("analytics statistics", () => {
  it("computes interpolated median and percentiles without mutating input", () => {
    const values = [40, 10, 30, 20];
    expect(percentile(values, 0.5)).toBe(25);
    expect(percentile(values, 0.75)).toBe(32.5);
    expect(values).toEqual([40, 10, 30, 20]);

    expect(summarizeDistribution(values)).toEqual({
      sampleSize: 4,
      average: 25,
      median: 25,
      p75: 32.5,
      p90: 37,
    });
    expect(summarizeDistribution([]).average).toBeNull();
  });

  it("distinguishes no eligible target sample from zero achievement", () => {
    expect(summarizeTargets([{ actualMinutes: null, targetMinutes: 10 }])).toEqual({
      eligibleFiles: 0,
      achievedFiles: 0,
      achievementRatePercent: null,
      earnedStandardMinutes: 0,
      elapsedMinutes: 0,
      elapsedEfficiencyPercent: null,
    });

    expect(
      summarizeTargets([
        { actualMinutes: 12, targetMinutes: 10 },
        { actualMinutes: 8, targetMinutes: 10 },
      ])
    ).toEqual({
      eligibleFiles: 2,
      achievedFiles: 1,
      achievementRatePercent: 50,
      earnedStandardMinutes: 20,
      elapsedMinutes: 20,
      elapsedEfficiencyPercent: 100,
    });
  });
});

describe("analytics request context", () => {
  it("loads shifts once and resolves an overnight half-open window", async () => {
    let calls = 0;
    const repository = {
      async listShifts() {
        calls += 1;
        return [{ id: "night", name: "Night", startHour: 22, endHour: 6 }];
      },
    };
    const result = await resolveAnalyticsRequestContext({
      searchParams: new URLSearchParams("workDate=2026-07-12&shiftId=night"),
      user: { id: "admin-1", username: "Admin", role: "admin" },
      now: new Date(2026, 6, 13, 2, 0, 0),
      repository,
    });

    expect(calls).toBe(1);
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.context.window.windowStart.getHours()).toBe(22);
    expect(result.context.window.windowEnd.getHours()).toBe(6);
    expect(result.context.window.windowEnd.getDate()).toBe(
      result.context.window.windowStart.getDate() + 1
    );
    expect(result.context.user.role).toBe("admin");
    expect(result.context.timezone).toBe("Asia/Dhaka");
  });
});

describe("analytics DTO metadata", () => {
  it("serializes a versioned applied-window contract", () => {
    const metadata = buildAnalyticsResponseMetadata({
      generatedAt: new Date("2026-07-12T10:00:00.000Z"),
      workDate: "2026-07-12",
      shiftId: "morning",
      windowStart: new Date("2026-07-12T02:00:00.000Z"),
      windowEnd: new Date("2026-07-12T10:00:00.000Z"),
      isLive: true,
    });

    expect(metadata.contractVersion).toBe(ANALYTICS_CONTRACT_VERSION);
    expect(metadata.freshness).toBe("live");
    expect(metadata.appliedWindow.shiftId).toBe("morning");
    expect(metadata.warnings).toEqual([]);
  });
});

