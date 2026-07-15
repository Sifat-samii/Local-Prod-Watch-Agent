import type { AssistantFact, AssistantToolResult } from "../tools/envelope";
import { wrapAsData } from "../security/injection";

/**
 * Evidence package: deterministic facts + serialized tool payloads for narration.
 * Numbers in `facts` are the only allowed numeric claims in the final answer.
 */

export type EvidencePackage = {
  facts: AssistantFact[];
  limitations: string[];
  toolNames: string[];
  generatedAt: string;
  filters: {
    workDate?: string;
    shiftId?: string;
    windowStart?: string;
    windowEnd?: string;
    isLive?: boolean;
  };
  /** Compact JSON for the model (DATA-wrapped). */
  narrativeData: string;
};

export function buildEvidencePackage(results: AssistantToolResult[]): EvidencePackage {
  const okResults = results.filter((r) => r.status === "ok" || r.status === "empty");
  const facts = okResults.flatMap((r) =>
    r.facts.map((f) => ({
      ...f,
      source: `${r.tool}:${f.source}`,
    }))
  );
  const limitations = [
    ...new Set(okResults.flatMap((r) => r.limitations)),
    ...results.filter((r) => r.status === "error" || r.status === "unsupported").map((r) => r.error ?? r.tool),
  ];

  const primary = okResults.find((r) => r.status === "ok") ?? okResults[0];
  const compact = okResults.map((r) => ({
    tool: r.tool,
    status: r.status,
    generatedAt: r.generatedAt,
    filters: r.filters,
    limitations: r.limitations,
    facts: r.facts,
    data: r.data,
    error: r.error,
  }));

  return {
    facts,
    limitations,
    toolNames: results.map((r) => r.tool),
    generatedAt: primary?.generatedAt ?? new Date().toISOString(),
    filters: primary?.filters ?? {},
    narrativeData: wrapAsData(
      "assistant-tools",
      JSON.stringify(compact, null, 2).slice(0, 14_000)
    ),
  };
}

/** Deterministic summary built only from facts — accurate even if Ollama is down. */
export function buildDeterministicSummary(evidence: EvidencePackage): string {
  if (evidence.facts.length === 0) {
    return "No live analytics facts were available for that question with the current filters.";
  }

  const filterBits = [
    evidence.filters.workDate ? `workDate ${evidence.filters.workDate}` : null,
    evidence.filters.shiftId ? `shift ${evidence.filters.shiftId}` : null,
    evidence.filters.isLive === true
      ? "live window"
      : evidence.filters.isLive === false
        ? "historical window"
        : null,
  ].filter(Boolean);

  const filterLine = filterBits.length ? ` (${filterBits.join(", ")})` : "";
  const topFacts = evidence.facts
    .filter((f) => typeof f.value === "number" || typeof f.value === "string")
    .slice(0, 6)
    .map((f) => {
      const unit = f.unit ? ` ${f.unit}` : "";
      return `${f.label}: ${f.value}${unit}`;
    });

  return `Live analytics${filterLine}. ${topFacts.join(" · ")}.`;
}

export function formatFactLines(facts: AssistantFact[]): string {
  return facts
    .map((f) => {
      const unit = f.unit ? ` ${f.unit}` : "";
      return `- ${f.label}: ${String(f.value)}${unit} [${f.source}]`;
    })
    .join("\n");
}
