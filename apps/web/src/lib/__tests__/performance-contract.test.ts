import { describe, expect, it } from "vitest";
import { buildPerformanceReport } from "@/lib/performance-report";

describe("performance report compatibility", () => {
  it("keeps legacy fields and exposes additive canonical metrics", async () => {
    const report = await buildPerformanceReport({
      shiftId: "morning",
      workDate: "2026-07-12",
      now: new Date(2026, 6, 12, 10, 0, 0),
    });

    expect(report).not.toBeNull();
    expect(report).toHaveProperty("window");
    expect(report).toHaveProperty("shiftSummary");
    expect(report).toHaveProperty("hourlySeries");
    expect(report).toHaveProperty("employees");
    expect(report).toHaveProperty("generatedAt");
    expect(report?.detailsIncluded).toBe(true);
    expect(report?.canonicalMetrics.editTime).toHaveProperty("median");
    expect(report?.canonicalMetrics.editTime).toHaveProperty("p90");
    expect(report?.canonicalMetrics.targets).toHaveProperty("elapsedEfficiencyPercent");
  });

  it("supports a summary DTO without embedded employee file detail", async () => {
    const report = await buildPerformanceReport({
      shiftId: "morning",
      workDate: "2026-07-12",
      now: new Date(2026, 6, 12, 10, 0, 0),
      includeDetails: false,
    });

    expect(report?.detailsIncluded).toBe(false);
    expect(report?.employees.every((employee) => employee.files.length === 0)).toBe(true);
  });
});
