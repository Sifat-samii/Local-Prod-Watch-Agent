import type { AuditEvent, Prisma } from "@prisma/client";
import { prisma } from "./db";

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
};

export type RecordAuditEventOptions = {
  throwOnError?: boolean;
};

function serializeMetadata(metadata: AuditMetadata | null | undefined): string | null {
  if (metadata == null) return null;
  if (typeof metadata === "string") return metadata;
  return JSON.stringify(metadata);
}

export async function recordAuditEvent(
  input: RecordAuditEventInput,
  options: RecordAuditEventOptions = {}
): Promise<AuditEvent | null> {
  const data: Prisma.AuditEventUncheckedCreateInput = {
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
  };

  try {
    return await prisma.auditEvent.create({ data });
  } catch (error) {
    if (options.throwOnError) throw error;
    console.error("Failed to record audit event", error);
    return null;
  }
}
