import {
  ANALYTICS_METRIC_CONTRACTS,
  type AnalyticsMetricContract,
} from "@/lib/analytics/contracts";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";
import { getMetricContract } from "./metric-availability";

export type MetricDefinitionInput = { metricId?: string; query?: string };

type MetricDefinitionData =
  | { contract: AnalyticsMetricContract }
  | { contracts: AnalyticsMetricContract[] };

export function getMetricDefinitionTool(
  input: MetricDefinitionInput
): AssistantToolResult<MetricDefinitionData> {
  const needle = (input.metricId ?? input.query ?? "").trim();
  if (!needle) {
    const all = Object.values(ANALYTICS_METRIC_CONTRACTS);
    return makeToolResult({
      tool: "get_metric_definition",
      status: "ok",
      filters: {},
      metricIds: all.map((c) => c.id),
      limitations: ["Definitions only — no live values."],
      facts: all.map((c) =>
        fact(c.id, c.name, c.availability, `ANALYTICS_METRIC_CONTRACTS.${c.id}`)
      ),
      data: { contracts: all },
    });
  }

  const contract =
    getMetricContract(needle) ??
    Object.values(ANALYTICS_METRIC_CONTRACTS).find(
      (c) =>
        c.id === needle ||
        c.name.toLowerCase() === needle.toLowerCase() ||
        c.id.replaceAll("_", " ") === needle.toLowerCase()
    ) ??
    null;

  if (!contract) {
    return makeToolResult<MetricDefinitionData>({
      tool: "get_metric_definition",
      status: "empty",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: `No metric contract matches "${needle}".`,
    });
  }

  return makeToolResult({
    tool: "get_metric_definition",
    status: "ok",
    filters: {},
    metricIds: [contract.id],
    limitations:
      contract.availability === "unavailable"
        ? ["This metric is unavailable and must not be estimated."]
        : contract.caveats.slice(),
    facts: [
      fact("availability", "Availability", contract.availability, `contract:${contract.id}`),
      fact("type", "Type", contract.type, `contract:${contract.id}`),
      fact("population", "Population", contract.population, `contract:${contract.id}`),
      fact("includes", "Includes", contract.includes, `contract:${contract.id}`),
      fact("excludes", "Excludes", contract.excludes, `contract:${contract.id}`),
    ],
    data: { contract },
  });
}
