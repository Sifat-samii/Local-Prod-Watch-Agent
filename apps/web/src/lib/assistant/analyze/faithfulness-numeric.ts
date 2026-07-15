import type { CandidateAnswer } from "../schema";
import type { AssistantFact } from "../tools/envelope";
import {
  extractStatusTokens,
  INACTIVE_STATUS_TOKENS,
  KNOWN_STATUS_TOKENS,
} from "../routing/glossary";
import type { FaithfulnessResult } from "./faithfulness";

/**
 * Numeric + status faithfulness for tool-backed answers.
 * Every number in the narrative must appear in tool facts/evidence.
 */

const NUMBER_PATTERN = /(?<![\w./-])(-?\d+(?:\.\d+)?)(?![\w./-])/g;
const ACTIVE_CLAIM_WORDS = /\b(active|current|currently|live|valid|in use|ongoing)\b/;
const NEGATION_WORDS =
  /\b(no|not|never|non-active|inactive|legacy|deprecated|removed|replaced|former|old)\b/;

export function extractNumbers(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(NUMBER_PATTERN)) {
    out.push(normalizeNumber(match[1]));
  }
  return out;
}

export function normalizeNumber(raw: string): string {
  if (raw.includes(".")) {
    const n = Number(raw);
    if (!Number.isFinite(n)) return raw;
    return String(Math.round(n * 1000) / 1000);
  }
  return String(Number(raw));
}

export function buildAllowedNumberSet(facts: AssistantFact[], extraText = ""): Set<string> {
  const allowed = new Set<string>();
  for (const fact of facts) {
    if (typeof fact.value === "number" && Number.isFinite(fact.value)) {
      allowed.add(normalizeNumber(String(fact.value)));
    } else if (typeof fact.value === "string") {
      for (const n of extractNumbers(fact.value)) allowed.add(n);
    }
  }
  for (const n of extractNumbers(extraText)) allowed.add(n);
  return allowed;
}

function collectNarrative(answer: CandidateAnswer): string {
  return [
    answer.summary,
    ...answer.sections.flatMap((s) => [s.heading, s.body]),
    ...answer.caveats,
  ].join("\n");
}

export function checkNumericFaithfulness(
  answer: CandidateAnswer,
  facts: AssistantFact[],
  evidenceText = ""
): FaithfulnessResult {
  const violations: string[] = [];
  const allowed = buildAllowedNumberSet(facts, evidenceText);
  for (const n of extractNumbers(collectNarrative(answer))) {
    if (!allowed.has(n)) {
      violations.push(`Narrative number ${n} is not present in tool evidence/facts.`);
    }
  }
  return { ok: violations.length === 0, violations };
}

export function checkToolAnswerFaithfulness(
  answer: CandidateAnswer,
  facts: AssistantFact[],
  evidenceText: string
): FaithfulnessResult {
  const violations: string[] = [];
  const narrative = collectNarrative(answer);
  const evidenceTokens = new Set(extractStatusTokens(evidenceText.toLowerCase()));

  for (const token of new Set(extractStatusTokens(narrative))) {
    if (KNOWN_STATUS_TOKENS.has(token)) continue;
    if (evidenceTokens.has(token)) continue;
    violations.push(`Answer mentions an unknown/invented status token: ${token}`);
  }

  for (const sentence of narrative.toLowerCase().split(/(?<=[.!?])\s+|\n+/)) {
    for (const inactive of INACTIVE_STATUS_TOKENS) {
      if (!sentence.includes(inactive)) continue;
      if (ACTIVE_CLAIM_WORDS.test(sentence) && !NEGATION_WORDS.test(sentence)) {
        violations.push(`Inactive status '${inactive}' described as active: "${sentence}"`);
      }
    }
  }

  const numeric = checkNumericFaithfulness(answer, facts, evidenceText);
  violations.push(...numeric.violations);
  return { ok: violations.length === 0, violations };
}
