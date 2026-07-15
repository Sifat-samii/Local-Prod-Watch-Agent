import {
  ANALYTICS_METRIC_CONTRACTS,
  type AnalyticsMetricContract,
} from "@/lib/analytics/contracts";

/**
 * Metric availability gate. Unavailable contracts must be refused — never
 * emitted as zero or invented from related proxies.
 */

const CONTRACTS_BY_ID = new Map<string, AnalyticsMetricContract>(
  Object.values(ANALYTICS_METRIC_CONTRACTS).map((c) => [c.id, c])
);

const ALIAS_TO_CONTRACT_ID: Record<string, string> = {
  "first pass": "first_pass_approval",
  "first-pass": "first_pass_approval",
  "first pass approval": "first_pass_approval",
  "first-pass approval": "first_pass_approval",
  "qc escape": "qc1_escape",
  "qc1 escape": "qc1_escape",
  "escape rate": "qc1_escape",
  "productive time": "productive_time",
  productivity: "productive_time",
  sla: "sla",
  "sla compliance": "sla",
  capacity: "capacity",
  "capacity requirement": "capacity",
  "agent uptime": "agent_uptime_history",
  "uptime history": "agent_uptime_history",
};

export function getMetricContract(idOrName: string): AnalyticsMetricContract | null {
  const direct = CONTRACTS_BY_ID.get(idOrName);
  if (direct) return direct;
  const byKey = (ANALYTICS_METRIC_CONTRACTS as Record<string, AnalyticsMetricContract>)[idOrName];
  if (byKey) return byKey;
  const alias = ALIAS_TO_CONTRACT_ID[idOrName.trim().toLowerCase()];
  return alias ? CONTRACTS_BY_ID.get(alias) ?? null : null;
}

export function isMetricSupported(idOrName: string): boolean {
  const contract = getMetricContract(idOrName);
  return contract?.availability === "supported";
}

/**
 * Detects known unsupported metric requests in free text so we can refuse
 * before calling tools that would only give a nearby (misleading) number.
 */
export function detectUnsupportedMetricRequest(message: string): AnalyticsMetricContract | null {
  const lower = message.toLowerCase();
  for (const [alias, id] of Object.entries(ALIAS_TO_CONTRACT_ID)) {
    if (lower.includes(alias)) {
      const contract = CONTRACTS_BY_ID.get(id);
      if (contract?.availability === "unavailable") return contract;
    }
  }
  for (const contract of CONTRACTS_BY_ID.values()) {
    if (contract.availability !== "unavailable") continue;
    if (lower.includes(contract.name.toLowerCase()) || lower.includes(contract.id.replaceAll("_", " "))) {
      return contract;
    }
  }
  return null;
}

export function unsupportedMetricMessage(contract: AnalyticsMetricContract): string {
  const caveats = contract.caveats.length ? ` ${contract.caveats.join(" ")}` : "";
  return `"${contract.name}" is not a supported Production Tracker metric yet (contract ${contract.id}). It is marked unavailable and must not be estimated from related counts.${caveats}`;
}
