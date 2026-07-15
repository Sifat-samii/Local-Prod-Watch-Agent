import type { SessionUser } from "@/lib/session-types";
import { getAssistantConfig } from "./config";
import { sanitizeUserMessage } from "./security/injection";
import {
  detectUnsupportedMetricRequest,
  unsupportedMetricMessage,
} from "./tools/metric-availability";
import { selectToolCalls } from "./routing/intent";
import { runAssistantTools } from "./tools/registry";
import type { AssistantFilterInput } from "./tools/resolve-filters";
import {
  buildDeterministicSummary,
  buildEvidencePackage,
} from "./analyze/evidence-package";
import { buildMetricsMessages, buildRepairMessages } from "./prompt/system";
import { METRICS_PROMPT_VERSION } from "./prompt/versions";
import { ollamaChatJson, OllamaUnavailableError, type OllamaChatMessage } from "./ollama/client";
import { CandidateAnswerSchema, type AssistantResult, type CandidateAnswer } from "./schema";
import { checkToolAnswerFaithfulness } from "./analyze/faithfulness-numeric";
import type { AssistantFact } from "./tools/envelope";

function parseCandidate(raw: string): CandidateAnswer | null {
  const open = "<" + "think" + ">";
  const close = "</" + "think" + ">";
  const thinkBlock = new RegExp(`${open}[\\s\\S]*?${close}`, "gi");
  const cleaned = raw.replace(thinkBlock, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    const result = CandidateAnswerSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/**
 * Live metrics answer. Accuracy rule:
 * 1) Tools produce authoritative facts.
 * 2) Final answer ALWAYS includes those server facts.
 * 3) LLM narration is optional polish; on faithfulness failure or offline
 *    model we fall back to a deterministic summary (never invent numbers).
 */
export async function answerLiveQuestion(
  user: SessionUser,
  rawMessage: string,
  filters?: AssistantFilterInput
): Promise<AssistantResult> {
  const config = getAssistantConfig();
  const message = sanitizeUserMessage(rawMessage, config.maxMessageLength);

  const unsupported = detectUnsupportedMetricRequest(message);
  if (unsupported) {
    return {
      status: "unsupported_metric",
      message: unsupportedMetricMessage(unsupported),
    };
  }

  const calls = selectToolCalls(message);
  const toolRun = await runAssistantTools(user, calls, filters);
  if (toolRun.filterError) {
    return {
      status: "insufficient_evidence",
      message: `Could not resolve admin filters: ${toolRun.filterError}`,
    };
  }

  const okTools = toolRun.results.filter((r) => r.status === "ok");
  if (okTools.length === 0) {
    const err = toolRun.results.map((r) => r.error).filter(Boolean).join("; ");
    return {
      status: "insufficient_evidence",
      message: err || "Live analytics tools returned no data for that question.",
    };
  }

  const evidence = buildEvidencePackage(toolRun.results);
  const fallbackAnswer: CandidateAnswer = {
    summary: buildDeterministicSummary(evidence),
    sections: [],
    citations: [],
    caveats: evidence.limitations.slice(0, 4),
    confidence: "high",
  };

  let narrative = fallbackAnswer;

  // Fast path: skip Ollama for tool answers (default). Facts stay exact.
  if (config.narrateToolAnswers) {
    try {
      const baseMessages = buildMetricsMessages(message, evidence);
      let attempt = await narrate(baseMessages, evidence.facts, evidence.narrativeData);
      if (!attempt.ok && attempt.raw) {
        const repair = buildRepairMessages(baseMessages, attempt.raw, attempt.violations);
        attempt = await narrate(repair, evidence.facts, evidence.narrativeData);
      }
      if (attempt.ok && attempt.answer) {
        narrative = {
          ...attempt.answer,
          confidence: attempt.answer.confidence === "low" ? "medium" : attempt.answer.confidence,
          caveats: [
            ...new Set([...(attempt.answer.caveats ?? []), ...evidence.limitations.slice(0, 4)]),
          ].slice(0, 8),
        };
      }
    } catch (error) {
      if (!(error instanceof OllamaUnavailableError)) throw error;
    }
  }

  return {
    ...narrative,
    status: "ok",
    mode: "metrics",
    generatedAt: evidence.generatedAt,
    promptVersion: METRICS_PROMPT_VERSION,
    evidenceRefs: evidence.toolNames.map((tool) => ({
      docPath: `tool:${tool}`,
      section: evidence.filters.workDate
        ? `${evidence.filters.workDate}/${evidence.filters.shiftId ?? ""}`
        : "live",
    })),
    facts: evidence.facts,
    toolsUsed: evidence.toolNames,
    anomalies: [],
    actions: [],
  };
}

async function narrate(
  messages: OllamaChatMessage[],
  facts: AssistantFact[],
  evidenceText: string
): Promise<
  | { ok: true; answer: CandidateAnswer; raw: string; violations: [] }
  | { ok: false; answer: null; raw: string | null; violations: string[] }
> {
  const raw = await ollamaChatJson(messages);
  const candidate = parseCandidate(raw);
  if (!candidate) {
    return {
      ok: false,
      answer: null,
      raw,
      violations: ["Response was not valid JSON in the required shape."],
    };
  }
  const faithfulness = checkToolAnswerFaithfulness(candidate, facts, evidenceText);
  if (!faithfulness.ok) {
    return { ok: false, answer: null, raw, violations: faithfulness.violations };
  }
  return { ok: true, answer: candidate, raw, violations: [] };
}
