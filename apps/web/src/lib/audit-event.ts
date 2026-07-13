import type { AuditEvent, Prisma } from "@prisma/client";
import { prisma } from "./db";
import { noteAuditWriteFailure } from "./phase2-observability";

type AuditMetadata = string | Record<string, unknown> | unknown[];

export type RecordAuditEventInput = {
  eventType: string;
  entityType: string;
  entityId: string;
  orderId?: string | null;
  mainOrderId?: string | null;
  workflowItemId?: string | null;
  actorUserId?: string | null;
  actorEmployeeId?: string | null;
  actorName?: string | null;
  source: string;
  previousStatus?: string | null;
  newStatus?: string | null;
  fromPath?: string | null;
  toPath?: string | null;
  fileName?: string | null;
  correlationId?: string | null;
  metadata?: AuditMetadata | null;
  occurredAt?: Date;
  idempotencyKey?: string | null;
  requestId?: string | null;
  reason?: string | null;
  result?: "succeeded" | "failed" | "rejected";
  previousState?: Prisma.InputJsonValue | typeof Prisma.JsonNull;
  newState?: Prisma.InputJsonValue | typeof Prisma.JsonNull;
  errorMessage?: string | null;
};

export type RecordAuditEventOptions = {
  throwOnError?: boolean;
};

function serializeMetadata(metadata: AuditMetadata | null | undefined): string | null {
  if (metadata == null) return null;
  if (typeof metadata === "string") return metadata;
  return JSON.stringify(metadata);
}

function buildAuditData(input: RecordAuditEventInput): Prisma.AuditEventUncheckedCreateInput {
  return {
    eventType: input.eventType,
    entityType: input.entityType,
    entityId: input.entityId,
    orderId: input.orderId ?? null,
    mainOrderId: input.mainOrderId ?? null,
    workflowItemId: input.workflowItemId ?? null,
    actorUserId: input.actorUserId ?? null,
    actorEmployeeId: input.actorEmployeeId ?? null,
    actorName: input.actorName ?? null,
    source: input.source,
    previousStatus: input.previousStatus ?? null,
    newStatus: input.newStatus ?? null,
    fromPath: input.fromPath ?? null,
    toPath: input.toPath ?? null,
    fileName: input.fileName ?? null,
    correlationId: input.correlationId ?? null,
    metadata: serializeMetadata(input.metadata),
    occurredAt: input.occurredAt ?? new Date(),
    idempotencyKey: input.idempotencyKey ?? null,
    requestId: input.requestId ?? null,
    reason: input.reason ?? null,
    result: input.result ?? "succeeded",
    previousState: input.previousState,
    newState: input.newState,
    errorMessage: input.errorMessage ?? null,
  };
}

export async function recordAuditEventInTransaction(
  tx: Prisma.TransactionClient,
  input: RecordAuditEventInput
): Promise<AuditEvent> {
  return tx.auditEvent.create({ data: buildAuditData(input) });
}

type AuditedCommandInput<T> = {
  audit: RecordAuditEventInput | ((result: T) => RecordAuditEventInput);
  execute: (tx: Prisma.TransactionClient) => Promise<T>;
};

export async function executeAuditedCommandInTransaction<T>(
  tx: Prisma.TransactionClient,
  input: AuditedCommandInput<T>
): Promise<T> {
  const result = await input.execute(tx);
  const audit = typeof input.audit === "function" ? input.audit(result) : input.audit;
  await recordAuditEventInTransaction(tx, audit);
  return result;
}

export async function executeAuditedCommand<T>(input: AuditedCommandInput<T>): Promise<T> {
  try {
    return await prisma.$transaction((tx) => executeAuditedCommandInTransaction(tx, input));
  } catch (error) {
    noteAuditWriteFailure();
    throw error;
  }
}

export async function recordAuditEvent(
  input: RecordAuditEventInput,
  options: RecordAuditEventOptions = {}
): Promise<AuditEvent | null> {
  try {
    return await prisma.auditEvent.create({ data: buildAuditData(input) });
  } catch (error) {
    noteAuditWriteFailure();
    if (options.throwOnError ?? true) throw error;
    console.error("Failed to record audit event", error);
    return null;
  }
}
