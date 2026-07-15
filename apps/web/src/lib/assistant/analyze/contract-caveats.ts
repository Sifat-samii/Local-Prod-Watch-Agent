import {
  ANALYTICS_METRIC_CONTRACTS,
  type AnalyticsMetricContract,
} from "@/lib/analytics/contracts";

/**
 * Pull caveats from metric contracts for tools that cite supported metric ids.
 * Never invent alternative formulas — only surface the contract text.
 */

export function caveatsForMetricIds(metricIds: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  for (const id of metricIds) {
    const contract = findContract(id);
    if (!contract) continue;
    for (const caveat of contract.caveats) {
      const line = `${contract.name}: ${caveat}`;
      if (seen.has(line)) continue;
      seen.add(line);
      out.push(line);
    }
    if (contract.availability === "unavailable") {
      const line = `${contract.name} is unavailable and must not be estimated.`;
      if (!seen.has(line)) {
        seen.add(line);
        out.push(line);
      }
    }
  }

  return out.slice(0, 10);
}

function findContract(idOrKey: string): AnalyticsMetricContract | null {
  const byId = Object.values(ANALYTICS_METRIC_CONTRACTS).find((c) => c.id === idOrKey);
  if (byId) return byId;
  const byKey = (ANALYTICS_METRIC_CONTRACTS as Record<string, AnalyticsMetricContract>)[idOrKey];
  return byKey ?? null;
}

/** Collect metric ids referenced on tool envelopes. */
export function collectMetricIdsFromToolResults(
  results: Array<{ metricIds?: string[] }>
): string[] {
  return [...new Set(results.flatMap((r) => r.metricIds ?? []))];
}
