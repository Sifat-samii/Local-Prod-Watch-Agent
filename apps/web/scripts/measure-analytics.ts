import { performance } from "node:perf_hooks";
import { Buffer } from "node:buffer";
import { PrismaClient } from "@prisma/client";

type Measurement = {
  queryCount: number;
  responseBytes: number;
  durationMs: number;
};

type PrismaWithQueryEvents = PrismaClient & {
  $on(event: "query", callback: () => void): void;
};

async function main() {
  const client = new PrismaClient({
    log: [{ emit: "event", level: "query" }],
  }) as PrismaWithQueryEvents;

  (globalThis as typeof globalThis & { prisma?: PrismaClient }).prisma = client;

  let queryCount = 0;
  client.$on("query", () => {
    queryCount += 1;
  });

  const [
    { resolveAnalyticsRequestContext },
    { buildAnalyticsResponseMetadata },
    { buildAdminOverview },
    performanceReport,
  ] =
    await Promise.all([
      import("../src/lib/analytics/request-context"),
      import("../src/lib/analytics/dto"),
      import("../src/lib/admin-analytics"),
      import("../src/lib/performance-report"),
    ]);
  const user = { id: "measurement", username: "Measurement", role: "admin" as const };

  async function measure(run: () => Promise<unknown>): Promise<Measurement> {
    queryCount = 0;
    const startedAt = performance.now();
    const response = await run();
    return {
      queryCount,
      responseBytes: Buffer.byteLength(JSON.stringify(response)),
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    };
  }

  const overview = await measure(async () => {
    const resolved = await resolveAnalyticsRequestContext({
      searchParams: new URLSearchParams(),
      user,
    });
    if ("error" in resolved) throw new Error(resolved.error);
    const { context } = resolved;
    const parsed = {
      filters: context.filters,
      shiftWindow: context.window,
      shifts: context.shifts,
      currentShiftId: context.currentShift?.id ?? null,
    };
    const overviewResult = await buildAdminOverview(parsed, context.now, context);
    return {
      overview: overviewResult,
      shifts: context.shifts,
      currentShift: context.currentShift,
      filters: context.filters,
      meta: buildAnalyticsResponseMetadata({
        generatedAt: new Date(overviewResult!.generatedAt),
        workDate: context.filters.workDate,
        shiftId: context.filters.shiftId,
        windowStart: context.window.windowStart,
        windowEnd: context.window.windowEnd,
        isLive: context.isLive,
        warnings: [
          "Current-state metrics are snapshots; workflow milestone metrics use latest-cycle timestamps.",
        ],
      }),
    };
  });

  const performanceResult = await measure(async () => {
    const resolved = await resolveAnalyticsRequestContext({
      searchParams: new URLSearchParams(),
      user,
    });
    if ("error" in resolved) throw new Error(resolved.error);
    const { context } = resolved;
    const report = await performanceReport.buildPerformanceReport({ context });
    return {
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
    };
  });

  const performanceSummary = await measure(async () => {
    const resolved = await resolveAnalyticsRequestContext({
      searchParams: new URLSearchParams(),
      user,
    });
    if ("error" in resolved) throw new Error(resolved.error);
    const { context } = resolved;
    const report = await performanceReport.buildPerformanceReport({
      context,
      includeDetails: false,
    });
    return {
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
      }),
    };
  });

  process.stdout.write(
    `${JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        basis: "analytics queries only; authentication query excluded",
        adminOverview: overview,
        performanceReport: performanceResult,
        performanceSummary,
      },
      null,
      2
    )}\n`
  );

  await client.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
