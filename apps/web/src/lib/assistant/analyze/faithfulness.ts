import type { CandidateAnswer } from "../schema";
import type { RetrievedChunk } from "../knowledge/retrieve";
import {
  extractStatusTokens,
  INACTIVE_STATUS_TOKENS,
  KNOWN_STATUS_TOKENS,
} from "../routing/glossary";
import { isAllowlistedDoc } from "../knowledge/allowlist";

/**
 * Faithfulness gate for docs (ask-mode) answers.
 *
 * Hard-fails an answer that:
 *  - cites a doc that is not allowlisted or was not part of the evidence,
 *  - omits citations while asserting content,
 *  - mentions a status-shaped token that is neither a known status nor present
 *    in the retrieved evidence (invented status),
 *  - describes an inactive/legacy status (e.g. `in_qc`) as active/current.
 *
 * Numeric faithfulness is intentionally deferred to Phase 2 (live tools), where
 * numbers come from deterministic builders.
 */

export type FaithfulnessResult = {
  ok: boolean;
  violations: string[];
};

const ACTIVE_CLAIM_WORDS = /\b(active|current|currently|live|valid|in use|ongoing)\b/;
const NEGATION_WORDS = /\b(no|not|never|non-active|inactive|legacy|deprecated|removed|replaced|former|old)\b/;

function collectAnswerText(answer: CandidateAnswer): string {
  return [
    answer.summary,
    ...answer.sections.flatMap((section) => [section.heading, section.body]),
    ...answer.caveats,
  ].join("\n");
}

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

export function checkFaithfulness(
  answer: CandidateAnswer,
  evidence: RetrievedChunk[]
): FaithfulnessResult {
  const violations: string[] = [];

  const evidenceDocPaths = new Set(evidence.map((chunk) => chunk.docPath));
  const evidenceText = evidence.map((chunk) => chunk.text.toLowerCase()).join("\n");
  const evidenceTokens = new Set(extractStatusTokens(evidenceText));

  // 1. Citation integrity.
  for (const citation of answer.citations) {
    const docPath = citation.docPath.replaceAll("\\", "/");
    if (!isAllowlistedDoc(docPath)) {
      violations.push(`Citation references a non-allowlisted doc: ${docPath}`);
      continue;
    }
    if (!evidenceDocPaths.has(docPath as never)) {
      violations.push(`Citation references a doc not in the evidence: ${docPath}`);
    }
  }

  // 2. Missing citations while asserting content.
  const hasAssertion = answer.summary.trim().length > 0 || answer.sections.length > 0;
  if (hasAssertion && answer.citations.length === 0 && evidence.length > 0) {
    violations.push("Answer asserts content but provides no citation.");
  }

  const answerText = collectAnswerText(answer);
  const answerTextLower = answerText.toLowerCase();

  // 3. Invented status tokens.
  for (const token of new Set(extractStatusTokens(answerText))) {
    if (KNOWN_STATUS_TOKENS.has(token)) continue;
    if (evidenceTokens.has(token)) continue;
    violations.push(`Answer mentions an unknown/invented status token: ${token}`);
  }

  // 4. Inactive status described as active.
  for (const sentence of splitSentences(answerTextLower)) {
    for (const inactive of INACTIVE_STATUS_TOKENS) {
      if (!sentence.includes(inactive)) continue;
      if (ACTIVE_CLAIM_WORDS.test(sentence) && !NEGATION_WORDS.test(sentence)) {
        violations.push(`Inactive status '${inactive}' described as active: "${sentence}"`);
      }
    }
  }

  return { ok: violations.length === 0, violations };
}
