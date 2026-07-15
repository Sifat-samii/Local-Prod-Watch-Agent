import type { SessionUser } from "@/lib/session-types";
import { getAssistantConfig } from "./config";
import { sanitizeUserMessage } from "./security/injection";
import {
  detectUnsupportedMetricRequest,
  unsupportedMetricMessage,
} from "./tools/metric-availability";
import { selectAnalyzeToolCalls } from "./routing/intent";
import { runAssistantTools } from "./tools/registry";
import type { AssistantFilterInput } from "./tools/resolve-filters";
import { buildEvidencePackage } from "./analyze/evidence-package";
import {
  anomaliesToActions,
  buildAnalyzeSummary,
  detectAnomalies,
  type AssistantAnomaly,
} from "./analyze/anomalies";
import {
  caveatsForMetricIds,
  collectMetricIdsFromToolResults,
} from "./analyze/contract-caveats";
import { actionsForTools } from "./analyze/deep-links";
import { buildAnalyzeMessages, buildRepairMessages } from "./prompt/system";
import { ANALYZE_PROMPT_VERSION } from "./prompt/versions";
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
 * Analyze mode: tools → code anomalies → contract caveats → optional narration.
 * Anomalies and actions are always server-authored (reproducible without Ollama).
 */
export async function answerAnalyzeQuestion(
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

  const calls = selectAnalyzeToolCalls(message);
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
      message: err || "Analyze tools returned no data for that question.",
    };
  }

  const evidence = buildEvidencePackage(toolRun.results);
  const filterContext: AssistantFilterInput = {
    workDate: evidence.filters.workDate ?? filters?.workDate,
    shiftId: evidence.filters.shiftId ?? filters?.shiftId,
    fromDate: filters?.fromDate,
    toDate: filters?.toDate,
  };

  const anomalies = detectAnomalies(evidence, filterContext);
  const metricIds = collectMetricIdsFromToolResults(toolRun.results);
  const contractCaveats = caveatsForMetricIds(metricIds);
  const caveats = [
    ...new Set([...contractCaveats, ...evidence.limitations.slice(0, 4)]),
  ].slice(0, 12);

  const actions = [
    ...anomaliesToActions(anomalies),
    ...actionsForTools(evidence.toolNames, filterContext),
  ]
    .filter((a, i, arr) => arr.findIndex((x) => x.href === a.href) === i)
    .slice(0, 6);

  const fallbackAnswer: CandidateAnswer = {
    summary: buildAnalyzeSummary(evidence, anomalies),
    sections: [],
    citations: [],
    caveats: caveats.slice(0, 6),
    confidence: "high",
  };

  let narrative = fallbackAnswer;

  if (config.narrateToolAnswers) {
    try {
      const anomalyLines = anomalies.map(
        (a) => `[${a.severity}] ${a.title}: ${a.detail}`
      );
      const baseMessages = buildAnalyzeMessages(
        message,
        evidence,
        anomalyLines,
        caveats
      );
      let attempt = await narrate(baseMessages, evidence.facts, evidence.narrativeData);
      if (!attempt.ok && attempt.raw) {
        const repair = buildRepairMessages(baseMessages, attempt.raw, attempt.violations);
        attempt = await narrate(repair, evidence.facts, evidence.narrativeData);
      }
      if (attempt.ok && attempt.answer) {
        narrative = {
          ...attempt.answer,
          sections: attempt.answer.sections
            .filter((s) => s.heading.toLowerCase() !== "attention signals")
            .slice(0, 6),
          confidence: attempt.answer.confidence === "low" ? "medium" : attempt.answer.confidence,
          caveats: [...new Set([...(attempt.answer.caveats ?? []), ...caveats])].slice(0, 8),
        };
      }
    } catch (error) {
      if (!(error instanceof OllamaUnavailableError)) throw error;
    }
  }

  return {
    ...narrative,
    status: "ok",
    mode: "analyze",
    generatedAt: evidence.generatedAt,
    promptVersion: ANALYZE_PROMPT_VERSION,
    evidenceRefs: evidence.toolNames.map((tool) => ({
      docPath: `tool:${tool}`,
      section: evidence.filters.workDate
        ? `${evidence.filters.workDate}/${evidence.filters.shiftId ?? ""}`
        : "live",
    })),
    facts: evidence.facts,
    toolsUsed: evidence.toolNames,
    anomalies: anomalies satisfies AssistantAnomaly[],
    actions,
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
