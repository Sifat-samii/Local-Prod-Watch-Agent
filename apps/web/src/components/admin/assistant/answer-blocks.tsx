"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ExternalLink, Info } from "lucide-react";
import type { AssistantAnswer } from "@/lib/assistant/schema";
import { cn } from "@/lib/utils";

const SEVERITY_DOT = {
  critical: "bg-red-500",
  warning: "bg-amber-500",
  info: "bg-slate-400",
} as const;

const SEVERITY_ROW = {
  critical: "bg-red-50/80",
  warning: "bg-amber-50/70",
  info: "bg-slate-50",
} as const;

export function AnswerBlocks({ answer }: { answer: AssistantAnswer }) {
  const facts = answer.facts ?? [];
  const anomalies = answer.anomalies ?? [];
  const actions = answer.actions ?? [];
  const [showAllFacts, setShowAllFacts] = useState(false);
  const [showCaveats, setShowCaveats] = useState(false);

  const visibleFacts = showAllFacts ? facts : facts.slice(0, 8);
  const modeLabel =
    answer.mode === "analyze" ? "Analyze" : answer.mode === "metrics" ? "Live" : "Docs";

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium leading-relaxed text-slate-900">{answer.summary}</p>
        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
          {modeLabel}
        </span>
      </div>

      {anomalies.length > 0 ? (
        <div className="overflow-hidden rounded-xl border border-slate-200/90">
          <div className="border-b border-slate-200/80 bg-slate-50/80 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
            Attention
          </div>
          <ul className="divide-y divide-slate-100">
            {anomalies.map((anomaly) => (
              <li
                key={anomaly.id}
                className={cn("flex items-start gap-2.5 px-2.5 py-2", SEVERITY_ROW[anomaly.severity])}
              >
                <span
                  className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", SEVERITY_DOT[anomaly.severity])}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900">{anomaly.title}</p>
                    {anomaly.href ? (
                      <Link
                        href={anomaly.href}
                        className="shrink-0 text-[10px] font-semibold text-slate-500 hover:text-slate-800"
                      >
                        Open
                      </Link>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">{anomaly.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {facts.length > 0 ? (
        <div className="overflow-hidden rounded-xl border border-slate-200/90">
          <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/80 px-2.5 py-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
              Exact figures
            </span>
            <span className="text-[10px] text-slate-400">{facts.length}</span>
          </div>
          <ul className="divide-y divide-slate-100">
            {visibleFacts.map((fact) => (
              <li
                key={`${fact.key}-${fact.source}`}
                className="flex items-baseline justify-between gap-3 px-2.5 py-1.5"
              >
                <span className="min-w-0 truncate text-[12px] text-slate-600">{fact.label}</span>
                <span className="shrink-0 text-[12px] font-semibold tabular-nums text-slate-900">
                  {fact.value === null ? "—" : String(fact.value)}
                  {fact.unit ? (
                    <span className="ml-1 font-normal text-slate-400">{fact.unit}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          {facts.length > 8 ? (
            <button
              type="button"
              onClick={() => setShowAllFacts((v) => !v)}
              className="flex w-full items-center justify-center gap-1 border-t border-slate-100 py-1.5 text-[10px] font-semibold text-slate-500 hover:bg-slate-50 hover:text-slate-700"
            >
              {showAllFacts ? "Show less" : `+${facts.length - 8} more`}
              <ChevronDown
                className={cn("h-3 w-3 transition-transform", showAllFacts && "rotate-180")}
                aria-hidden
              />
            </button>
          ) : null}
        </div>
      ) : null}

      {answer.sections.length > 0 ? (
        <div className="space-y-2.5">
          {answer.sections.map((section, index) => (
            <div key={`${section.heading}-${index}`}>
              <h4 className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                {section.heading}
              </h4>
              <p className="mt-1 whitespace-pre-line text-[12px] leading-relaxed text-slate-700">
                {section.body}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      {actions.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {actions.map((action) => (
            <Link
              key={action.href}
              href={action.href}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              <ExternalLink className="h-3 w-3 text-slate-400" aria-hidden />
              {action.label}
            </Link>
          ))}
        </div>
      ) : null}

      {answer.caveats.length > 0 ? (
        <div className="rounded-xl border border-amber-200/70 bg-amber-50/50">
          <button
            type="button"
            onClick={() => setShowCaveats((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left"
          >
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-amber-700">
              <Info className="h-3 w-3" aria-hidden />
              Caveats ({answer.caveats.length})
            </span>
            <ChevronDown
              className={cn("h-3 w-3 text-amber-700 transition-transform", showCaveats && "rotate-180")}
              aria-hidden
            />
          </button>
          {showCaveats ? (
            <ul className="space-y-1 border-t border-amber-200/60 px-2.5 py-2 text-[11px] text-amber-900">
              {answer.caveats.map((caveat, index) => (
                <li key={index} className="leading-relaxed">
                  {caveat}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {answer.citations.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {answer.citations.map((citation, index) => (
            <span
              key={index}
              className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600"
              title={citation.section}
            >
              {citation.docPath}
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex items-center justify-between pt-0.5 text-[10px] text-slate-400">
        <span className="capitalize">{answer.confidence}</span>
        <span>{new Date(answer.generatedAt).toLocaleTimeString()}</span>
      </div>
    </div>
  );
}
