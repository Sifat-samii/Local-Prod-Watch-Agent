import type { SessionUser } from "@/lib/session-types";
import { answerDocsQuestion } from "./answer-docs";
import { answerLiveQuestion } from "./answer-live";
import { answerAnalyzeQuestion } from "./answer-analyze";
import { routeAssistantQuestion } from "./routing/intent";
import type { AssistantFilterInput } from "./tools/resolve-filters";
import type { AssistantMode, AssistantResult } from "./schema";

/**
 * Top-level chat orchestrator.
 * Mode "metrics" forces tools; "analyze" forces analyze; "ask" auto-routes.
 */
export async function answerAssistantChat(input: {
  user: SessionUser;
  message: string;
  mode?: AssistantMode;
  filters?: AssistantFilterInput;
}): Promise<AssistantResult> {
  if (input.mode === "metrics") {
    return answerLiveQuestion(input.user, input.message, input.filters);
  }
  if (input.mode === "analyze") {
    return answerAnalyzeQuestion(input.user, input.message, input.filters);
  }

  const route = routeAssistantQuestion(input.message);
  if (route === "analyze") {
    return answerAnalyzeQuestion(input.user, input.message, input.filters);
  }
  if (route === "tools") {
    return answerLiveQuestion(input.user, input.message, input.filters);
  }
  return answerDocsQuestion(input.message);
}
