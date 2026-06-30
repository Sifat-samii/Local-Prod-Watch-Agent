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
  not_started: "bg-[#64748b]/15 text-[#94a3b8] border-[#64748b]/30",
  claimed: "bg-[#2563eb]/15 text-[#60a5fa] border-[#2563eb]/35",
  in_progress: "bg-[#0891b2]/15 text-[#22d3ee] border-[#0891b2]/35",
  need_qc: "bg-[#d97706]/15 text-[#fbbf24] border-[#d97706]/35",
  in_qc: "bg-[#7c3aed]/15 text-[#a78bfa] border-[#7c3aed]/35",
  qc_in_progress: "bg-[#c026d3]/15 text-[#f0abfc] border-[#c026d3]/35",
  completed: "bg-[#059669]/15 text-[#34d399] border-[#059669]/35",
  error_file_name: "bg-[#e11d48]/15 text-[#fb7185] border-[#e11d48]/35",
  critical_error: "bg-[#dc2626]/15 text-[#fca5a5] border-[#dc2626]/35",
  reverted: "bg-[#ea580c]/15 text-[#fdba74] border-[#ea580c]/35",
  slow: "bg-[#be123c]/15 text-[#f43f5e] border-[#be123c]/35",
  active: "bg-[#16a34a]/15 text-[#4ade80] border-[#16a34a]/35",
  pro_active: "bg-[#0284c7]/15 text-[#38bdf8] border-[#0284c7]/35",
  ready_to_deliver: "bg-[#65a30d]/15 text-[#bef264] border-[#65a30d]/35",
  unknown_folder: "bg-[#ca8a04]/15 text-[#fde047] border-[#ca8a04]/35",
  unassigned_worker: "bg-[#9333ea]/15 text-[#c084fc] border-[#9333ea]/35",
  invalid_assignment_format: "bg-[#db2777]/15 text-[#f9a8d4] border-[#db2777]/35",
  count_mismatch: "bg-[#f97316]/15 text-[#fed7aa] border-[#f97316]/35",
  folder_created: "bg-[#0d9488]/15 text-[#5eead4] border-[#0d9488]/35",
  folder_deleted: "bg-[#b91c1c]/15 text-[#f87171] border-[#b91c1c]/35",
  file_created: "bg-[#15803d]/15 text-[#86efac] border-[#15803d]/35",
  file_deleted: "bg-[#991b1b]/15 text-[#fecaca] border-[#991b1b]/35",
  file_moved: "bg-[#0369a1]/15 text-[#7dd3fc] border-[#0369a1]/35",
  file_access_changed: "bg-[#4338ca]/15 text-[#818cf8] border-[#4338ca]/35",
  file_removed_from_designer: "bg-[#a16207]/15 text-[#facc15] border-[#a16207]/35",
  reconciliation: "bg-[#475569]/15 text-[#cbd5e1] border-[#475569]/35",
  returned_to_root: "bg-[#c2410c]/15 text-[#fb923c] border-[#c2410c]/35",
  file_added_to_root: "bg-[#0f766e]/15 text-[#99f6e4] border-[#0f766e]/35",
  reverted_from_need_qc: "bg-[#b45309]/15 text-[#fcd34d] border-[#b45309]/35",
  reverted_from_qc: "bg-[#a21caf]/15 text-[#e879f9] border-[#a21caf]/35",
  reverted_from_rtd: "bg-[#4d7c0f]/15 text-[#d9f99d] border-[#4d7c0f]/35",
  file_claimed: "bg-[#1d4ed8]/15 text-[#93c5fd] border-[#1d4ed8]/35",
  file_reverted: "bg-[#9a3412]/15 text-[#ffedd5] border-[#9a3412]/35",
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
