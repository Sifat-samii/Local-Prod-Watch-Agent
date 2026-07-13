import Link from "next/link";
import { cn } from "@/lib/utils";

export function AdminMetricCard({
  label,
  value,
  context,
  href,
  tone = "default",
}: {
  label: string;
  value: string | number | null;
  context?: string;
  href?: string;
  tone?: "default" | "success" | "warning" | "danger";
}) {
  const content = (
    <div
      className={cn(
        "h-full rounded-lg border border-border/70 bg-card/70 px-3 py-2.5 transition-colors",
        href && "hover:border-primary/35 hover:bg-primary/[0.03]",
        tone === "success" && "border-emerald-500/25",
        tone === "warning" && "border-amber-500/30",
        tone === "danger" && "border-red-500/30"
      )}
    >
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
        {value == null ? "—" : value}
      </p>
      {context ? <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{context}</p> : null}
    </div>
  );

  return href ? (
    <Link href={href} className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      {content}
    </Link>
  ) : content;
}

