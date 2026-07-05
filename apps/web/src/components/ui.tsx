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

const INSTANT_REFRESH_DEBOUNCE_MS = 150;
const DEFERRED_REFRESH_DEBOUNCE_MS = 450;
const SSE_RECONNECT_MS = 1500;
const REALTIME_POLL_MS = 3000;

function useDebouncedRefresh(onRefresh: () => void | Promise<void>, debounceMs: number) {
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
  const scheduleInstant = useDebouncedRefresh(onRefresh, INSTANT_REFRESH_DEBOUNCE_MS);
  const scheduleDeferred = useDebouncedRefresh(onRefresh, DEFERRED_REFRESH_DEBOUNCE_MS);
  const schedulePoll = useDebouncedRefresh(onRefresh, 0);

  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let closed = false;

    const connect = () => {
      if (closed) return;
      es?.close();
      es = new EventSource("/api/sse");
      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data) as { type?: string };
          if (!data.type || !eventTypes.has(data.type)) return;
          if (data.type === "activity_deferred") {
            scheduleDeferred();
          } else {
            scheduleInstant();
          }
        } catch {
          /* ignore malformed SSE payloads */
        }
      };
      es.onerror = () => {
        es?.close();
        es = null;
        if (!closed) {
          reconnectTimer = setTimeout(connect, SSE_RECONNECT_MS);
        }
      };
    };

    connect();
    pollTimer = setInterval(() => {
      if (!document.hidden) schedulePoll();
    }, REALTIME_POLL_MS);

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
      es?.close();
    };
  }, [eventTypes, scheduleDeferred, scheduleInstant, schedulePoll]);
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
  not_started: "bg-slate-100 text-slate-700 border-slate-200",
  not_started_reverted: "bg-orange-50 text-orange-700 border-orange-200",
  in_progress: "bg-cyan-50 text-cyan-700 border-cyan-200",
  need_qc: "bg-amber-50 text-amber-700 border-amber-200",
  need_qc_reverted: "bg-amber-50 text-amber-800 border-amber-300",
  need_correction: "bg-red-50 text-red-700 border-red-200",
  qc_in_progress: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  final_qc: "bg-indigo-50 text-indigo-700 border-indigo-200",
  error_file_name: "bg-rose-50 text-rose-700 border-rose-200",
  critical_error: "bg-red-50 text-red-700 border-red-200",
  reverted: "bg-orange-50 text-orange-700 border-orange-200",
  slow: "bg-rose-50 text-rose-700 border-rose-200",
  active: "bg-green-50 text-green-700 border-green-200",
  pro_active: "bg-sky-50 text-sky-700 border-sky-200",
  ready_to_deliver: "bg-lime-50 text-lime-700 border-lime-200",
  qc_done: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ready_to_upload: "bg-lime-50 text-lime-700 border-lime-200",
  unknown_folder: "bg-yellow-50 text-yellow-700 border-yellow-200",
  unassigned_worker: "bg-purple-50 text-purple-700 border-purple-200",
  invalid_assignment_format: "bg-pink-50 text-pink-700 border-pink-200",
  missing_target_time: "bg-yellow-50 text-yellow-800 border-yellow-300",
  count_mismatch: "bg-orange-50 text-orange-700 border-orange-200",
  folder_created: "bg-teal-50 text-teal-700 border-teal-200",
  folder_deleted: "bg-red-50 text-red-700 border-red-200",
  file_created: "bg-green-50 text-green-700 border-green-200",
  file_deleted: "bg-red-50 text-red-700 border-red-200",
  file_moved: "bg-sky-50 text-sky-700 border-sky-200",
  file_removed_from_designer: "bg-yellow-50 text-yellow-700 border-yellow-200",
  reconciliation: "bg-slate-100 text-slate-700 border-slate-200",
  returned_to_root: "bg-orange-50 text-orange-700 border-orange-200",
  file_added_to_root: "bg-teal-50 text-teal-700 border-teal-200",
  newly_added: "bg-blue-50 text-blue-700 border-blue-200",
  wrong_folder: "bg-red-50 text-red-700 border-red-200",
  correction: "bg-red-50 text-red-700 border-red-200",
  qc_revert: "bg-amber-50 text-amber-700 border-amber-200",
  reverted_from_need_qc: "bg-amber-50 text-amber-700 border-amber-200",
  reverted_from_qc: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200",
  reverted_from_need_correction: "bg-red-50 text-red-700 border-red-200",
  reverted_from_rtd: "bg-lime-50 text-lime-700 border-lime-200",
  reverted_from_qc_done: "bg-lime-50 text-lime-700 border-lime-200",
  file_reverted: "bg-orange-50 text-orange-700 border-orange-200",
};

export function StatusBadge({ status }: { status: string }) {
  const style =
    STATUS_STYLES[status] ??
    (status.toLowerCase().startsWith("correction x ")
      ? STATUS_STYLES.correction
      : "bg-muted/20 text-muted border-muted/30");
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
