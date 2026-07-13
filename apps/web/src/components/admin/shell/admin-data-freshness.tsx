import { Radio, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export function AdminDataFreshness({
  generatedAt,
  isLive = false,
  warning,
  className,
}: {
  generatedAt: string;
  isLive?: boolean;
  warning?: string;
  className?: string;
}) {
  const parsed = new Date(generatedAt);
  const valid = !Number.isNaN(parsed.getTime());

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border/60 bg-card/50 px-3 py-2 text-xs text-muted-foreground",
        className
      )}
      role="status"
      aria-live="polite"
    >
      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
        <Radio className={cn("h-3.5 w-3.5", isLive ? "text-emerald-600" : "text-muted-foreground")} aria-hidden />
        {isLive ? "Live window" : "Selected window"}
      </span>
      <span>
        Updated{" "}
        <time dateTime={generatedAt} suppressHydrationWarning>
          {valid ? parsed.toLocaleString() : generatedAt}
        </time>
      </span>
      {warning ? (
        <span className="inline-flex items-center gap-1.5 text-amber-700">
          <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
          {warning}
        </span>
      ) : null}
    </div>
  );
}
