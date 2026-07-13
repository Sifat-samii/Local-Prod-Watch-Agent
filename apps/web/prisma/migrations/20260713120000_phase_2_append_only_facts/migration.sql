-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN     "errorMessage" TEXT,
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "newState" JSONB,
ADD COLUMN     "previousState" JSONB,
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "requestId" TEXT,
ADD COLUMN     "result" TEXT NOT NULL DEFAULT 'succeeded';

-- CreateTable
CREATE TABLE "WorkflowTransitionEvent" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "workflowItemId" TEXT,
    "workflowItemKey" TEXT NOT NULL,
    "orderId" TEXT,
    "orderKey" TEXT NOT NULL,
    "mainOrderId" TEXT,
    "mainOrderKey" TEXT,
    "previousStatus" TEXT NOT NULL,
    "nextStatus" TEXT NOT NULL,
    "workflowStage" TEXT NOT NULL,
    "attemptNumber" INTEGER,
    "actorUserId" TEXT,
    "actorEmployeeId" TEXT,
    "actorName" TEXT,
    "source" TEXT NOT NULL,
    "eventId" TEXT,
    "correlationId" TEXT,
    "reconciliationRunId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3) NOT NULL,
    "outcome" TEXT,
    "reason" TEXT,
    "isInferred" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkflowTransitionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityReviewAttempt" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "workflowItemId" TEXT,
    "workflowItemKey" TEXT NOT NULL,
    "orderId" TEXT,
    "orderKey" TEXT NOT NULL,
    "mainOrderId" TEXT,
    "mainOrderKey" TEXT,
    "stage" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "reviewerUserId" TEXT,
    "reviewerEmployeeId" TEXT,
    "reviewerName" TEXT,
    "startedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3) NOT NULL,
    "outcome" TEXT NOT NULL,
    "correctionLogId" TEXT,
    "correctionLogKey" TEXT,
    "reason" TEXT,
    "defectCode" TEXT,
    "source" TEXT NOT NULL,
    "correlationId" TEXT,
    "isInferred" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualityReviewAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueOccurrence" (
    "id" TEXT NOT NULL,
    "legacyFlagId" TEXT,
    "issueType" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "source" TEXT NOT NULL,
    "sourceEventId" TEXT,
    "workflowItemId" TEXT,
    "workflowItemKey" TEXT,
    "orderId" TEXT,
    "orderKey" TEXT NOT NULL,
    "mainOrderId" TEXT,
    "mainOrderKey" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "ownerUserId" TEXT,
    "ownerEmployeeId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "ignoredAt" TIMESTAMP(3),
    "actingUserId" TEXT,
    "actingEmployeeId" TEXT,
    "resolutionReason" TEXT,
    "correlationId" TEXT,
    "details" TEXT,
    "isInferred" BOOLEAN NOT NULL DEFAULT false,
    "historicalCompleteness" TEXT NOT NULL DEFAULT 'complete',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IssueOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconciliationRun" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorEmployeeId" TEXT,
    "actorName" TEXT,
    "reason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'running',
    "examinedCount" INTEGER NOT NULL DEFAULT 0,
    "changedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "errorSummary" TEXT,
    "correlationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReconciliationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconciliationRunItem" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "reconciliationRunId" TEXT NOT NULL,
    "orderId" TEXT,
    "orderKey" TEXT NOT NULL,
    "workflowItemId" TEXT,
    "workflowItemKey" TEXT,
    "beforeState" JSONB,
    "afterState" JSONB,
    "result" TEXT NOT NULL,
    "reason" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReconciliationRunItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistoricalFactCoverage" (
    "id" TEXT NOT NULL DEFAULT 'phase2',
    "transitionCoverageStartedAt" TIMESTAMP(3) NOT NULL,
    "qualityAttemptCoverageStartedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HistoricalFactCoverage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowTransitionEvent_idempotencyKey_key" ON "WorkflowTransitionEvent"("idempotencyKey");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_workflowItemId_idx" ON "WorkflowTransitionEvent"("workflowItemId");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_orderId_idx" ON "WorkflowTransitionEvent"("orderId");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_mainOrderId_idx" ON "WorkflowTransitionEvent"("mainOrderId");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_actorUserId_idx" ON "WorkflowTransitionEvent"("actorUserId");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_actorEmployeeId_idx" ON "WorkflowTransitionEvent"("actorEmployeeId");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_reconciliationRunId_idx" ON "WorkflowTransitionEvent"("reconciliationRunId");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_workflowItemKey_occurredAt_id_idx" ON "WorkflowTransitionEvent"("workflowItemKey", "occurredAt", "id");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_orderKey_occurredAt_id_idx" ON "WorkflowTransitionEvent"("orderKey", "occurredAt", "id");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_mainOrderKey_occurredAt_id_idx" ON "WorkflowTransitionEvent"("mainOrderKey", "occurredAt", "id");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_eventId_idx" ON "WorkflowTransitionEvent"("eventId");

