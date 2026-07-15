import { ANALYTICS_CONTRACT_VERSION, ANALYTICS_TIMEZONE } from "@/lib/analytics/contracts";

/**
 * Envelope for every assistant tool result.
 *
 * Tools wrap existing analytics builders. They must not invent formulas.
 * The envelope carries freshness + limitations so the model (and faithfulness
 * gate) can cite exact sources without re-querying.
 */

export type AssistantToolStatus = "ok" | "error" | "unsupported" | "empty";

export type AssistantFact = {
  /** Stable id within the tool, e.g. "kpis.needCorrection". */
  key: string;
  label: string;
  value: string | number | boolean | null;
  /** Human unit, e.g. "files", "minutes", "%". */
  unit?: string;
  /** Contract id or tool field path for citation. */
  source: string;
};

export type AssistantToolResult<T = unknown> = {
  tool: string;
  status: AssistantToolStatus;
  generatedAt: string;
  timezone: typeof ANALYTICS_TIMEZONE;
  contractVersion: typeof ANALYTICS_CONTRACT_VERSION;
  /** Applied admin filters (may be ignored by snapshot-only tools). */
  filters: {
    workDate?: string;
    shiftId?: string;
    fromDate?: string;
    toDate?: string;
    windowStart?: string;
    windowEnd?: string;
    isLive?: boolean;
  };
  /** Metric contract ids touched by this result. */
  metricIds: string[];
  limitations: string[];
  facts: AssistantFact[];
  /** Compact payload for narration / evidence; already row-capped. */
  data: T | null;
  error?: string;
};

export function makeToolResult<T>(
  input: Omit<AssistantToolResult<T>, "timezone" | "contractVersion" | "generatedAt"> & {
    generatedAt?: string;
  }
): AssistantToolResult<T> {
  return {
    timezone: ANALYTICS_TIMEZONE,
    contractVersion: ANALYTICS_CONTRACT_VERSION,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    ...input,
  };
}

export function fact(
  key: string,
  label: string,
  value: string | number | boolean | null,
  source: string,
  unit?: string
): AssistantFact {
  return unit == null ? { key, label, value, source } : { key, label, value, source, unit };
}
