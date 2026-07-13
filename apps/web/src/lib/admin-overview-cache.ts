import type { AnalyticsRequestContext } from "./analytics/request-context";
import { isRealtimeEventType, realtimeBus } from "./realtime";

export const ADMIN_OVERVIEW_CACHE_TTL_MS = 1_500;

type CacheEntry<T> = {
  expiresAt: number;
  promise: Promise<T>;
};

const entries = new Map<string, CacheEntry<unknown>>();

export function adminOverviewCacheKey(context: AnalyticsRequestContext): string {
  return [
    context.user.id,
    context.user.role,
    context.filters.workDate,
    context.filters.shiftId,
    context.window.windowStart.toISOString(),
    context.window.windowEnd.toISOString(),
  ].join("::");
}

export function invalidateAdminOverviewCache(): void {
  entries.clear();
}

export async function readAdminOverviewCache<T>(
  key: string,
  loader: () => Promise<T>,
  now = Date.now()
): Promise<{ value: T; cacheStatus: "hit" | "miss" }> {
  const existing = entries.get(key) as CacheEntry<T> | undefined;
  if (existing && existing.expiresAt > now) {
    return { value: await existing.promise, cacheStatus: "hit" };
  }

  const promise = loader().catch((error) => {
    if (entries.get(key)?.promise === promise) entries.delete(key);
    throw error;
  });
  entries.set(key, { expiresAt: now + ADMIN_OVERVIEW_CACHE_TTL_MS, promise });
  return { value: await promise, cacheStatus: "miss" };
}

realtimeBus.subscribe((event) => {
  if (
    typeof event === "object" &&
    event !== null &&
    "type" in event &&
    typeof event.type === "string" &&
    isRealtimeEventType(event.type)
  ) {
    invalidateAdminOverviewCache();
  }
});
