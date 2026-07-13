import { Prisma, type WorkflowTransitionEvent } from "@prisma/client";
import { prisma } from "./db";
import { notePhase2IdempotencyConflict } from "./phase2-observability";
import {
  getWorkflowFactContext,
  type WorkflowFactContext,
} from "./workflow-fact-context";

type FactDb = Prisma.TransactionClient;

export type TransitionItem = {
  id: string;
  orderId: string;
  status: string;
  designerName?: string | null;
  qcName?: string | null;
  inProgressAt?: Date | null;
  claimedAt?: Date | null;
  needQcAt?: Date | null;
  inQcAt?: Date | null;
  qcInProgressAt?: Date | null;
  completedAt?: Date | null;
};

type RecordTransitionInput = {
  item: TransitionItem;
  nextStatus: string;
  context?: WorkflowFactContext;
  outcome?: string | null;
  workflowStage?: string;
  attemptNumber?: number | null;
  correctionLogId?: string | null;
};

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export function workflowStageForStatus(status: string): string {
  if (["not_started", "claimed", "in_progress", "not_started_reverted"].includes(status)) {
    return "production";
  }
  if (["need_qc", "qc_in_progress", "need_correction", "completed"].includes(status)) {
    return "qc1";
  }
  if (["final_qc", "final_qc_completed"].includes(status)) return "qc2";
  if (status === "ready_to_upload") return "delivery";
  return "workflow";
}

function transitionOutcome(previousStatus: string, nextStatus: string): string | null {
  if (previousStatus === "qc_in_progress" && nextStatus === "need_correction") return "rejected";
  if (previousStatus === "qc_in_progress" && nextStatus === "need_qc") return "reverted";
  if (nextStatus === "completed" || nextStatus === "final_qc_completed") return "approved";
  if (nextStatus === "not_started" || nextStatus === "not_started_reverted") return "returned";
  return null;
}

async function nextAttemptNumber(
  tx: FactDb,
  workflowItemKey: string,
  stage: "qc1" | "qc2"
): Promise<number> {
  const latest = await tx.qualityReviewAttempt.findFirst({
    where: { workflowItemKey, stage },
    select: { attemptNumber: true },
    orderBy: { attemptNumber: "desc" },
  });
  return (latest?.attemptNumber ?? 0) + 1;
}

function transitionIdempotencyKey(
  item: TransitionItem,
  nextStatus: string,
  context: WorkflowFactContext
): string {
  const identity =
    context.eventId ??
    context.correlationId ??
    context.reconciliationRunId ??
    context.occurredAt?.toISOString() ??
    context.processedAt?.toISOString() ??
    "unknown";
  return [
    "transition",
    context.source,
    identity,
    item.id,
    item.status,
    nextStatus,
  ].join(":");
}

async function createQualityAttemptForTransition(
  tx: FactDb,
  input: RecordTransitionInput,
  order: { mainOrderId: string | null },
  context: WorkflowFactContext,
  transitionKey: string
): Promise<void> {
  const outcome = input.outcome ?? transitionOutcome(input.item.status, input.nextStatus);
  const stage =
    input.nextStatus === "final_qc_completed"
      ? "qc2"
      : input.item.status === "qc_in_progress" || input.nextStatus === "completed"
        ? "qc1"
        : null;
  if (!outcome || !stage) return;

  const reviewerName = stage === "qc1" ? input.item.qcName ?? null : context.actorName ?? null;
  const reviewerEmployeeId = context.actorEmployeeId ?? null;
  const attemptNumber =
    input.attemptNumber ?? (await nextAttemptNumber(tx, input.item.id, stage));
  const startedAt =
    stage === "qc1" ? input.item.qcInProgressAt ?? input.item.inQcAt ?? null : null;

  try {
    await tx.qualityReviewAttempt.create({
      data: {
        idempotencyKey: "attempt:" + transitionKey,
        workflowItemId: input.item.id,
        workflowItemKey: input.item.id,
        orderId: input.item.orderId,
        orderKey: input.item.orderId,
        mainOrderId: order.mainOrderId,
        mainOrderKey: order.mainOrderId,
        stage,
        attemptNumber,
        reviewerUserId: context.actorUserId ?? null,
        reviewerEmployeeId,
        reviewerName,
        startedAt,
        resolvedAt: context.occurredAt ?? new Date(),
        outcome,
        correctionLogId: input.correctionLogId ?? null,
        correctionLogKey: input.correctionLogId ?? null,
        reason: context.reason ?? null,
        source: context.source,
        correlationId: context.correlationId ?? context.eventId ?? null,
        isInferred: context.isInferred ?? false,
      },
    });
  } catch (error) {
    if (!isUniqueConflict(error)) throw error;
    notePhase2IdempotencyConflict();
  }
}

