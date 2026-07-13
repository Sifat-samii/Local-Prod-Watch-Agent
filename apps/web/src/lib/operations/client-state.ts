type IssueRow = Record<string, unknown> & { id: string; status?: unknown };

export type OperationsClientPayload<Row extends IssueRow = IssueRow> = {
  rows: Row[];
  page: { total: number; hasMore: boolean; nextCursor: string | null };
  summary?: Record<string, number>;
  generatedAt: string;
  options?: unknown;
};

export function applyIssueTransitionToPayload<Row extends IssueRow>(
  payload: OperationsClientPayload<Row>,
  issueId: string,
  nextStatus: string,
  activeStatus: string
): OperationsClientPayload<Row> {
  const current = payload.rows.find((row) => row.id === issueId);
  if (!current) return payload;
  const previousStatus = typeof current.status === "string" ? current.status : null;
  const shouldRemove = !["all", "legacy"].includes(activeStatus) && activeStatus !== nextStatus;
  const summary = payload.summary ? { ...payload.summary } : undefined;
  if (summary && previousStatus && previousStatus !== nextStatus) {
    summary[previousStatus] = Math.max(0, (summary[previousStatus] ?? 0) - 1);
    summary[nextStatus] = (summary[nextStatus] ?? 0) + 1;
  }

  return {
    ...payload,
    rows: shouldRemove
      ? payload.rows.filter((row) => row.id !== issueId)
      : payload.rows.map((row) =>
          row.id === issueId ? ({ ...row, status: nextStatus } as Row) : row
        ),
    page: {
      ...payload.page,
      total: shouldRemove ? Math.max(0, payload.page.total - 1) : payload.page.total,
    },
    summary,
    generatedAt: new Date().toISOString(),
  };
}
