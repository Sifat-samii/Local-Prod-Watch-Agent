"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowUp,
  Loader2,
  MessageSquare,
  WifiOff,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AssistantAnswer, AssistantResult } from "@/lib/assistant/schema";
import { AnswerBlocks } from "./answer-blocks";

type HealthState = {
  ollama: "up" | "down";
  circuit: "closed" | "open" | "half_open";
  chatModelReady: boolean;
};

type Turn =
  | { id: string; role: "user"; text: string }
  | { id: string; role: "assistant"; state: "loading" }
  | { id: string; role: "assistant"; state: "answer"; answer: AssistantAnswer }
  | { id: string; role: "assistant"; state: "refusal"; kind: AssistantResult["status"]; message: string }
  | { id: string; role: "assistant"; state: "error"; message: string };

const SUGGESTIONS = [
  { label: "Analyze shift", text: "Analyze this shift — what needs attention?" },
  { label: "Need correction", text: "How many files need correction this shift?" },
  { label: "Agent health", text: "How many agents are healthy right now?" },
  { label: "_QC_Done", text: "What does the _QC_Done folder mean?" },
];

let turnCounter = 0;
function nextId(): string {
  turnCounter += 1;
  return `turn-${turnCounter}`;
}

export function AssistantDrawer({ onClose }: { onClose: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [health, setHealth] = useState<HealthState | null>(null);
  const [healthChecked, setHealthChecked] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const workDate = searchParams.get("workDate") ?? undefined;
  const shiftId = searchParams.get("shiftId") ?? undefined;
  const fromDate = searchParams.get("fromDate") ?? undefined;
  const toDate = searchParams.get("toDate") ?? undefined;
  const filterLabel = [workDate, shiftId].filter(Boolean).join(" · ") || "current window";

  useEffect(() => {
    let active = true;
    fetch("/api/admin/assistant/health")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: HealthState | null) => {
        if (active) setHealth(data);
      })
      .catch(() => {
        if (active) setHealth(null);
      })
      .finally(() => {
        if (active) setHealthChecked(true);
      });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [input]);

  const send = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sending) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const loadingId = nextId();
      setTurns((prev) => [
        ...prev,
        { id: nextId(), role: "user", text },
        { id: loadingId, role: "assistant", state: "loading" },
      ]);
      setInput("");
      setSending(true);

      try {
        const res = await fetch("/api/admin/assistant/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            mode: "ask",
            message: text,
            context: {
              pathname,
              filters: { workDate, shiftId, fromDate, toDate },
            },
          }),
        });

        if (!res.ok) {
          const message =
            res.status === 401 || res.status === 403
              ? "You don't have access to the assistant."
              : "Something went wrong reaching the assistant.";
          setTurns((prev) =>
            prev.map((turn) =>
              turn.id === loadingId ? { id: loadingId, role: "assistant", state: "error", message } : turn
            )
          );
          return;
        }

        const data = (await res.json()) as AssistantResult;
        setTurns((prev) =>
          prev.map((turn) => {
            if (turn.id !== loadingId) return turn;
            if (data.status === "ok") {
              return { id: loadingId, role: "assistant", state: "answer", answer: data };
            }
            return { id: loadingId, role: "assistant", state: "refusal", kind: data.status, message: data.message };
          })
        );
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setTurns((prev) =>
          prev.map((turn) =>
            turn.id === loadingId
              ? { id: loadingId, role: "assistant", state: "error", message: "Network error. Please try again." }
              : turn
          )
        );
      } finally {
        setSending(false);
      }
    },
    [sending, pathname, workDate, shiftId, fromDate, toDate]
  );

  const offline = healthChecked && (health == null || health.ollama === "down" || health.circuit === "open");
  const canSend = !sending && input.trim().length > 0;

  return (
    <div className="fixed inset-0 z-[60]">
      <button
        type="button"
        aria-label="Close assistant"
        className="absolute inset-0 bg-slate-950/50 backdrop-blur-[3px] transition-opacity"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Admin Assistant"
        className="absolute inset-y-0 right-0 flex w-full max-w-[26rem] flex-col overflow-hidden border-l border-slate-200/80 bg-[#f7f8fa] shadow-[-24px_0_60px_-28px_rgba(15,23,42,0.45)] sm:max-w-md"
      >
        <header className="relative shrink-0 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm">
              <MessageSquare className="h-4 w-4" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-[15px] font-semibold tracking-tight text-slate-900">
                  Admin Assistant
                </p>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 ring-1 ring-inset ring-emerald-200/80">
                  Fast
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                Filters · {filterLabel}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close assistant"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </header>

        {offline ? (
          <div className="flex items-center gap-2 border-b border-amber-200/70 bg-amber-50 px-4 py-2 text-[11px] text-amber-800">
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Model offline — live &amp; analyze answers still return exact figures.
          </div>
        ) : null}

        <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4 sm:px-4">
          {turns.length === 0 ? (
            <div className="space-y-5 px-1 pt-2">
              <div>
                <p className="text-[22px] font-semibold tracking-tight text-slate-900">
                  Ask anything about the floor
                </p>
                <p className="mt-1.5 max-w-[20rem] text-sm leading-relaxed text-slate-500">
                  Quick KPI answers from the same admin analytics. Docs answers use the model when available.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion.label}
                    type="button"
                    disabled={sending}
                    onClick={() => void send(suggestion.text)}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition-all hover:border-slate-300 hover:bg-slate-50 hover:shadow disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {suggestion.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {turns.map((turn) => (
            <TurnBubble key={turn.id} turn={turn} />
          ))}
        </div>

        <form
          className="shrink-0 border-t border-slate-200/80 bg-white/95 p-3 backdrop-blur-md"
          onSubmit={(event) => {
            event.preventDefault();
            void send(input);
          }}
        >
          <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] focus-within:border-slate-300 focus-within:bg-white focus-within:ring-2 focus-within:ring-slate-900/5">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(input);
                }
              }}
              rows={1}
              maxLength={2000}
              placeholder="Ask a question…"
              className="max-h-[7.5rem] min-h-[2.5rem] flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none"
            />
            <button
              type="submit"
              disabled={!canSend}
              aria-label="Send message"
              className={cn(
                "mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                canSend
                  ? "bg-slate-900 text-white hover:bg-slate-800"
                  : "cursor-not-allowed bg-slate-200 text-slate-400"
              )}
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <ArrowUp className="h-4 w-4" strokeWidth={2.5} aria-hidden />
              )}
            </button>
          </div>
          <p className="mt-2 px-1 text-center text-[10px] text-slate-400">
            Trust the exact figures · Enter to send
          </p>
        </form>
      </div>
    </div>
  );
}

function TurnBubble({ turn }: { turn: Turn }) {
  if (turn.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[88%] rounded-2xl rounded-br-md bg-slate-900 px-3.5 py-2.5 text-[13px] leading-relaxed text-white shadow-sm">
          {turn.text}
        </div>
      </div>
    );
  }

  if (turn.state === "loading") {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-sm">
        <span className="flex gap-1">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-slate-400 [animation-delay:0ms]" />
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-slate-400 [animation-delay:150ms]" />
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-slate-400 [animation-delay:300ms]" />
        </span>
        <span className="text-xs font-medium text-slate-500">Working…</span>
      </div>
    );
  }

  if (turn.state === "error") {
    return (
      <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{turn.message}</span>
      </div>
    );
  }

  if (turn.state === "refusal") {
    const isOffline = turn.kind === "assistant_offline";
    return (
      <div
        className={cn(
          "flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-sm",
          isOffline
            ? "border-amber-200 bg-amber-50 text-amber-800"
            : "border-slate-200 bg-white text-slate-600"
        )}
      >
        {isOffline ? <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : null}
        <span>{turn.message}</span>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <AnswerBlocks answer={turn.answer} />
    </div>
  );
}
