import { CircleHelp } from "lucide-react";

export function AdminMetricDefinition({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <details className="group relative shrink-0">
      <summary
        aria-label={`Metric definition: ${label}`}
        title={`How ${label} is defined`}
        className="flex h-6 w-6 cursor-pointer list-none items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden"
      >
        <CircleHelp className="h-3.5 w-3.5" aria-hidden />
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-72 max-w-[min(18rem,80vw)] rounded-lg border border-border bg-card p-3 text-left normal-case tracking-normal text-foreground shadow-lg">
        <p className="text-xs font-semibold">{label}</p>
        <div className="mt-1 text-xs font-normal leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </details>
  );
}
