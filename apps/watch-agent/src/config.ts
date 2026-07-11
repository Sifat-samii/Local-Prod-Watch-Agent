import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import type { LogLevel } from "./logger";

export type AgentProfile = "local" | "network" | "large_files";

export const AGENT_VERSION = "2.0.0";

const INSECURE_AGENT_KEYS = new Set(["dev-agent-key", "change-me"]);
const DOTENV_LINE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/;

interface ProfileTuning {
  movePairMs: number;
  pollInterval: number;
  binaryInterval: number;
  writeFinishStabilityMs: number;
  writeFinishPollMs: number;
  largeFileStabilityMs: number;
}

const PROFILE_TUNING: Record<AgentProfile, ProfileTuning> = {
  local: {
    movePairMs: 800,
    pollInterval: 750,
    binaryInterval: 1000,
    writeFinishStabilityMs: 350,
    writeFinishPollMs: 300,
    largeFileStabilityMs: 1500,
  },
  network: {
    movePairMs: 2500,
    pollInterval: 1000,
    binaryInterval: 1500,
    writeFinishStabilityMs: 800,
    writeFinishPollMs: 400,
    largeFileStabilityMs: 3000,
  },
  large_files: {
    movePairMs: 5000,
    pollInterval: 1000,
    binaryInterval: 2000,
    writeFinishStabilityMs: 1500,
    writeFinishPollMs: 500,
    largeFileStabilityMs: 6000,
  },
};

function parseIntEnv(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseFloatEnv(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseProfile(value: string | undefined): AgentProfile {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "network" || normalized === "large_files") return normalized;
  return "local";
}

function parseLogLevel(value: string | undefined): LogLevel {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "debug" || normalized === "warn" || normalized === "error") return normalized;
  return "info";
}

function unquoteEnvValue(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function loadDotEnvIfPresent(env: NodeJS.ProcessEnv, filePath = path.resolve(process.cwd(), ".env")) {
  if (!existsSync(filePath)) return;
  const text = readFileSync(filePath, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = line.match(DOTENV_LINE);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (env[key] != null) continue;
    env[key] = unquoteEnvValue(rawValue);
  }
}

/**
 * Resolves a stable agent identity. Uses AGENT_ID when set; otherwise reads or
 * creates a persisted UUID next to the queue database so the identity survives
 * restarts.
 */
export function resolveAgentId(config: AgentConfig): string {
  if (config.agentId) return config.agentId;
  const idFile = path.join(path.dirname(config.queuePath), "agent-id");
  try {
    if (existsSync(idFile)) {
      const existing = readFileSync(idFile, "utf8").trim();
      if (existing) return existing;
    }
    const generated = randomUUID();
    mkdirSync(path.dirname(idFile), { recursive: true });
    writeFileSync(idFile, generated, "utf8");
    return generated;
  } catch {
    return randomUUID();
  }
}

export interface AgentConfig {
  apiUrl: string;
  agentKey: string;
  agentId: string;
  hostname: string;
  version: string;
  profile: AgentProfile;
  isWindows: boolean;
  syncMs: number;
  heartbeatMs: number;
  requestTimeoutMs: number;
  logLevel: LogLevel;
  logPath: string | null;
  logMaxBytes: number;
  logMaxFiles: number;
  queuePath: string;
  queueBatchSize: number;
  queueFlushMs: number;
  queueMaxAttempts: number;
  queueInitialRetryMs: number;
  queueMaxRetryMs: number;
  deadLetterRetentionMs: number;

  // Watch tuning (profile-derived).
  movePairMs: number;
  pollInterval: number;
  binaryInterval: number;
  writeFinishStabilityMs: number;
  writeFinishPollMs: number;
  largeFileStabilityMs: number;

  // Move pairing accuracy.
  sizeToleranceRatio: number;

  // Reconciliation scheduling.
  idleCheckMs: number;
  idleReconcileMs: number;
  safetyReconcileMs: number;
  finalDoneDebounceMs: number;
}

/**
 * Reads and validates agent configuration from the environment.
 * Throws in production if the agent key is missing or a known insecure default.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  if (env === process.env) {
    loadDotEnvIfPresent(env);
  }

  const agentKey = env.AGENT_API_KEY?.trim() ?? "dev-agent-key";

  if (env.NODE_ENV === "production" && (!agentKey || INSECURE_AGENT_KEYS.has(agentKey))) {
    throw new Error("AGENT_API_KEY must be set to a unique production value");
  }

  const profile = parseProfile(env.AGENT_PROFILE);
  const tuning = PROFILE_TUNING[profile];
  const queuePath = env.QUEUE_PATH?.trim() || path.resolve(process.cwd(), "agent-queue.db");

  return {
    apiUrl: env.API_URL ?? "http://localhost:3000",
    agentKey,
    agentId: env.AGENT_ID?.trim() || "",
    hostname: os.hostname(),
    version: env.AGENT_VERSION?.trim() || AGENT_VERSION,
    profile,
    isWindows: process.platform === "win32",
    syncMs: parseIntEnv(env.SYNC_MS, 3_000),
    heartbeatMs: parseIntEnv(env.HEARTBEAT_MS, 15_000),
    requestTimeoutMs: parseIntEnv(env.API_REQUEST_TIMEOUT_MS, 30_000),
    logLevel: parseLogLevel(env.LOG_LEVEL),
    logPath: env.LOG_PATH?.trim() || null,
    logMaxBytes: parseIntEnv(env.LOG_MAX_BYTES, 5 * 1024 * 1024),
    logMaxFiles: parseIntEnv(env.LOG_MAX_FILES, 5),
    queuePath,
    queueBatchSize: parseIntEnv(env.QUEUE_BATCH_SIZE, 25),
    queueFlushMs: parseIntEnv(env.QUEUE_FLUSH_MS, 150),
    queueMaxAttempts: parseIntEnv(env.QUEUE_MAX_ATTEMPTS, 20),
    queueInitialRetryMs: parseIntEnv(env.QUEUE_INITIAL_RETRY_MS, 1_000),
    queueMaxRetryMs: parseIntEnv(env.QUEUE_MAX_RETRY_MS, 300_000),
    deadLetterRetentionMs: parseIntEnv(env.DEAD_LETTER_RETENTION_MS, 7 * 24 * 60 * 60 * 1_000),

    movePairMs: parseIntEnv(env.MOVE_PAIR_MS, tuning.movePairMs),
    pollInterval: parseIntEnv(env.WATCH_POLL_INTERVAL_MS, tuning.pollInterval),
    binaryInterval: parseIntEnv(env.WATCH_BINARY_INTERVAL_MS, tuning.binaryInterval),
    writeFinishStabilityMs: parseIntEnv(env.WRITE_FINISH_STABILITY_MS, tuning.writeFinishStabilityMs),
    writeFinishPollMs: parseIntEnv(env.WRITE_FINISH_POLL_MS, tuning.writeFinishPollMs),
    largeFileStabilityMs: parseIntEnv(env.LARGE_FILE_STABILITY_MS, tuning.largeFileStabilityMs),

    sizeToleranceRatio: parseFloatEnv(env.MOVE_SIZE_TOLERANCE_RATIO, 0.1),

    idleCheckMs: parseIntEnv(env.IDLE_CHECK_MS, 10_000),
    idleReconcileMs: parseIntEnv(env.IDLE_RECONCILE_MS, 30_000),
    safetyReconcileMs: parseIntEnv(env.SAFETY_RECONCILE_MS, 120_000),
    finalDoneDebounceMs: parseIntEnv(env.FINAL_DONE_DEBOUNCE_MS, 1_000),
  };
}
