import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { recordAuditEventInTransaction } from "@/lib/audit-event";

describe("recordAuditEvent", () => {
  it("records append-only operational history with serialized metadata", async () => {
    const rollback = new Error("ROLLBACK_TEST");
    await expect(
      prisma.$transaction(async (tx) => {
        const audit = await recordAuditEventInTransaction(tx, {
          eventType: "test.audit_event",
          entityType: "TestEntity",
          entityId: "entity-1",
          source: "unit-test",
          previousStatus: "old",
          newStatus: "new",
          correlationId: "corr-1",
          metadata: { ok: true, count: 2 },
        });
        const stored = await tx.auditEvent.findUnique({ where: { id: audit.id } });
        expect(stored?.eventType).toBe("test.audit_event");
        expect(stored?.entityType).toBe("TestEntity");
        expect(stored?.previousStatus).toBe("old");
        expect(stored?.newStatus).toBe("new");
        expect(stored?.correlationId).toBe("corr-1");
        expect(JSON.parse(stored?.metadata ?? "{}")).toEqual({ ok: true, count: 2 });
        throw rollback;
      })
    ).rejects.toBe(rollback);
  });
});
