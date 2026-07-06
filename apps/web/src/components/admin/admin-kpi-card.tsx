"use client";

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
  className,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  tone?: AdminKpiTone;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border p-4 shadow-sm transition-colors",
        TONE_STYLES[tone],
        className
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        {Icon ? <Icon className="h-4 w-4 shrink-0 text-muted-foreground" /> : null}
      </div>
      <p className={cn("mt-2 text-2xl font-semibold tabular-nums tracking-tight", TONE_VALUE[tone])}>
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
