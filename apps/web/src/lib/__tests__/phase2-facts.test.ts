import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import {
  executeAuditedCommand,
  executeAuditedCommandInTransaction,
} from "@/lib/audit-event";
import { validateIssueLifecycleTransition } from "@/lib/issue-lifecycle";
import { recordWorkflowTransitionFact } from "@/lib/phase2-facts";
import { runTrackedReconciliation } from "@/lib/reconciliation-history";

function duplicateError() {
  return new Prisma.PrismaClientKnownRequestError("duplicate", {
    code: "P2002",
    clientVersion: "test",
  });
}

function factTx(options: { duplicateTransition?: boolean; latestAttempt?: number } = {}) {
  const transitions: Array<Record<string, unknown>> = [];
  const attempts: Array<Record<string, unknown>> = [];
  const transitionKeys = new Set<string>();
  const tx = {
    order: {
      findUnique: vi.fn().mockResolvedValue({ mainOrderId: "main-1" }),
    },
    workflowTransitionEvent: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const key = String(data.idempotencyKey);
        if (options.duplicateTransition || transitionKeys.has(key)) throw duplicateError();
        transitionKeys.add(key);
        transitions.push(data);
        return { id: "transition-1", ...data };
      }),
      findUnique: vi.fn().mockResolvedValue({ id: "transition-existing" }),
    },
    qualityReviewAttempt: {
      findFirst: vi
        .fn()
        .mockResolvedValue(
          options.latestAttempt == null ? null : { attemptNumber: options.latestAttempt }
        ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        attempts.push(data);
        return { id: "attempt-1", ...data };
      }),
    },
  } as unknown as Prisma.TransactionClient;
  return { tx, transitions, attempts };
}

describe("Phase 2 workflow facts", () => {
  it("records one idempotent transition and QC1 rejection attempt", async () => {
    const { tx, transitions, attempts } = factTx();
    const input = {
      item: {
        id: "item-1",
        orderId: "order-1",
        status: "qc_in_progress",
        qcName: "QC One (101)",
        qcInProgressAt: new Date("2026-07-13T01:00:00Z"),
      },
      nextStatus: "need_correction",
      attemptNumber: 2,
      correctionLogId: "correction-2",
      context: {
        source: "file_event" as const,
        eventId: "agent-event-1",
        correlationId: "agent-event-1",
        occurredAt: new Date("2026-07-13T01:05:00Z"),
      },
    };

    await recordWorkflowTransitionFact(tx, input);
    await recordWorkflowTransitionFact(tx, input);

    expect(transitions).toHaveLength(1);
    expect(transitions[0]).toMatchObject({
      previousStatus: "qc_in_progress",
      nextStatus: "need_correction",
      source: "file_event",
      eventId: "agent-event-1",
      outcome: "rejected",
    });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({
      stage: "qc1",
      attemptNumber: 2,
      outcome: "rejected",
      correctionLogId: "correction-2",
    });
  });

  it("increments the next proven attempt and records only supported outcomes", async () => {
    const { tx, attempts } = factTx({ latestAttempt: 2 });
    await recordWorkflowTransitionFact(tx, {
      item: {
        id: "item-2",
        orderId: "order-1",
        status: "qc_in_progress",
        qcName: "QC Two",
        inQcAt: new Date("2026-07-13T02:00:00Z"),
      },
      nextStatus: "completed",
      context: {
        source: "reconciliation",
        reconciliationRunId: "run-1",
        correlationId: "reconcile-1",
        occurredAt: new Date("2026-07-13T02:10:00Z"),
      },
    });
    expect(attempts[0]).toMatchObject({
      stage: "qc1",
      attemptNumber: 3,
      outcome: "approved",
      source: "reconciliation",
    });
  });

  it("does not create an attempt for a production-only transition", async () => {
    const { tx, attempts } = factTx();
    await recordWorkflowTransitionFact(tx, {
      item: { id: "item-3", orderId: "order-1", status: "not_started" },
      nextStatus: "in_progress",
      context: { source: "file_event", eventId: "agent-event-3" },
    });
    expect(attempts).toHaveLength(0);
  });
});

describe("Phase 2 lifecycle and reconciliation contracts", () => {
  it("requires a reason to resolve or ignore an issue", () => {
    expect(() => validateIssueLifecycleTransition("resolved")).toThrow(
      "Resolution reason is required"
    );
    expect(validateIssueLifecycleTransition("ignored", "duplicate marker")).toBe(
      "duplicate marker"
    );
    expect(validateIssueLifecycleTransition("acknowledged")).toBeNull();
  });

  it("rejects manual reconciliation without a reason before any operation", async () => {
    const operation = vi.fn();
    await expect(
      runTrackedReconciliation({
        orderIds: [],
        scope: "all_orders",
        source: "manual",
        operation,
      })
    ).rejects.toThrow("A reason is required for manual reconciliation");
    expect(operation).not.toHaveBeenCalled();
  });
});

describe("Phase 2 audit guarantees", () => {
  it("commits the command and required audit in the same transaction", async () => {
    const rollback = new Error("ROLLBACK_TEST");
    await expect(
      prisma.$transaction(async (tx) => {
        const entityId = "test-" + randomUUID();
        await executeAuditedCommandInTransaction(tx, {
          execute: () => Promise.resolve(entityId),
          audit: {
            eventType: "test.atomic_command",
            entityType: "TestEntity",
            entityId,
            source: "unit-test",
          },
        });
        expect(
          await tx.auditEvent.findFirst({
            where: { eventType: "test.atomic_command", entityId },
          })
        ).toBeTruthy();
        throw rollback;
      })
    ).rejects.toBe(rollback);
  });

  it("rolls back the primary mutation when the required audit write fails", async () => {
    const suffix = randomUUID();
    const nameKey = "audit-failure-" + suffix;
    await expect(
      executeAuditedCommand({
        execute: (tx) =>
          tx.client.create({
            data: { name: "Audit Failure " + suffix, nameKey },
          }),
        audit: (client) => ({
          eventType: "test.invalid_audit",
          entityType: "Client",
          entityId: client.id,
          source: "unit-test",
          result: "invalid" as "succeeded",
        }),
      })
    ).rejects.toBeTruthy();
    expect(await prisma.client.findUnique({ where: { nameKey } })).toBeNull();
  });

  it("database guards reject mutation of append-only facts", async () => {
    const rollback = new Error("ROLLBACK_TEST");
    await expect(
      prisma.$transaction(async (tx) => {
        const idempotencyKey = "test-immutable-" + randomUUID();
        const row = await tx.workflowTransitionEvent.create({
          data: {
            idempotencyKey,
            workflowItemKey: "deleted-item",
            orderKey: "deleted-order",
            previousStatus: "not_started",
            nextStatus: "in_progress",
            workflowStage: "production",
            source: "system",
            occurredAt: new Date(),
            processedAt: new Date(),
          },
        });
        await expect(
          tx.workflowTransitionEvent.update({
            where: { id: row.id },
            data: { reason: "mutated" },
          })
        ).rejects.toBeTruthy();
        throw rollback;
      })
    ).rejects.toBeTruthy();
  });
});
