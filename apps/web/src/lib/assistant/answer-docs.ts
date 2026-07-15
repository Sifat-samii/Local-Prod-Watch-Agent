import { getAssistantConfig } from "./config";
import { retrieve } from "./knowledge/retrieve";
import { buildAskMessages, buildRepairMessages } from "./prompt/system";
import { ASK_PROMPT_VERSION } from "./prompt/versions";
import { ollamaChatJson, OllamaUnavailableError, type OllamaChatMessage } from "./ollama/client";
import { CandidateAnswerSchema, type AssistantResult, type CandidateAnswer } from "./schema";
import { checkFaithfulness } from "./analyze/faithfulness";
import { sanitizeUserMessage } from "./security/injection";
import type { RetrievedChunk } from "./knowledge/retrieve";

/** Extract the first balanced JSON object from model output. */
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
 * Answer a documentation question (ask / docs mode). Retrieval and validation
 * are deterministic; Ollama only narrates the retrieved evidence.
 */
export async function answerDocsQuestion(rawMessage: string): Promise<AssistantResult> {
  const config = getAssistantConfig();
  const message = sanitizeUserMessage(rawMessage, config.maxMessageLength);

  const retrieval = retrieve(message, { topK: config.docsTopK });
  if (!retrieval.hasEvidence) {
    return {
      status: "insufficient_evidence",
      message:
        "I couldn't find anything about that in the Production Tracker documentation I'm allowed to use.",
    };
  }

  const evidence: RetrievedChunk[] = retrieval.chunks;
  const baseMessages = buildAskMessages(message, evidence);

  try {
    let candidate = await attempt(baseMessages, evidence);
    if (!candidate.ok && candidate.raw != null) {
      const repairMessages = buildRepairMessages(baseMessages, candidate.raw, candidate.violations);
      candidate = await attempt(repairMessages, evidence);
    }

    if (!candidate.ok || !candidate.answer) {
      return {
        status: "insufficient_evidence",
        message:
          "I couldn't produce a documentation-grounded answer I can stand behind for that question.",
      };
    }

    return {
      ...candidate.answer,
      status: "ok",
      mode: "ask",
      generatedAt: new Date().toISOString(),
      promptVersion: ASK_PROMPT_VERSION,
      evidenceRefs: evidence.map((chunk) => ({ docPath: chunk.docPath, section: chunk.section })),
      facts: [],
      toolsUsed: [],
      anomalies: [],
      actions: [],
    };
  } catch (error) {
    if (error instanceof OllamaUnavailableError) {
      return {
        status: "assistant_offline",
        message: "The assistant model is offline right now. Your dashboards are unaffected.",
      };
    }
    throw error;
  }
}

type AttemptResult =
  | { ok: true; answer: CandidateAnswer; raw: string; violations: [] }
  | { ok: false; answer: null; raw: string | null; violations: string[] };

async function attempt(
  messages: OllamaChatMessage[],
  evidence: RetrievedChunk[]
): Promise<AttemptResult> {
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

  const faithfulness = checkFaithfulness(candidate, evidence);
  if (!faithfulness.ok) {
    return { ok: false, answer: null, raw, violations: faithfulness.violations };
  }

  return { ok: true, answer: candidate, raw, violations: [] };
}
