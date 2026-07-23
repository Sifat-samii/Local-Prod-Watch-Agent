import { randomUUID } from "node:crypto";
import { prisma } from "./db";
import { recordAuditEventInTransaction } from "./audit-event";
import { withWorkflowFactContext } from "./workflow-fact-context";

type ReconciliationSource = "manual" | "agent" | "qc2" | "system";

/** Interactive tx must cover large createMany batches after busy reconciles. */
const RECONCILIATION_HISTORY_TX_MAX_WAIT_MS = 10_000;
const RECONCILIATION_HISTORY_TX_TIMEOUT_MS = 60_000;
const RECONCILIATION_ITEM_BATCH_SIZE = 500;

type SnapshotRow = {
  id: string;
  orderId: string;
  status: string;
  designerName: string | null;
  qcName: string | null;
  hasFinalQc: boolean;
  hasWrongFolderStatus: boolean;
};

function snapshotState(row: SnapshotRow) {
  return {
    status: row.status,
    designerName: row.designerName,
    qcName: row.qcName,
    hasFinalQc: row.hasFinalQc,
    hasWrongFolderStatus: row.hasWrongFolderStatus,
  };
}

function sameState(before: SnapshotRow, after: SnapshotRow): boolean {
  return JSON.stringify(snapshotState(before)) === JSON.stringify(snapshotState(after));
}

async function loadSnapshots(orderIds: string[]): Promise<SnapshotRow[]> {
  if (orderIds.length === 0) return [];
  return prisma.workflowItem.findMany({
    where: { orderId: { in: orderIds } },
    select: {
      id: true,
      orderId: true,
      status: true,
      designerName: true,
      qcName: true,
      hasFinalQc: true,
      hasWrongFolderStatus: true,
    },
  });
}

export async function runTrackedReconciliation<T>(input: {
  orderIds: string[];
  scope: string;
  source: ReconciliationSource;
  reason?: string | null;
  actorUserId?: string | null;
  actorEmployeeId?: string | null;
  actorName?: string | null;
  correlationId?: string | null;
  operation: () => Promise<T>;
}): Promise<{ result: T; runId: string }> {
  const orderIds = [...new Set(input.orderIds.filter(Boolean))];
  const reason = input.reason?.trim() || null;
  if (input.source === "manual" && !reason) {
    throw new Error("A reason is required for manual reconciliation");
  }
  const correlationId = input.correlationId ?? randomUUID();
  const before = await loadSnapshots(orderIds);
  const run = await prisma.reconciliationRun.create({
    data: {
      scope: input.scope,
      source: input.source,
      actorUserId: input.actorUserId ?? null,
      actorEmployeeId: input.actorEmployeeId ?? null,
      actorName: input.actorName ?? null,
      reason,
      correlationId,
    },
  });

  try {
    const result = await withWorkflowFactContext(
      {
        source: "reconciliation",
        correlationId,
        reconciliationRunId: run.id,
        actorUserId: input.actorUserId ?? null,
        actorEmployeeId: input.actorEmployeeId ?? null,
        actorName: input.actorName ?? null,
        occurredAt: new Date(),
        processedAt: new Date(),
        reason,
      },
      input.operation
    );
    const after = await loadSnapshots(orderIds);
    const beforeById = new Map(before.map((row) => [row.id, row]));
    const afterById = new Map(after.map((row) => [row.id, row]));
    const ids = [...new Set([...beforeById.keys(), ...afterById.keys()])];
    let changedCount = 0;
    let skippedCount = 0;

    const itemRows = ids.map((id) => {
      const beforeRow = beforeById.get(id);
      const afterRow = afterById.get(id);
      const changed = !beforeRow || !afterRow || !sameState(beforeRow, afterRow);
      if (changed) changedCount++;
      else skippedCount++;
      return {
        idempotencyKey: "reconciliation-item:" + run.id + ":" + id,
        reconciliationRunId: run.id,
        orderId: afterRow?.orderId ?? beforeRow?.orderId ?? null,
        orderKey: afterRow?.orderId ?? beforeRow?.orderId ?? "unknown",
        workflowItemId: afterRow?.id ?? beforeRow?.id ?? null,
        workflowItemKey: id,
        beforeState: beforeRow ? snapshotState(beforeRow) : undefined,
        afterState: afterRow ? snapshotState(afterRow) : undefined,
        result: changed ? "changed" : "skipped",
      };
    });

    await prisma.$transaction(
      async (tx) => {
        for (let offset = 0; offset < itemRows.length; offset += RECONCILIATION_ITEM_BATCH_SIZE) {
          await tx.reconciliationRunItem.createMany({
            data: itemRows.slice(offset, offset + RECONCILIATION_ITEM_BATCH_SIZE),
            skipDuplicates: true,
          });
        }
        await tx.reconciliationRun.update({
          where: { id: run.id },
          data: {
            status: "completed",
            completedAt: new Date(),
            examinedCount: ids.length,
            changedCount,
            skippedCount,
          },
        });
        await recordAuditEventInTransaction(tx, {
          eventType: "reconciliation.completed",
          entityType: "ReconciliationRun",
          entityId: run.id,
          actorUserId: input.actorUserId ?? null,
          actorEmployeeId: input.actorEmployeeId ?? null,
          actorName: input.actorName ?? null,
          source: "reconciliation." + input.source,
          correlationId,
          requestId: correlationId,
          reason,
          result: "succeeded",
          metadata: {
            scope: input.scope,
            orderIds,
            examinedCount: ids.length,
            changedCount,
            skippedCount,
          },
        });
      },
      {
        maxWait: RECONCILIATION_HISTORY_TX_MAX_WAIT_MS,
        timeout: RECONCILIATION_HISTORY_TX_TIMEOUT_MS,
      }
    );
    return { result, runId: run.id };
  } catch (error) {
    await prisma.reconciliationRun.update({
      where: { id: run.id },
      data: {
        status: "failed",
        completedAt: new Date(),
        failedCount: Math.max(1, before.length),
        errorSummary: error instanceof Error ? error.message : "Unknown reconciliation error",
      },
    });
    throw error;
  }
}
