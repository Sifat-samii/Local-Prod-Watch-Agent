import {
  ANALYTICS_CONTRACT_VERSION,
  ANALYTICS_TIMEZONE,
  type AnalyticsMetricType,
} from "./contracts";

export type AnalyticsResponseMetadata = {
  contractVersion: string;
  generatedAt: string;
  timezone: string;
  timeBasis: AnalyticsMetricType | "mixed";
  freshness: "live" | "historical";
  appliedWindow: {
    workDate: string;
    shiftId: string;
    windowStart: string;
    windowEnd: string;
  };
  warnings: string[];
};

export function buildAnalyticsResponseMetadata(input: {
  generatedAt: Date;
  workDate: string;
  shiftId: string;
  windowStart: Date;
  windowEnd: Date;
  isLive: boolean;
  timeBasis?: AnalyticsResponseMetadata["timeBasis"];
  warnings?: string[];
}): AnalyticsResponseMetadata {
  return {
    contractVersion: ANALYTICS_CONTRACT_VERSION,
    generatedAt: input.generatedAt.toISOString(),
    timezone: ANALYTICS_TIMEZONE,
    timeBasis: input.timeBasis ?? "mixed",
    freshness: input.isLive ? "live" : "historical",
    appliedWindow: {
      workDate: input.workDate,
      shiftId: input.shiftId,
      windowStart: input.windowStart.toISOString(),
      windowEnd: input.windowEnd.toISOString(),
    },
    warnings: input.warnings ?? [],
  };
}
