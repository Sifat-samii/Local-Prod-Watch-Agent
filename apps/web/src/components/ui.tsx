"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { AlertCircle, Inbox, Lock } from "lucide-react";
import {
  REALTIME_EVENT_TYPES,
  shouldHandleRealtimeEvent,
  type RealtimeEvent,
  type RealtimeEventType,
} from "@/lib/realtime";
import { formatWorkflowStatusLabel } from "@/lib/order-progress";
import { cn } from "@/lib/utils";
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
  PriorityToggle,
} from "./ui-primitives";
export { CopyPathButton, PathWithCopy } from "./copy-path-button";

export { REALTIME_EVENT_TYPES, type RealtimeEvent } from "@/lib/realtime";

const REALTIME_EVENT_SET = new Set<string>(REALTIME_EVENT_TYPES);

const INSTANT_REFRESH_DEBOUNCE_MS = 150;
const DEFERRED_REFRESH_DEBOUNCE_MS = 300;
const SSE_RECONNECT_MS = 1500;
const DEFAULT_REALTIME_POLL_MS = 0;

type AuthSessionResponse = {
  session?: {
    id?: string;
  } | null;
};

async function hasRealtimeSession(): Promise<boolean> {
  try {
    const res = await fetch("/api/auth/session", { cache: "no-store" });
    if (!res.ok) return false;
    const data = (await res.json()) as AuthSessionResponse;
    return Boolean(data.session?.id);
  } catch {
    return false;
  }
}

