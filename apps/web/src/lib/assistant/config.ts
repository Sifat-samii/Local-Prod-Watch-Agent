/**
 * Admin Assistant runtime configuration.
 *
 * Core Production Tracker does not depend on Ollama. Defaults favor fast,
 * accurate tool answers: narration on metrics/analyze is OFF unless enabled.
 */

function readBool(value: string | undefined, fallback: boolean): boolean {
  if (value == null) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off", ""].includes(normalized)) return false;
  return fallback;
}

function readInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export type AssistantConfig = {
  enabled: boolean;
  ollamaBaseUrl: string;
  chatModel: string;
  embedModel: string;
  chatTimeoutMs: number;
  healthTimeoutMs: number;
  maxMessageLength: number;
  /** When false (default), metrics/analyze return tool facts immediately — no Ollama wait. */
  narrateToolAnswers: boolean;
  /** Caps Ollama token generation for faster docs replies. */
  numPredict: number;
  docsTopK: number;
};

export function getAssistantConfig(): AssistantConfig {
  return {
    enabled: readBool(process.env.ASSISTANT_ENABLED, false),
    ollamaBaseUrl: (process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434").replace(/\/+$/, ""),
    chatModel: process.env.OLLAMA_CHAT_MODEL ?? "qwen3:8b",
    embedModel: process.env.OLLAMA_EMBED_MODEL ?? "qwen3-embedding:0.6b",
    chatTimeoutMs: readInt(process.env.OLLAMA_CHAT_TIMEOUT_MS, 35_000),
    healthTimeoutMs: readInt(process.env.OLLAMA_HEALTH_TIMEOUT_MS, 2_500),
    maxMessageLength: 2_000,
    narrateToolAnswers: readBool(process.env.ASSISTANT_NARRATE_TOOLS, false),
    numPredict: readInt(process.env.OLLAMA_NUM_PREDICT, 512),
    docsTopK: readInt(process.env.ASSISTANT_DOCS_TOP_K, 4),
  };
}

export function isAssistantEnabled(): boolean {
  return getAssistantConfig().enabled;
}
