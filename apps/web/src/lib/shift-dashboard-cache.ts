import { isRealtimeEventType, realtimeBus } from "./realtime";
import type { ShiftDashboardFilter } from "./shift-dashboard";

/** Hold coalesced builds briefly after settle; invalidate immediately on live events. */
export const SHIFT_DASHBOARD_CACHE_TTL_MS = 750;

type CacheEntry<T> = {
  expiresAt: number;
  settled: boolean;
  promise: Promise<T>;
};

const entries = new Map<ShiftDashboardFilter, CacheEntry<unknown>>();

export function invalidateShiftDashboardCache(): void {
  entries.clear();
}

/**
 * Singleflight per filter while a build is in flight, then a short TTL so
 * bursty SSE/poll refreshes reuse one payload. Realtime events clear the map.
 */
export async function readShiftDashboardCache<T>(
  filter: ShiftDashboardFilter,
  loader: () => Promise<T>,
  now = Date.now()
): Promise<T> {
  const existing = entries.get(filter) as CacheEntry<T> | undefined;
  if (existing && (!existing.settled || existing.expiresAt > now)) {
    return existing.promise;
  }

  const promise = loader();
  const entry: CacheEntry<T> = {
    expiresAt: now + SHIFT_DASHBOARD_CACHE_TTL_MS,
    settled: false,
    promise,
  };
  entries.set(filter, entry as CacheEntry<unknown>);

  promise
    .then(() => {
      if (entries.get(filter) === (entry as CacheEntry<unknown>)) {
        entry.settled = true;
        entry.expiresAt = Date.now() + SHIFT_DASHBOARD_CACHE_TTL_MS;
      }
    })
    .catch(() => {
      if (entries.get(filter) === (entry as CacheEntry<unknown>)) {
        entries.delete(filter);
      }
    });

  return promise;
}

realtimeBus.subscribe((event) => {
  if (
    typeof event === "object" &&
    event !== null &&
    "type" in event &&
    typeof event.type === "string" &&
    isRealtimeEventType(event.type)
  ) {
    invalidateShiftDashboardCache();
  }
});
