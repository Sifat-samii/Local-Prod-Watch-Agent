"use client";

import { useCallback, useEffect, useRef } from "react";
import { AlertCircle, Inbox } from "lucide-react";
import { Spinner } from "./ui-primitives";

export {
  PageHeader,
  Card,
  CardHeader,
  CardTitle,
  Label,
  Input,
  Button,
  SuccessAlert,
  Spinner,
} from "./ui-primitives";

const REALTIME_EVENT_TYPES = new Set([
  "activity_instant",
  "activity_deferred",
  "order_created",
  "order_updated",
  "order_deleted",
]);

const REFRESH_DEBOUNCE_MS = 400;

function useDebouncedRefresh(onRefresh: () => void | Promise<void>, debounceMs = REFRESH_DEBOUNCE_MS) {
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const pendingRef = useRef(false);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);

    const run = async () => {
      if (inFlightRef.current) {
        pendingRef.current = true;
        return;
      }
      inFlightRef.current = true;
      try {
        await onRefreshRef.current();
      } catch {
        /* background refresh failures are non-fatal */
      } finally {
        inFlightRef.current = false;
        if (pendingRef.current) {
          pendingRef.current = false;
          void run();
        }
      }
    };

    if (debounceMs <= 0) {
      void run();
    } else {
      timerRef.current = setTimeout(() => void run(), debounceMs);
    }
  }, [debounceMs]);
}

function useSseRefresh(onRefresh: () => void | Promise<void>, eventTypes: Set<string>) {
  const scheduleRefresh = useDebouncedRefresh(onRefresh);

  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const connect = () => {
      if (closed) return;
      es?.close();
      es = new EventSource("/api/sse");
      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data) as { type?: string };
          if (data.type && eventTypes.has(data.type)) {
            scheduleRefresh();
          }
        } catch {
          /* ignore malformed SSE payloads */
        }
      };
      es.onerror = () => {
        es?.close();
        es = null;
        if (!closed) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [eventTypes, scheduleRefresh]);
}

/** SSE-only refresh for all workflow and order changes (no polling). */
export function useRealtime(onRefresh: () => void | Promise<void>) {
  useSseRefresh(onRefresh, REALTIME_EVENT_TYPES);
}

/** @deprecated Use useRealtime — all stages update instantly via SSE. */
export function useInstantRealtime(onRefresh: () => void | Promise<void>) {
  useRealtime(onRefresh);
}

/** @deprecated Polling removed; use useRealtime for live SSE updates. */
export function usePolling() {
  /* intentionally empty — realtime is SSE-driven */
}

const STATUS_STYLES: Record<string, string> = {
  not_started: "bg-muted/20 text-muted border-muted/30",
  claimed: "bg-primary-muted text-primary border-primary/20",
  in_progress: "bg-primary-muted text-primary border-primary/30",
  need_qc: "bg-warning-muted text-warning border-warning/30",
  in_qc: "bg-purple-500/15 text-purple-300 border-purple-500/25",
  qc_in_progress: "bg-purple-500/15 text-purple-300 border-purple-500/25",
  completed: "bg-success-muted text-success border-success/30",
  error_file_name: "bg-danger-muted text-danger border-danger/30",
  critical_error: "bg-danger-muted text-danger border-danger/30",
  slow: "bg-danger-muted text-danger border-danger/30",
  active: "bg-success-muted text-success border-success/30",
  pro_active: "bg-primary-muted text-primary border-primary/30",
  in_progress_order: "bg-warning-muted text-warning border-warning/30",
  ready_to_deliver: "bg-success-muted text-success border-success/30",
};

export function StatusBadge({ status }: { status: string }) {
  const style = STATUS_STYLES[status] ?? "bg-muted/20 text-muted border-muted/30";
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border capitalize ${style}`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function PerformanceArrow({ arrow, emphasize }: { arrow: string; emphasize?: boolean }) {
  if (!emphasize) return <span className="text-gray-500">—</span>;
  if (arrow === "up") return <span className="text-success font-bold">↑</span>;
  if (arrow === "down") return <span className="text-danger font-bold">↓</span>;
  return <span className="text-gray-400">→</span>;
}

export function ProgressBar({ value }: { value: number }) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div className="w-full bg-border/60 rounded-full h-2 overflow-hidden">
      <div
        className="h-full rounded-full bg-gradient-to-r from-primary to-primary-hover transition-all duration-700 ease-out"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function LoadingState({ message = "Loading…" }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-16 text-muted animate-fade-in">
      <Spinner />
      <span className="text-sm">{message}</span>
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-12 text-muted border border-dashed border-border rounded-xl bg-card/50 animate-fade-in">
      <Inbox className="w-8 h-8 text-muted-foreground/50" />
      <p className="text-sm text-center max-w-xs">{message}</p>
    </div>
  );
}

export function ErrorState({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2.5 p-4 border border-danger/30 bg-danger-muted rounded-lg text-danger text-sm animate-slide-up">
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
      <span>{message}</span>
    </div>
  );
}