-- CreateIndex
CREATE INDEX "WorkflowTransitionEvent_correlationId_idx" ON "WorkflowTransitionEvent"("correlationId");

-- CreateIndex
CREATE UNIQUE INDEX "QualityReviewAttempt_idempotencyKey_key" ON "QualityReviewAttempt"("idempotencyKey");

-- CreateIndex
CREATE INDEX "QualityReviewAttempt_workflowItemId_idx" ON "QualityReviewAttempt"("workflowItemId");

-- CreateIndex
CREATE INDEX "QualityReviewAttempt_orderId_idx" ON "QualityReviewAttempt"("orderId");

-- CreateIndex
CREATE INDEX "QualityReviewAttempt_mainOrderId_idx" ON "QualityReviewAttempt"("mainOrderId");

-- CreateIndex
CREATE INDEX "QualityReviewAttempt_reviewerUserId_idx" ON "QualityReviewAttempt"("reviewerUserId");

-- CreateIndex
CREATE INDEX "QualityReviewAttempt_reviewerEmployeeId_idx" ON "QualityReviewAttempt"("reviewerEmployeeId");

-- CreateIndex
CREATE INDEX "QualityReviewAttempt_correctionLogId_idx" ON "QualityReviewAttempt"("correctionLogId");

-- CreateIndex
CREATE INDEX "QualityReviewAttempt_workflowItemKey_stage_resolvedAt_id_idx" ON "QualityReviewAttempt"("workflowItemKey", "stage", "resolvedAt", "id");

-- CreateIndex
CREATE INDEX "QualityReviewAttempt_orderKey_resolvedAt_id_idx" ON "QualityReviewAttempt"("orderKey", "resolvedAt", "id");

-- CreateIndex
CREATE INDEX "QualityReviewAttempt_correlationId_idx" ON "QualityReviewAttempt"("correlationId");

