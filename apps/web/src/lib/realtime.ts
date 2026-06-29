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

export function publishEvent(type: string, payload: unknown) {
  try {
    realtimeBus.publish({ type, payload, at: new Date().toISOString() });
  } catch {
    // Realtime is best-effort; never fail API requests
  }
}
