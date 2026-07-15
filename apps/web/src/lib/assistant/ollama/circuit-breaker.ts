/**
 * Minimal in-memory circuit breaker so a flaky/absent Ollama never degrades the
 * rest of the admin app. State is process-local and best-effort (fine for an
 * on-prem single-node deployment).
 */

export type CircuitState = "closed" | "open" | "half_open";

type BreakerConfig = {
  failureThreshold: number;
  cooldownMs: number;
};

const DEFAULTS: BreakerConfig = {
  failureThreshold: 3,
  cooldownMs: 30_000,
};

export class CircuitBreaker {
  private consecutiveFailures = 0;
  private openedAt: number | null = null;
  private readonly config: BreakerConfig;

  constructor(config: Partial<BreakerConfig> = {}) {
    this.config = { ...DEFAULTS, ...config };
  }

  state(now: number = Date.now()): CircuitState {
    if (this.openedAt == null) return "closed";
    if (now - this.openedAt >= this.config.cooldownMs) return "half_open";
    return "open";
  }

  /** True when a call should be short-circuited (breaker fully open). */
  shouldBlock(now: number = Date.now()): boolean {
    return this.state(now) === "open";
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.openedAt = null;
  }

  recordFailure(now: number = Date.now()): void {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.config.failureThreshold) {
      this.openedAt = now;
    }
  }
}

/** Shared breaker for the single Ollama backend. */
export const ollamaBreaker = new CircuitBreaker();
