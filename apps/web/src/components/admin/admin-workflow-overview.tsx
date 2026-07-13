import Link from "next/link";
import { workflowDrilldownHref } from "@/lib/admin-command-center";

const WORKFLOW_COLORS: Record<string, string> = {
  not_started: "bg-slate-400",
  in_progress: "bg-blue-500",
  need_qc: "bg-violet-500",
  qc_in_progress: "bg-cyan-500",
  need_correction: "bg-amber-500",
  completed: "bg-emerald-500",
  final_qc_completed: "bg-teal-700",
};

export function AdminWorkflowOverview({
  rows,
}: {
  rows: Array<{ status: string; label: string; count: number }>;
}) {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const max = Math.max(1, ...rows.map((row) => row.count));

  if (total === 0) {
    return (
      <div className="flex min-h-52 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
        No workflow items touch this shift window.
      </div>
    );
  }

  return (
    <div className="space-y-2.5" aria-label="Current workflow distribution">
      {rows.map((row) => (
        <Link
          key={row.status}
          href={workflowDrilldownHref(row.status)}
          className="grid grid-cols-[7.5rem_minmax(0,1fr)_2.5rem] items-center gap-3 rounded-md px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="truncate text-xs font-medium text-foreground">{row.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-muted/30">
            <span
              className={`block h-full min-w-0 rounded-full ${WORKFLOW_COLORS[row.status] ?? "bg-slate-500"}`}
              style={{ width: row.count === 0 ? 0 : `${Math.max(4, (row.count / max) * 100)}%` }}
            />
          </span>
          <span className="text-right text-xs font-semibold tabular-nums">{row.count}</span>
        </Link>
      ))}
      <p className="pt-1 text-[11px] text-muted-foreground">
        {total} files in the selected-window population · current status snapshot
      </p>
    </div>
  );
}