export async function recordWorkflowTransitionFact(
  tx: FactDb,
  input: RecordTransitionInput
): Promise<WorkflowTransitionEvent | null> {
  if (input.item.status === input.nextStatus) return null;
  const context = input.context ?? getWorkflowFactContext() ?? {
    source: "system" as const,
    processedAt: new Date(),
  };
  const order = await tx.order.findUnique({
    where: { id: input.item.orderId },
    select: { mainOrderId: true },
  });
  if (!order) return null;

  const processedAt = context.processedAt ?? new Date();
  const occurredAt = context.occurredAt ?? processedAt;
  const idempotencyKey = transitionIdempotencyKey(input.item, input.nextStatus, context);
  const outcome = input.outcome ?? transitionOutcome(input.item.status, input.nextStatus);
  const qualityStage =
    input.nextStatus === "final_qc_completed"
      ? "qc2"
      : input.item.status === "qc_in_progress" || input.nextStatus === "completed"
        ? "qc1"
        : null;
  const attemptNumber =
    input.attemptNumber ??
    (outcome && qualityStage
      ? await nextAttemptNumber(tx, input.item.id, qualityStage)
      : null);
  let transition: WorkflowTransitionEvent;

  try {
    transition = await tx.workflowTransitionEvent.create({
      data: {
        idempotencyKey,
        workflowItemId: input.item.id,
        workflowItemKey: input.item.id,
        orderId: input.item.orderId,
        orderKey: input.item.orderId,
        mainOrderId: order.mainOrderId,
        mainOrderKey: order.mainOrderId,
        previousStatus: input.item.status,
        nextStatus: input.nextStatus,
        workflowStage: input.workflowStage ?? workflowStageForStatus(input.nextStatus),
        attemptNumber,
        actorUserId: context.actorUserId ?? null,
        actorEmployeeId: context.actorEmployeeId ?? null,
        actorName:
          context.actorName ??
          (qualityStage ? input.item.qcName : input.item.designerName) ??
          null,
        source: context.source,
        eventId: context.eventId ?? null,
        correlationId: context.correlationId ?? context.eventId ?? null,
        reconciliationRunId: context.reconciliationRunId ?? null,
        occurredAt,
        receivedAt: context.receivedAt ?? null,
        processedAt,
        outcome,
        reason: context.reason ?? null,
        isInferred: context.isInferred ?? false,
      },
    });
  } catch (error) {
    if (!isUniqueConflict(error)) throw error;
    notePhase2IdempotencyConflict();
    return tx.workflowTransitionEvent.findUnique({ where: { idempotencyKey } });
  }

  await createQualityAttemptForTransition(
    tx,
    { ...input, attemptNumber },
    order,
    context,
    idempotencyKey
  );
  return transition;
}

export async function updateWorkflowItemWithFacts(
  item: TransitionItem,
  data: Prisma.WorkflowItemUpdateInput,
  options: Omit<RecordTransitionInput, "item" | "nextStatus"> & { nextStatus: string }
) {
  return prisma.$transaction(async (tx) => {
    const result = await tx.workflowItem.updateMany({
      where: { id: item.id, status: item.status },
      data: data as Prisma.WorkflowItemUpdateManyMutationInput,
    });
    if (result.count === 0) {
      return tx.workflowItem.findUnique({ where: { id: item.id } });
    }
    await recordWorkflowTransitionFact(tx, {
      item,
      nextStatus: options.nextStatus,
      context: options.context,
      outcome: options.outcome,
      workflowStage: options.workflowStage,
      attemptNumber: options.attemptNumber,
      correctionLogId: options.correctionLogId,
    });
    return tx.workflowItem.findUnique({ where: { id: item.id } });
  });
}
