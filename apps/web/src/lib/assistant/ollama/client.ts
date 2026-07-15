import { getAssistantConfig } from "../config";
import { ollamaBreaker, type CircuitState } from "./circuit-breaker";

/**
 * Thin server-only Ollama client. Browsers never call Ollama directly; only
 * these helpers (invoked from assistant API routes) talk to it.
 */

export class OllamaUnavailableError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "OllamaUnavailableError";
  }
}

export type OllamaChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onAbort, { once: true });
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onAbort);
  }
}

export type OllamaHealth = {
  ollama: "up" | "down";
  circuit: CircuitState;
  models: string[];
  chatModel: string;
  chatModelReady: boolean;
  embedModel: string;
  embedModelReady: boolean;
  checkedAt: string;
};

function modelMatches(available: string[], target: string): boolean {
  const base = target.split(":")[0];
  return available.some((name) => name === target || name.split(":")[0] === base);
}

export async function checkOllamaHealth(): Promise<OllamaHealth> {
  const config = getAssistantConfig();
  const checkedAt = new Date().toISOString();
  const circuit = ollamaBreaker.state();

  try {
    const res = await fetchWithTimeout(
      `${config.ollamaBaseUrl}/api/tags`,
      { method: "GET", headers: { accept: "application/json" } },
      config.healthTimeoutMs
    );
    if (!res.ok) throw new Error(`Ollama /api/tags ${res.status}`);
    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = (data.models ?? [])
      .map((m) => m.name)
      .filter((name): name is string => typeof name === "string");
    return {
      ollama: "up",
      circuit: ollamaBreaker.state(),
      models,
      chatModel: config.chatModel,
      chatModelReady: modelMatches(models, config.chatModel),
      embedModel: config.embedModel,
      embedModelReady: modelMatches(models, config.embedModel),
      checkedAt,
    };
  } catch {
    return {
      ollama: "down",
      circuit,
      models: [],
      chatModel: config.chatModel,
      chatModelReady: false,
      embedModel: config.embedModel,
      embedModelReady: false,
      checkedAt,
    };
  }
}

/**
 * Deterministic JSON chat. Forces temperature 0 and Ollama's JSON output mode so
 * responses are parseable and reproducible. Throws {@link OllamaUnavailableError}
 * when the breaker is open or the request fails, so callers can render the
 * offline state instead of a hard error.
 */
export async function ollamaChatJson(
  messages: OllamaChatMessage[],
  options: { signal?: AbortSignal } = {}
): Promise<string> {
  const config = getAssistantConfig();

  if (ollamaBreaker.shouldBlock()) {
    throw new OllamaUnavailableError("Assistant circuit is open");
  }

  try {
    const res = await fetchWithTimeout(
      `${config.ollamaBaseUrl}/api/chat`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: config.chatModel,
          messages,
          stream: false,
          format: "json",
          keep_alive: "5m",
          options: {
            temperature: 0,
            num_predict: config.numPredict,
          },
        }),
      },
      config.chatTimeoutMs,
      options.signal
    );

    if (!res.ok) throw new Error(`Ollama /api/chat ${res.status}`);
    const data = (await res.json()) as { message?: { content?: string } };
    const content = data.message?.content;
    if (!content) throw new Error("Ollama returned an empty message");
    ollamaBreaker.recordSuccess();
    return content;
  } catch (error) {
    ollamaBreaker.recordFailure();
    throw new OllamaUnavailableError("Ollama chat request failed", error);
  }
}
