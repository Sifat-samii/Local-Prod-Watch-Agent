import { Prisma, type FileFlag } from "@prisma/client";
import { prisma } from "./db";
import { notePhase2IdempotencyConflict } from "./phase2-observability";
import { getWorkflowFactContext } from "./workflow-fact-context";
import { executeAuditedCommand } from "./audit-event";
import { randomUUID } from "node:crypto";

type IssueStatus = "open" | "acknowledged" | "resolved" | "ignored";

export function validateIssueLifecycleTransition(
  status: IssueStatus,
  reason?: string | null
): string | null {
  const normalized = reason?.trim() || null;
  if (["resolved", "ignored"].includes(status) && !normalized) {
    throw new Error("Resolution reason is required");
  }
  return normalized;
}

function severityForFlag(flagType: string): "info" | "warning" | "critical" {
  if (["wrong_folder", "qc_revert", "correction"].includes(flagType)) return "warning";
  return "info";
}

export async function createIssueForFlag(
  tx: Prisma.TransactionClient,
  flag: FileFlag,
  options: { inferred?: boolean; historicalCompleteness?: string } = {}
) {
  const order = await tx.order.findUnique({
    where: { id: flag.orderId },
    select: { mainOrderId: true },
  });
  if (!order) return null;
  const context = getWorkflowFactContext();

  try {
    return await tx.issueOccurrence.create({
      data: {
        legacyFlagId: flag.id,
        issueType: flag.flagType,
        severity: severityForFlag(flag.flagType),
        status: "open",
        source: options.inferred ? "legacy_import" : context?.source ?? "system",
        sourceEventId: context?.eventId ?? null,
        workflowItemId: flag.workflowItemId,
        workflowItemKey: flag.workflowItemId,
        orderId: flag.orderId,
        orderKey: flag.orderId,
        mainOrderId: order.mainOrderId,
        mainOrderKey: order.mainOrderId,
        openedAt: flag.createdAt,
        correlationId: context?.correlationId ?? context?.eventId ?? null,
        details: flag.details,
        isInferred: options.inferred ?? false,
        historicalCompleteness: options.historicalCompleteness ?? "complete",
      },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      notePhase2IdempotencyConflict();
      return tx.issueOccurrence.findUnique({ where: { legacyFlagId: flag.id } });
    }
    throw error;
  }
}

export async function createFileFlagWithIssue(
  data: Prisma.FileFlagUncheckedCreateInput
): Promise<FileFlag> {
  return prisma.$transaction(async (tx) => {
    const flag = await tx.fileFlag.create({ data });
    await createIssueForFlag(tx, flag);
    return flag;
  });
}

export async function ensureIssueForFlag(flag: FileFlag): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await createIssueForFlag(tx, flag);
  });
}

export async function resolveIssuesForFlags(
  tx: Prisma.TransactionClient,
  flagIds: string[],
  reason: string
): Promise<void> {
  if (flagIds.length === 0) return;
  await tx.issueOccurrence.updateMany({
    where: {
      legacyFlagId: { in: flagIds },
      status: { in: ["open", "acknowledged"] },
    },
    data: {
      status: "resolved",
      resolvedAt: new Date(),
      resolutionReason: reason,
    },
  });
}

export async function transitionIssueOccurrence(input: {
  issueId: string;
  status: IssueStatus;
  reason?: string | null;
  actingUserId?: string | null;
  actingEmployeeId?: string | null;
  ownerUserId?: string | null;
  ownerEmployeeId?: string | null;
  correlationId?: string | null;
}) {
  const reason = validateIssueLifecycleTransition(input.status, input.reason);

  const existing = await prisma.issueOccurrence.findUnique({
    where: { id: input.issueId },
  });
  if (!existing) throw new Error("Issue occurrence not found");
  const correlationId = input.correlationId ?? randomUUID();
  return executeAuditedCommand({
    execute: (tx) =>
      tx.issueOccurrence.update({
        where: { id: input.issueId },
        data: {
          status: input.status,
          actingUserId: input.actingUserId ?? null,
          actingEmployeeId: input.actingEmployeeId ?? null,
          ownerUserId: input.ownerUserId,
          ownerEmployeeId: input.ownerEmployeeId,
          correlationId,
          resolutionReason: reason,
          resolvedAt: input.status === "resolved" ? new Date() : null,
          ignoredAt: input.status === "ignored" ? new Date() : null,
        },
      }),
    audit: (updated) => ({
      eventType: "issue." + input.status,
      entityType: "IssueOccurrence",
      entityId: input.issueId,
      orderId: existing.orderId,
      mainOrderId: existing.mainOrderId,
      workflowItemId: existing.workflowItemId,
      actorUserId: input.actingUserId ?? null,
      actorEmployeeId: input.actingEmployeeId ?? null,
      source: "issue.lifecycle",
      correlationId,
      requestId: correlationId,
      reason,
      previousStatus: existing.status,
      newStatus: updated.status,
      previousState: {
        status: existing.status,
        ownerUserId: existing.ownerUserId,
        ownerEmployeeId: existing.ownerEmployeeId,
      },
      newState: {
        status: updated.status,
        ownerUserId: updated.ownerUserId,
        ownerEmployeeId: updated.ownerEmployeeId,
      },
    }),
  });
}
