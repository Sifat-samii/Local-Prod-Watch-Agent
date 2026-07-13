import Link from "next/link";
import { AlertCircle, AlertTriangle, Info } from "lucide-react";
import type { AdminAttentionItem } from "@/lib/admin-analytics";
import { COMMAND_CENTER_DRILLDOWNS } from "@/lib/admin-command-center";
import { cn } from "@/lib/utils";

const SEVERITY = {
  critical: { icon: AlertCircle, label: "Critical", className: "border-red-500/30 bg-red-500/[0.04] text-red-700" },
  warning: { icon: AlertTriangle, label: "Warning", className: "border-amber-500/30 bg-amber-500/[0.04] text-amber-700" },
  info: { icon: Info, label: "Information", className: "border-blue-500/25 bg-blue-500/[0.03] text-blue-700" },
} as const;

export function attentionItemHref(item: AdminAttentionItem): string {
  if (item.employeeId) return `/admin/employees/${encodeURIComponent(item.employeeId)}`;
  if (item.orderId) return `/admin/orders?orderId=${encodeURIComponent(item.orderId)}`;
  return COMMAND_CENTER_DRILLDOWNS.issues;
}

export function AdminAttentionCenter({ items }: { items: AdminAttentionItem[] }) {
  if (items.length === 0) {
    return (
      <div className="flex min-h-52 items-center justify-center rounded-lg border border-dashed border-border px-4 text-center text-sm text-muted-foreground">
        No supported attention signals require action for this view.
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border/60">
      {items.slice(0, 7).map((item) => {
        const severity = SEVERITY[item.severity];
        const Icon = severity.icon;
        return (
          <li key={item.id}>
            <Link
              href={attentionItemHref(item)}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-1 py-2.5 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg border", severity.className)}>
                <Icon className="h-4 w-4" aria-hidden />
                <span className="sr-only">{severity.label}</span>
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold text-foreground">{item.title}</span>
                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{item.details}</span>
              </span>
              <span className="text-[11px] font-semibold text-primary">Review</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
