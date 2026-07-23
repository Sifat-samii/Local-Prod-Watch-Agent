const WINDOW_MS = 15 * 60 * 1000;
const BLOCK_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;

type AttemptState = {
  failedAttempts: number;
  firstFailedAt: number;
  blockedUntil: number | null;
};

const attempts = new Map<string, AttemptState>();

export type LoginRateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

function normalizePart(value: string): string {
  return value.trim().toLowerCase() || "unknown";
}

export function loginRateLimitKey(clientId: string, username: string): string {
  return `${normalizePart(clientId)}:${normalizePart(username)}`;
}

export function checkLoginRateLimit(key: string, now = Date.now()): LoginRateLimitResult {
  const state = attempts.get(key);
  if (!state) return { allowed: true };

  if (state.blockedUntil && state.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((state.blockedUntil - now) / 1000)),
    };
  }

  if (state.blockedUntil && state.blockedUntil <= now) {
    attempts.delete(key);
  }

  return { allowed: true };
}

export function recordFailedLogin(key: string, now = Date.now()): LoginRateLimitResult {
  const existing = attempts.get(key);
  const state =
    existing && now - existing.firstFailedAt <= WINDOW_MS
      ? existing
      : { failedAttempts: 0, firstFailedAt: now, blockedUntil: null };

  state.failedAttempts += 1;
  if (state.failedAttempts >= MAX_FAILED_ATTEMPTS) {
    state.blockedUntil = now + BLOCK_MS;
  }
  attempts.set(key, state);

  return checkLoginRateLimit(key, now);
}

export function recordSuccessfulLogin(key: string): void {
  attempts.delete(key);
}

/** Clears all in-memory login blocks (used after rebuilds / CEP floor recovery). */
export function clearAllLoginRateLimits(): void {
  attempts.clear();
}

export function resetLoginRateLimitsForTests(): void {
  attempts.clear();
}