function useDebouncedRefresh(
  onRefresh: (event?: RealtimeEvent) => void | Promise<void>,
  debounceMs: number
) {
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

  const pendingEventRef = useRef<RealtimeEvent | undefined>(undefined);

  return useCallback((event?: RealtimeEvent) => {
    if (event) pendingEventRef.current = event;
    if (timerRef.current) clearTimeout(timerRef.current);

    const run = async () => {
      if (inFlightRef.current) {
        pendingRef.current = true;
        return;
      }
      inFlightRef.current = true;
      const eventToHandle = pendingEventRef.current;
      pendingEventRef.current = undefined;
      try {
        await onRefreshRef.current(eventToHandle);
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

function useSseRefresh(
  onRefresh: (event?: RealtimeEvent) => void | Promise<void>,
  eventTypes: Set<string>,
  pollMs: number
) {
  const scheduleInstant = useDebouncedRefresh(onRefresh, INSTANT_REFRESH_DEBOUNCE_MS);
  const scheduleDeferred = useDebouncedRefresh(onRefresh, DEFERRED_REFRESH_DEBOUNCE_MS);
  const schedulePoll = useDebouncedRefresh(onRefresh, 0);

  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let closed = false;
    let connectAttempt = 0;

    const connect = () => {
      const attempt = ++connectAttempt;
      void (async () => {
        if (closed) return;
        if (!(await hasRealtimeSession())) return;
        if (closed || attempt !== connectAttempt) return;

        es?.close();
        es = new EventSource("/api/sse");
        es.onmessage = (e) => {
          try {
            const data = JSON.parse(e.data) as RealtimeEvent;
            if (!data.type || !shouldHandleRealtimeEvent(data.type, eventTypes)) return;
            const event: RealtimeEvent = {
              type: data.type,
              payload: data.payload,
              at: data.at,
            };
            if (data.type === "activity_deferred") {
              scheduleDeferred(event);
            } else {
              scheduleInstant(event);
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
      })();
    };

    connect();
    if (pollMs > 0) {
      pollTimer = setInterval(() => {
        if (!document.hidden) schedulePoll();
      }, pollMs);
    }

    const onVisibilityChange = () => {
      if (!document.hidden) schedulePoll();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
      es?.close();
    };
  }, [eventTypes, pollMs, scheduleDeferred, scheduleInstant, schedulePoll]);
}

export type UseRealtimeOptions = {
  /** Safety-net poll interval when tab is visible. SSE still handles instant updates. */
  pollMs?: number;
  /** Extra refresh for clock-driven metrics (OT, roster on-duty, idle grace). Default 0. */
  timeRefreshMs?: number;
  /** Limit this subscription to page domains. Defaults to all compatible events. */
  eventTypes?: readonly RealtimeEventType[];
};

/** SSE + optional polling for live dashboard updates across the app. */
export function useRealtime(
  onRefresh: (event?: RealtimeEvent) => void | Promise<void>,
  options: UseRealtimeOptions = {}
) {
  const { pollMs = DEFAULT_REALTIME_POLL_MS, timeRefreshMs = 0 } = options;
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const eventTypes = useMemo(
    () => (options.eventTypes ? new Set<string>(options.eventTypes) : REALTIME_EVENT_SET),
    [options.eventTypes]
  );

  useSseRefresh(onRefresh, eventTypes, pollMs);

  useEffect(() => {
    if (timeRefreshMs <= 0) return;
    const timer = setInterval(() => {
      if (!document.hidden) void onRefreshRef.current();
    }, timeRefreshMs);
    return () => clearInterval(timer);
  }, [timeRefreshMs]);
}

/** @deprecated Use useRealtime — all stages update instantly via SSE. */
export function useInstantRealtime(onRefresh: (event?: RealtimeEvent) => void | Promise<void>) {
  useRealtime(onRefresh);
}

/** @deprecated Polling removed; use useRealtime for live SSE updates. */
export function usePolling() {
  /* intentionally empty — realtime is SSE-driven */
}

const STATUS_STYLES: Record<string, string> = {
  priority: "bg-amber-50/90 text-amber-700 border-amber-200/70",
  not_started: "bg-gray-50 text-gray-600 border-gray-200/80",
  not_started_reverted: "bg-orange-50/80 text-orange-700 border-orange-200/60",
  in_progress: "bg-sky-50/80 text-sky-700 border-sky-200/60",
  need_qc: "bg-amber-50/80 text-amber-800 border-amber-200/60",
  need_correction: "bg-red-50/80 text-red-700 border-red-200/60",
  qc_in_progress: "bg-violet-50/80 text-violet-700 border-violet-200/60",
  completed: "bg-emerald-50/80 text-emerald-700 border-emerald-200/60",
  final_qc: "bg-indigo-50/80 text-indigo-700 border-indigo-200/60",
  final_qc_completed: "bg-lime-50/80 text-lime-700 border-lime-200/60",
  error_file_name: "bg-rose-50/80 text-rose-700 border-rose-200/60",
  critical_error: "bg-red-50/80 text-red-700 border-red-200/60",
  reverted: "bg-orange-50/80 text-orange-700 border-orange-200/60",
  slow: "bg-rose-50/80 text-rose-700 border-rose-200/60",
  active: "bg-emerald-50/80 text-emerald-700 border-emerald-200/60",
  pro_active: "bg-sky-50/80 text-sky-700 border-sky-200/60",
  ready_to_deliver: "bg-lime-50/80 text-lime-700 border-lime-200/60",
  qc_done: "bg-emerald-50/80 text-emerald-700 border-emerald-200/60",
  qc_completed: "bg-emerald-50/80 text-emerald-700 border-emerald-200/60",
  qc_completed_final_qc: "bg-indigo-50/80 text-indigo-700 border-indigo-200/60",
  qc_completed_final_qc_completed: "bg-lime-50/80 text-lime-700 border-lime-200/60",
  ready_to_upload: "bg-lime-50/80 text-lime-700 border-lime-200/60",
  order_closed: "bg-slate-100/90 text-slate-600 border-slate-200/70",
  unknown_folder: "bg-yellow-50/80 text-yellow-800 border-yellow-200/60",
  unassigned_worker: "bg-purple-50/80 text-purple-700 border-purple-200/60",
  invalid_assignment_format: "bg-pink-50/80 text-pink-700 border-pink-200/60",
  count_mismatch: "bg-orange-50/80 text-orange-700 border-orange-200/60",
  folder_created: "bg-teal-50/80 text-teal-700 border-teal-200/60",
  folder_deleted: "bg-red-50/80 text-red-700 border-red-200/60",
  file_created: "bg-emerald-50/80 text-emerald-700 border-emerald-200/60",
  file_deleted: "bg-red-50/80 text-red-700 border-red-200/60",
  file_moved: "bg-sky-50/80 text-sky-700 border-sky-200/60",
  file_removed_from_designer: "bg-yellow-50/80 text-yellow-800 border-yellow-200/60",
  reconciliation: "bg-gray-50 text-gray-600 border-gray-200/80",
  returned_to_root: "bg-orange-50/80 text-orange-700 border-orange-200/60",
  file_added_to_root: "bg-teal-50/80 text-teal-700 border-teal-200/60",
  duplicate_file_name: "bg-orange-50/80 text-orange-800 border-orange-200/60",
  correction: "bg-red-50/80 text-red-700 border-red-200/60",
  qc_revert: "bg-amber-50/80 text-amber-800 border-amber-200/60",
  reference: "bg-slate-50/90 text-slate-600 border-slate-200/70",
  paused: "bg-amber-50/80 text-amber-800 border-amber-200/60",
  reverted_from_need_qc: "bg-amber-50/80 text-amber-800 border-amber-200/60",
  reverted_from_qc: "bg-violet-50/80 text-violet-700 border-violet-200/60",
  reverted_from_need_correction: "bg-red-50/80 text-red-700 border-red-200/60",
  reverted_from_rtd: "bg-lime-50/80 text-lime-700 border-lime-200/60",
  reverted_from_qc_done: "bg-lime-50/80 text-lime-700 border-lime-200/60",
  file_reverted: "bg-orange-50/80 text-orange-700 border-orange-200/60",
};

function statusBadgeLabel(status: string): string {
  if (status === "completed") return "QC Completed";
  if (status === "priority") return "Priority";
  if (status === "qc_completed_final_qc" || status === "QC Completed + Final QC") {
    return "QC Completed + Final QC";
  }
  if (
    status === "final_qc_completed" ||
    status === "qc_completed_final_qc_completed" ||
    status === "QC Completed + Final QC Completed"
  ) {
    return "QC Completed + Final QC Completed";
  }
  if (status === "order_closed") return "Closed";
  if (status === "ready_to_upload") return "Ready to Upload";
  if (status === "duplicate_file_name") return "Identical file name";
  if (status === "reference") return "Reference";
  if (status === "paused") return "Paused";
  return status.replace(/_/g, " ");
}

export function StatusBadge({
  status,
  size = "sm",
}: {
  status: string;
  size?: "sm" | "md";
}) {
  const normalized = status.toLowerCase();
  const style =
    STATUS_STYLES[status] ??
    STATUS_STYLES[normalized] ??
    (normalized.startsWith("correction x ")
      ? STATUS_STYLES.correction
      : "bg-muted/20 text-muted border-muted/30");
  const sizeClass =
    size === "md"
      ? "px-2.5 py-1 text-xs font-semibold leading-tight"
      : "px-2 py-0.5 text-[11px] font-medium leading-none";
  return (
    <span
      className={cn(
        "pt-status-badge inline-flex items-center rounded-full border transition-colors duration-150",
        sizeClass,
        style
      )}
    >
      {statusBadgeLabel(status)}
    </span>
  );
}

/** Prominent closed indicator for finished main orders. */
export function ClosedOrderBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-slate-300/80 bg-gradient-to-r from-slate-100 to-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/60",
        className
      )}
    >
      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-300/50">
        <Lock className="h-2.5 w-2.5 text-slate-600" aria-hidden />
      </span>
      Closed
    </span>
  );
}

export function MainOrderClosedBadges({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2", className)}>
      <ClosedOrderBadge />
      <StatusBadge status="ready_to_upload" size="md" />
    </span>
  );
}

export function WorkflowStatusBadge({
  status,
  hasFinalQc,
}: {
  status: string;
  hasFinalQc?: boolean;
}) {
  const label = formatWorkflowStatusLabel(status, hasFinalQc);
  const styleKey =
    status === "final_qc_completed"
      ? "qc_completed_final_qc_completed"
      : (status === "completed" || status === "final_qc") && hasFinalQc
        ? "qc_completed_final_qc"
        : status === "completed"
          ? "qc_completed"
          : status === "final_qc"
            ? "qc_completed_final_qc"
            : status;
  const style =
    STATUS_STYLES[styleKey] ??
    STATUS_STYLES[status] ??
    "bg-muted/20 text-muted border-muted/30";
  return (
    <span className={`pt-status-badge inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none transition-colors duration-150 ${style}`}>
      {label}
    </span>
  );
}

export function PerformanceArrow({ arrow, emphasize }: { arrow: string; emphasize?: boolean }) {
  if (!emphasize) return <span className="text-gray-500">—</span>;
  if (arrow === "up") return <span className="text-success font-bold">↑</span>;
  if (arrow === "down") return <span className="text-danger font-bold">↓</span>;
  return <span className="text-gray-400">→</span>;
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-gray-100", className)}>
      <div
        className="h-full rounded-full transition-all duration-500 ease-out"
        style={{ width: `${clamped}%`, backgroundColor: "var(--primary)" }}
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
