"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

type AdminKpiTone = "default" | "success" | "warning" | "danger" | "info";

const TONE_STYLES: Record<AdminKpiTone, string> = {
  default: "border-border/70 bg-card/80",
  success: "border-emerald-500/30 bg-emerald-500/5",
  warning: "border-amber-500/30 bg-amber-500/5",
  danger: "border-red-500/30 bg-red-500/5",
  info: "border-primary/25 bg-primary/5",
};

const TONE_VALUE: Record<AdminKpiTone, string> = {
  default: "text-foreground",
  success: "text-emerald-600 dark:text-emerald-400",
  warning: "text-amber-600 dark:text-amber-400",
  danger: "text-red-600 dark:text-red-400",
  info: "text-primary",
};

export function AdminKpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  definition,
  freshness,
  href,
  actionLabel = "View details",
  loading = false,
  emptyLabel,
  className,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  tone?: AdminKpiTone;
  definition?: React.ReactNode;
  freshness?: "live" | "window" | "snapshot";
  href?: string;
  actionLabel?: string;
  loading?: boolean;
  emptyLabel?: string;
  className?: string;
}) {
  const isEmpty = !loading && (value === "" || value == null);

  return (
    <div
      className={cn(
        "flex min-h-[132px] flex-col rounded-xl border p-4 shadow-sm transition-colors",
        TONE_STYLES[tone],
        className
      )}
      aria-busy={loading || undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          {freshness ? (
            <span className="mt-1 inline-flex items-center gap-1 text-[10px] capitalize text-muted-foreground">
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  freshness === "live" ? "bg-emerald-500" : "bg-slate-400"
                )}
                aria-hidden
              />
              {freshness}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {definition}
          {Icon ? <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
        </div>
      </div>
      {loading ? (
        <div className="mt-3 space-y-2" aria-label={`Loading ${label}`}>
          <div className="h-7 w-20 animate-pulse rounded bg-muted/40" />
          <div className="h-3 w-28 animate-pulse rounded bg-muted/25" />
        </div>
      ) : isEmpty ? (
        <p className="mt-3 text-sm font-medium text-muted-foreground">
          {emptyLabel ?? "No data"}
        </p>
      ) : (
        <>
          <p className={cn("mt-2 text-2xl font-semibold tabular-nums tracking-tight", TONE_VALUE[tone])}>
            {value}
          </p>
          {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
        </>
      )}
      {href ? (
        <Link
          href={href}
          className="mt-auto pt-2 text-[11px] font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {actionLabel} →
        </Link>
      ) : null}
    </div>
  );
}
