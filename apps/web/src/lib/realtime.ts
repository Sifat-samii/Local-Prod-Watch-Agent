/** SSE event types that should trigger dashboard refetches. */
export const REALTIME_EVENT_TYPES = [
  "activity_instant",
  "activity_deferred",
  "order_created",
  "order_updated",
  "order_deleted",
  "qc2_arranged",
  "qc2_renamed",
  "qc2_completed",
  "issues_updated",
  "overtime_updated",
  "shift_roster_updated",
  "clients_updated",
  "target_times_updated",
] as const;

export type RealtimeEventType = (typeof REALTIME_EVENT_TYPES)[number];

export function isRealtimeEventType(type: string): type is RealtimeEventType {
  return (REALTIME_EVENT_TYPES as readonly string[]).includes(type);
}

export function shouldHandleRealtimeEvent(
  type: string,
  allowedTypes: ReadonlySet<string>
): boolean {
  return allowedTypes.has(type);
}

type Listener = (data: unknown) => void;

class EventBus {
  private listeners = new Set<Listener>();

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  publish(data: unknown) {
    for (const fn of [...this.listeners]) {
      try {
        fn(data);
      } catch {
        this.listeners.delete(fn);
      }
    }
  }
}

export const realtimeBus = new EventBus();

export type RealtimeEvent = {
  type: string;
  payload?: unknown;
  at?: string;
};

export function publishEvent(type: string, payload: unknown) {
  try {
    realtimeBus.publish({ type, payload, at: new Date().toISOString() } satisfies RealtimeEvent);
  } catch {
    // Realtime is best-effort; never fail API requests
  }
}
