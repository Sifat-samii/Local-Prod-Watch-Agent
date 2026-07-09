import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { recordAuditEvent } from "@/lib/audit-event";

describe("recordAuditEvent", () => {
  const auditIds: string[] = [];

  afterEach(async () => {
    if (auditIds.length > 0) {
      await prisma.auditEvent.deleteMany({ where: { id: { in: auditIds.splice(0) } } });
    }
  });

  it("records append-only operational history with serialized metadata", async () => {
    const audit = await recordAuditEvent(
      {
        eventType: "test.audit_event",
        entityType: "TestEntity",
        entityId: "entity-1",
        source: "unit-test",
        previousStatus: "old",
        newStatus: "new",
        correlationId: "corr-1",
        metadata: { ok: true, count: 2 },
      },
      { throwOnError: true }
    );
    expect(audit).toBeTruthy();
    auditIds.push(audit!.id);

    const stored = await prisma.auditEvent.findUnique({ where: { id: audit!.id } });
    expect(stored?.eventType).toBe("test.audit_event");
    expect(stored?.entityType).toBe("TestEntity");
    expect(stored?.previousStatus).toBe("old");
    expect(stored?.newStatus).toBe("new");
    expect(stored?.correlationId).toBe("corr-1");
    expect(JSON.parse(stored?.metadata ?? "{}")).toEqual({ ok: true, count: 2 });
  });
});