-- CreateIndex
CREATE UNIQUE INDEX "QualityReviewAttempt_workflowItemKey_stage_attemptNumber_key" ON "QualityReviewAttempt"("workflowItemKey", "stage", "attemptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "IssueOccurrence_legacyFlagId_key" ON "IssueOccurrence"("legacyFlagId");

-- CreateIndex
CREATE INDEX "IssueOccurrence_workflowItemId_idx" ON "IssueOccurrence"("workflowItemId");

-- CreateIndex
CREATE INDEX "IssueOccurrence_orderId_idx" ON "IssueOccurrence"("orderId");

-- CreateIndex
CREATE INDEX "IssueOccurrence_mainOrderId_idx" ON "IssueOccurrence"("mainOrderId");

-- CreateIndex
CREATE INDEX "IssueOccurrence_ownerUserId_idx" ON "IssueOccurrence"("ownerUserId");

-- CreateIndex
CREATE INDEX "IssueOccurrence_ownerEmployeeId_idx" ON "IssueOccurrence"("ownerEmployeeId");

-- CreateIndex
CREATE INDEX "IssueOccurrence_actingUserId_idx" ON "IssueOccurrence"("actingUserId");

-- CreateIndex
CREATE INDEX "IssueOccurrence_actingEmployeeId_idx" ON "IssueOccurrence"("actingEmployeeId");

-- CreateIndex
CREATE INDEX "IssueOccurrence_status_openedAt_id_idx" ON "IssueOccurrence"("status", "openedAt", "id");

-- CreateIndex
CREATE INDEX "IssueOccurrence_issueType_openedAt_id_idx" ON "IssueOccurrence"("issueType", "openedAt", "id");

-- CreateIndex
CREATE INDEX "IssueOccurrence_orderKey_openedAt_id_idx" ON "IssueOccurrence"("orderKey", "openedAt", "id");

-- CreateIndex
CREATE INDEX "IssueOccurrence_correlationId_idx" ON "IssueOccurrence"("correlationId");

-- CreateIndex
CREATE UNIQUE INDEX "ReconciliationRun_correlationId_key" ON "ReconciliationRun"("correlationId");

-- CreateIndex
CREATE INDEX "ReconciliationRun_actorUserId_idx" ON "ReconciliationRun"("actorUserId");

-- CreateIndex
CREATE INDEX "ReconciliationRun_actorEmployeeId_idx" ON "ReconciliationRun"("actorEmployeeId");

-- CreateIndex
CREATE INDEX "ReconciliationRun_startedAt_id_idx" ON "ReconciliationRun"("startedAt", "id");

-- CreateIndex
CREATE INDEX "ReconciliationRun_status_startedAt_id_idx" ON "ReconciliationRun"("status", "startedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ReconciliationRunItem_idempotencyKey_key" ON "ReconciliationRunItem"("idempotencyKey");

-- CreateIndex
CREATE INDEX "ReconciliationRunItem_reconciliationRunId_idx" ON "ReconciliationRunItem"("reconciliationRunId");

-- CreateIndex
CREATE INDEX "ReconciliationRunItem_orderId_idx" ON "ReconciliationRunItem"("orderId");

-- CreateIndex
CREATE INDEX "ReconciliationRunItem_workflowItemId_idx" ON "ReconciliationRunItem"("workflowItemId");

-- CreateIndex
CREATE INDEX "ReconciliationRunItem_reconciliationRunId_createdAt_id_idx" ON "ReconciliationRunItem"("reconciliationRunId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ReconciliationRunItem_orderKey_createdAt_id_idx" ON "ReconciliationRunItem"("orderKey", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AuditEvent_idempotencyKey_key" ON "AuditEvent"("idempotencyKey");

-- CreateIndex
CREATE INDEX "AuditEvent_requestId_idx" ON "AuditEvent"("requestId");

-- AddForeignKey
ALTER TABLE "WorkflowTransitionEvent" ADD CONSTRAINT "WorkflowTransitionEvent_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "WorkflowItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowTransitionEvent" ADD CONSTRAINT "WorkflowTransitionEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowTransitionEvent" ADD CONSTRAINT "WorkflowTransitionEvent_mainOrderId_fkey" FOREIGN KEY ("mainOrderId") REFERENCES "MainOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowTransitionEvent" ADD CONSTRAINT "WorkflowTransitionEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowTransitionEvent" ADD CONSTRAINT "WorkflowTransitionEvent_actorEmployeeId_fkey" FOREIGN KEY ("actorEmployeeId") REFERENCES "Employee"("employeeId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowTransitionEvent" ADD CONSTRAINT "WorkflowTransitionEvent_reconciliationRunId_fkey" FOREIGN KEY ("reconciliationRunId") REFERENCES "ReconciliationRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityReviewAttempt" ADD CONSTRAINT "QualityReviewAttempt_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "WorkflowItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityReviewAttempt" ADD CONSTRAINT "QualityReviewAttempt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityReviewAttempt" ADD CONSTRAINT "QualityReviewAttempt_mainOrderId_fkey" FOREIGN KEY ("mainOrderId") REFERENCES "MainOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityReviewAttempt" ADD CONSTRAINT "QualityReviewAttempt_reviewerUserId_fkey" FOREIGN KEY ("reviewerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityReviewAttempt" ADD CONSTRAINT "QualityReviewAttempt_reviewerEmployeeId_fkey" FOREIGN KEY ("reviewerEmployeeId") REFERENCES "Employee"("employeeId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityReviewAttempt" ADD CONSTRAINT "QualityReviewAttempt_correctionLogId_fkey" FOREIGN KEY ("correctionLogId") REFERENCES "CorrectionLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueOccurrence" ADD CONSTRAINT "IssueOccurrence_legacyFlagId_fkey" FOREIGN KEY ("legacyFlagId") REFERENCES "FileFlag"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueOccurrence" ADD CONSTRAINT "IssueOccurrence_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "WorkflowItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueOccurrence" ADD CONSTRAINT "IssueOccurrence_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueOccurrence" ADD CONSTRAINT "IssueOccurrence_mainOrderId_fkey" FOREIGN KEY ("mainOrderId") REFERENCES "MainOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueOccurrence" ADD CONSTRAINT "IssueOccurrence_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueOccurrence" ADD CONSTRAINT "IssueOccurrence_ownerEmployeeId_fkey" FOREIGN KEY ("ownerEmployeeId") REFERENCES "Employee"("employeeId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueOccurrence" ADD CONSTRAINT "IssueOccurrence_actingUserId_fkey" FOREIGN KEY ("actingUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueOccurrence" ADD CONSTRAINT "IssueOccurrence_actingEmployeeId_fkey" FOREIGN KEY ("actingEmployeeId") REFERENCES "Employee"("employeeId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationRun" ADD CONSTRAINT "ReconciliationRun_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationRun" ADD CONSTRAINT "ReconciliationRun_actorEmployeeId_fkey" FOREIGN KEY ("actorEmployeeId") REFERENCES "Employee"("employeeId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationRunItem" ADD CONSTRAINT "ReconciliationRunItem_reconciliationRunId_fkey" FOREIGN KEY ("reconciliationRunId") REFERENCES "ReconciliationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationRunItem" ADD CONSTRAINT "ReconciliationRunItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationRunItem" ADD CONSTRAINT "ReconciliationRunItem_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "WorkflowItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Lifecycle and semantic constraints. These remain strings in Prisma to avoid
-- changing existing application-wide status conventions while the database
-- rejects unsupported Phase 2 fact values.
ALTER TABLE "WorkflowTransitionEvent"
  ADD CONSTRAINT "WorkflowTransitionEvent_source_check"
  CHECK ("source" IN ('file_event', 'manual_action', 'reconciliation', 'qc2', 'system', 'backfill'));

ALTER TABLE "QualityReviewAttempt"
  ADD CONSTRAINT "QualityReviewAttempt_stage_check"
  CHECK ("stage" IN ('qc1', 'qc2')),
  ADD CONSTRAINT "QualityReviewAttempt_outcome_check"
  CHECK ("outcome" IN ('approved', 'rejected', 'reverted', 'returned')),
  ADD CONSTRAINT "QualityReviewAttempt_attemptNumber_check"
  CHECK ("attemptNumber" > 0);

ALTER TABLE "IssueOccurrence"
  ADD CONSTRAINT "IssueOccurrence_status_check"
  CHECK ("status" IN ('open', 'acknowledged', 'resolved', 'ignored')),
  ADD CONSTRAINT "IssueOccurrence_severity_check"
  CHECK ("severity" IN ('info', 'warning', 'critical')),
  ADD CONSTRAINT "IssueOccurrence_resolution_reason_check"
  CHECK (
    ("status" NOT IN ('resolved', 'ignored'))
    OR (NULLIF(BTRIM("resolutionReason"), '') IS NOT NULL)
  ),
  ADD CONSTRAINT "IssueOccurrence_resolution_timestamp_check"
  CHECK (
    ("status" <> 'resolved' OR "resolvedAt" IS NOT NULL)
    AND ("status" <> 'ignored' OR "ignoredAt" IS NOT NULL)
  );

ALTER TABLE "ReconciliationRun"
  ADD CONSTRAINT "ReconciliationRun_status_check"
  CHECK ("status" IN ('running', 'completed', 'partial', 'failed')),
  ADD CONSTRAINT "ReconciliationRun_manual_reason_check"
  CHECK (
    "source" <> 'manual'
    OR NULLIF(BTRIM("reason"), '') IS NOT NULL
  ),
  ADD CONSTRAINT "ReconciliationRun_counts_check"
  CHECK (
    "examinedCount" >= 0
    AND "changedCount" >= 0
    AND "skippedCount" >= 0
    AND "failedCount" >= 0
  );

ALTER TABLE "ReconciliationRunItem"
  ADD CONSTRAINT "ReconciliationRunItem_result_check"
  CHECK ("result" IN ('changed', 'skipped', 'failed'));

ALTER TABLE "AuditEvent"
  ADD CONSTRAINT "AuditEvent_result_check"
  CHECK ("result" IN ('succeeded', 'failed', 'rejected'));

-- These tables are internal server-side facts. RLS prevents accidental Data
-- API exposure; the application database owner continues to use Prisma.
ALTER TABLE "WorkflowTransitionEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "QualityReviewAttempt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "IssueOccurrence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReconciliationRun" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReconciliationRunItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HistoricalFactCoverage" ENABLE ROW LEVEL SECURITY;

-- History rows are immutable. Referential SET NULL updates are the sole
-- exception so deleting an operational parent does not delete its evidence.
CREATE OR REPLACE FUNCTION phase2_guard_immutable_history()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  mutable_fk_columns text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME
      USING ERRCODE = '55000';
  END IF;

  mutable_fk_columns := CASE TG_TABLE_NAME
    WHEN 'WorkflowTransitionEvent' THEN ARRAY[
      'workflowItemId', 'orderId', 'mainOrderId', 'actorUserId',
      'actorEmployeeId', 'reconciliationRunId'
    ]
    WHEN 'QualityReviewAttempt' THEN ARRAY[
      'workflowItemId', 'orderId', 'mainOrderId', 'reviewerUserId',
      'reviewerEmployeeId', 'correctionLogId'
    ]
    WHEN 'ReconciliationRunItem' THEN ARRAY[
      'orderId', 'workflowItemId'
    ]
    WHEN 'AuditEvent' THEN ARRAY[
      'orderId', 'mainOrderId', 'workflowItemId', 'actorUserId',
      'actorEmployeeId'
    ]
    ELSE ARRAY[]::text[]
  END;

  IF (to_jsonb(NEW) - mutable_fk_columns) IS DISTINCT FROM
     (to_jsonb(OLD) - mutable_fk_columns) THEN
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "WorkflowTransitionEvent_append_only"
BEFORE UPDATE OR DELETE ON "WorkflowTransitionEvent"
FOR EACH ROW EXECUTE FUNCTION phase2_guard_immutable_history();

CREATE TRIGGER "QualityReviewAttempt_append_only"
BEFORE UPDATE OR DELETE ON "QualityReviewAttempt"
FOR EACH ROW EXECUTE FUNCTION phase2_guard_immutable_history();

CREATE TRIGGER "ReconciliationRunItem_append_only"
BEFORE UPDATE OR DELETE ON "ReconciliationRunItem"
FOR EACH ROW EXECUTE FUNCTION phase2_guard_immutable_history();

CREATE TRIGGER "AuditEvent_append_only"
BEFORE UPDATE OR DELETE ON "AuditEvent"
FOR EACH ROW EXECUTE FUNCTION phase2_guard_immutable_history();

CREATE OR REPLACE FUNCTION phase2_prevent_history_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% history cannot be deleted', TG_TABLE_NAME
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "ReconciliationRun_no_delete"
BEFORE DELETE ON "ReconciliationRun"
FOR EACH ROW EXECUTE FUNCTION phase2_prevent_history_delete();

-- The cutover timestamp is the earliest point at which new facts are expected
-- to be complete. Inferred backfill rows never move this boundary backward.
INSERT INTO "HistoricalFactCoverage" (
  "id",
  "transitionCoverageStartedAt",
  "qualityAttemptCoverageStartedAt",
  "updatedAt"
) VALUES ('phase2', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
