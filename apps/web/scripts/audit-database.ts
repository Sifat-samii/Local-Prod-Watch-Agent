import { prisma } from "../src/lib/db";

type CountRow = { count: number };
type MissingIndexRow = {
  tableName: string;
  constraintName: string;
  columnName: string;
};

const WORKFLOW_STATUSES = new Set([
  "not_started",
  "not_started_reverted",
  "in_progress",
  "need_qc",
  "need_correction",
  "error_file_name",
  "qc_in_progress",
  "completed",
  "final_qc",
  "final_qc_completed",
  "critical_error",
]);

const ORDER_STATUSES = new Set([
  "not_started",
  "in_progress",
  "qc_done",
  "ready_to_deliver",
  "final_qc",
  "final_qc_completed",
  "ready_to_upload",
  "uploaded",
]);

async function scalarCount(query: Promise<CountRow[]>): Promise<number> {
  const rows = await query;
  return Number(rows[0]?.count ?? 0);
}

async function main() {
  const [serverVersion] = await prisma.$queryRaw<Array<{ version: string }>>`
    SELECT current_setting('server_version') AS version
  `;

  const [
    invalidForeignKeys,
    missingForeignKeyIndexes,
    mismatchedOrderCounts,
    negativeDurations,
    finalQcWithoutTimestamp,
    completedWithoutTimestamp,
    orphanOrders,
    workflowStatusCounts,
    orderStatusCounts,
    missingCoverageCheckpoint,
    invalidIssueLifecycleRows,
    manualRunsWithoutReason,
    missingHistoryGuards,
    phase2TablesWithoutRls,
    inferredTransitionCount,
    inferredAttemptCount,
    inferredIssueCount,
  ] = await Promise.all([
    scalarCount(
      prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*)::int AS count
        FROM pg_constraint
        WHERE contype = 'f' AND NOT convalidated
      `
    ),
    prisma.$queryRaw<MissingIndexRow[]>`
      SELECT
        c.conrelid::regclass::text AS "tableName",
        c.conname AS "constraintName",
        a.attname AS "columnName"
      FROM pg_constraint c
      JOIN pg_attribute a
        ON a.attrelid = c.conrelid
       AND a.attnum = ANY(c.conkey)
      WHERE c.contype = 'f'
        AND cardinality(c.conkey) = 1
        AND NOT EXISTS (
          SELECT 1
          FROM pg_index i
          WHERE i.indrelid = c.conrelid
            AND i.indisvalid
            AND i.indkey[0] = a.attnum
        )
      ORDER BY 1, 3
    `,
    scalarCount(
      prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*)::int AS count
        FROM (
          SELECT o.id
          FROM "Order" o
          LEFT JOIN "WorkflowItem" w ON w."orderId" = o.id
          GROUP BY o.id, o."totalImageCount"
          HAVING COUNT(w.id) <> o."totalImageCount"
        ) mismatches
      `
    ),
    scalarCount(
      prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*)::int AS count
        FROM "WorkflowItem"
        WHERE "editDurationSeconds" < 0 OR "qcDurationSeconds" < 0
      `
    ),
    scalarCount(
      prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*)::int AS count
        FROM "WorkflowItem"
        WHERE "hasFinalQc" = true AND "finalQcAt" IS NULL
      `
    ),
    scalarCount(
      prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*)::int AS count
        FROM "WorkflowItem"
        WHERE status IN ('completed', 'final_qc', 'final_qc_completed')
          AND "completedAt" IS NULL
      `
    ),
    prisma.order.count({ where: { mainOrderId: null } }),
    prisma.workflowItem.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.order.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.historicalFactCoverage
      .count({ where: { id: "phase2" } })
      .then((count) => (count === 1 ? 0 : 1)),
    scalarCount(
      prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*)::int AS count
        FROM "IssueOccurrence"
        WHERE
          (status IN ('resolved', 'ignored') AND NULLIF(BTRIM("resolutionReason"), '') IS NULL)
          OR (status = 'resolved' AND "resolvedAt" IS NULL)
          OR (status = 'ignored' AND "ignoredAt" IS NULL)
      `
    ),
    scalarCount(
      prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*)::int AS count
        FROM "ReconciliationRun"
        WHERE source = 'manual' AND NULLIF(BTRIM(reason), '') IS NULL
      `
    ),
    scalarCount(
      prisma.$queryRaw<CountRow[]>`
        SELECT (5 - COUNT(*))::int AS count
        FROM pg_trigger
        WHERE NOT tgisinternal
          AND tgname IN (
            'WorkflowTransitionEvent_append_only',
            'QualityReviewAttempt_append_only',
            'ReconciliationRunItem_append_only',
            'AuditEvent_append_only',
            'ReconciliationRun_no_delete'
          )
      `
    ),
    scalarCount(
      prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*)::int AS count
        FROM pg_class
        WHERE relname IN (
          'WorkflowTransitionEvent',
          'QualityReviewAttempt',
          'IssueOccurrence',
          'ReconciliationRun',
          'ReconciliationRunItem',
          'HistoricalFactCoverage'
        )
          AND NOT relrowsecurity
      `
    ),
    prisma.workflowTransitionEvent.count({ where: { isInferred: true } }),
    prisma.qualityReviewAttempt.count({ where: { isInferred: true } }),
    prisma.issueOccurrence.count({ where: { isInferred: true } }),
  ]);

  const unknownWorkflowStatuses = workflowStatusCounts
    .filter((row) => !WORKFLOW_STATUSES.has(row.status))
    .map((row) => `${row.status} (${row._count._all})`);
  const unknownOrderStatuses = orderStatusCounts
    .filter((row) => !ORDER_STATUSES.has(row.status))
    .map((row) => `${row.status} (${row._count._all})`);

  const checks = [
    { check: "Foreign keys validated", value: invalidForeignKeys, ok: invalidForeignKeys === 0 },
    {
      check: "Foreign keys missing leading index",
      value: missingForeignKeyIndexes.length,
      ok: missingForeignKeyIndexes.length === 0,
    },
    { check: "Order image-count mismatches", value: mismatchedOrderCounts, ok: mismatchedOrderCounts === 0 },
    { check: "Negative workflow durations", value: negativeDurations, ok: negativeDurations === 0 },
    {
      check: "Final QC rows missing finalQcAt",
      value: finalQcWithoutTimestamp,
      ok: finalQcWithoutTimestamp === 0,
    },
    {
      check: "Completed rows missing completedAt",
      value: completedWithoutTimestamp,
      ok: completedWithoutTimestamp === 0,
    },
    { check: "Unknown workflow statuses", value: unknownWorkflowStatuses.length, ok: unknownWorkflowStatuses.length === 0 },
    { check: "Unknown order statuses", value: unknownOrderStatuses.length, ok: unknownOrderStatuses.length === 0 },
    { check: "Phase 2 coverage checkpoint missing", value: missingCoverageCheckpoint, ok: missingCoverageCheckpoint === 0 },
    { check: "Invalid issue lifecycle rows", value: invalidIssueLifecycleRows, ok: invalidIssueLifecycleRows === 0 },
    { check: "Manual reconciliation runs without reason", value: manualRunsWithoutReason, ok: manualRunsWithoutReason === 0 },
    { check: "Missing append-only history guards", value: missingHistoryGuards, ok: missingHistoryGuards === 0 },
    { check: "Phase 2 internal tables without RLS", value: phase2TablesWithoutRls, ok: phase2TablesWithoutRls === 0 },
  ];

  console.log(`PostgreSQL ${serverVersion?.version ?? "unknown"}`);
  console.table(checks);
  console.log(`Legacy category orders without a MainOrder: ${orphanOrders}`);
  console.log(
    `Inferred Phase 2 rows: transitions=${inferredTransitionCount}, attempts=${inferredAttemptCount}, issues=${inferredIssueCount}`
  );

  if (missingForeignKeyIndexes.length > 0) console.table(missingForeignKeyIndexes);
  if (unknownWorkflowStatuses.length > 0) console.log("Unknown workflow statuses:", unknownWorkflowStatuses);
  if (unknownOrderStatuses.length > 0) console.log("Unknown order statuses:", unknownOrderStatuses);

  if (checks.some((check) => !check.ok)) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
