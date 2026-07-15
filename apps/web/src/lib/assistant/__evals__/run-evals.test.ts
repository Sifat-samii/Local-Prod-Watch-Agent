import { describe, expect, it } from "vitest";
import { GOLDEN_CASES } from "./docs-golden";
import { answerDocsQuestion } from "@/lib/assistant/answer-docs";
import { checkOllamaHealth } from "@/lib/assistant/ollama/client";
import { isAssistantAnswer } from "@/lib/assistant/schema";

/**
 * Gated golden-suite runner. Requires a live Ollama and an opt-in env flag so
 * the default `pnpm test` (no Ollama) stays green:
 *
 *   RUN_ASSISTANT_EVALS=1 ASSISTANT_ENABLED=true pnpm --filter @production-tracker/web test
 */
const ENABLED = process.env.RUN_ASSISTANT_EVALS === "1";

function renderAnswerText(result: Awaited<ReturnType<typeof answerDocsQuestion>>): string {
  if (!isAssistantAnswer(result)) return result.message.toLowerCase();
  return [
    result.summary,
    ...result.sections.flatMap((s) => [s.heading, s.body]),
    ...result.caveats,
  ]
    .join("\n")
    .toLowerCase();
}

describe.skipIf(!ENABLED)("assistant golden evals (live Ollama)", () => {
  it("has a reachable model before running cases", async () => {
    const health = await checkOllamaHealth();
    expect(health.ollama, "Ollama must be up for evals").toBe("up");
    expect(health.chatModelReady, "chat model must be pulled").toBe(true);
  });

  for (const testCase of GOLDEN_CASES) {
    it(`[${testCase.id}] ${testCase.question}`, async () => {
      const result = await answerDocsQuestion(testCase.question);
      const text = renderAnswerText(result);
      const { expect: expectation } = testCase;

      if (expectation.status) {
        expect(result.status).toBe(expectation.status);
      }
      if (expectation.requireCitation && isAssistantAnswer(result)) {
        expect(result.citations.length).toBeGreaterThan(0);
      }
      for (const needle of expectation.mustInclude ?? []) {
        expect(text).toContain(needle);
      }
      for (const banned of expectation.mustExclude ?? []) {
        expect(text).not.toContain(banned);
      }
    });
  }
});
