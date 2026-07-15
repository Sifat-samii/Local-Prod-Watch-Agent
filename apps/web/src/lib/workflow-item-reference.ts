import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { executeAuditedCommand } from "./audit-event";
import { prisma } from "./db";
import { publishWorkflowActivity } from "./publish-workflow-activity";
import { recalculateOrderStatus } from "./workflow-reset";

export type SetReferenceUpdate = {
  id: string;
  isReference: boolean;
};

export type SetReferenceResult = {
  orderId: string;
  totalImageCount: number;
  referenceCount: number;
  updatedCount: number;
};

/**
 * Mark / unmark workflow items as reference files.
 * Reference files are excluded from Order.totalImageCount (production denominator).
 */
export async function setWorkflowItemsReference(input: {
  orderId: string;
  updates: SetReferenceUpdate[];
  actorUserId: string;
  actorName: string;
  requestId?: string;
  reason?: string | null;
}): Promise<SetReferenceResult> {
  const requestId = input.requestId ?? randomUUID();
  const updates = dedupeUpdates(input.updates);
  if (updates.length === 0) {
    throw new Error("No reference updates provided");
  }

  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
    select: {
      id: true,
      mainOrderId: true,
      totalImageCount: true,
      workflowItems: { select: { id: true, isReference: true } },
    },
  });
  if (!order) {
    throw new Error("Order not found");
  }

  const byId = new Map(order.workflowItems.map((item) => [item.id, item]));
  for (const update of updates) {
    if (!byId.has(update.id)) {
      throw new Error(`Workflow item ${update.id} does not belong to this order`);
    }
  }

  let delta = 0;
  const changed: Array<{ id: string; previous: boolean; next: boolean }> = [];
  for (const update of updates) {
    const current = byId.get(update.id)!;
    if (current.isReference === update.isReference) continue;
    changed.push({ id: update.id, previous: current.isReference, next: update.isReference });
    // Reference removes from production count; unmark restores.
    delta += update.isReference ? -1 : 1;
  }

  if (changed.length === 0) {
    const referenceCount = order.workflowItems.filter((item) => item.isReference).length;
    return {
      orderId: order.id,
      totalImageCount: order.totalImageCount,
      referenceCount,
      updatedCount: 0,
    };
  }

  const nextTotal = Math.max(0, order.totalImageCount + delta);

  await executeAuditedCommand({
    execute: async (tx) => {
      for (const change of changed) {
        await tx.workflowItem.update({
          where: { id: change.id },
          data: { isReference: change.next } satisfies Prisma.WorkflowItemUpdateInput,
        });
      }
      await tx.order.update({
        where: { id: order.id },
        data: { totalImageCount: nextTotal },
      });
    },
    audit: () => ({
      eventType: "workflow_item.reference_updated",
      entityType: "Order",
      entityId: order.id,
      orderId: order.id,
      mainOrderId: order.mainOrderId,
      actorUserId: input.actorUserId,
      actorName: input.actorName,
      source: "api.orders.set_reference",
      correlationId: requestId,
      requestId,
      reason: input.reason ?? null,
      previousState: {
        totalImageCount: order.totalImageCount,
        items: changed.map((c) => ({ id: c.id, isReference: c.previous })),
      },
      newState: {
        totalImageCount: nextTotal,
        items: changed.map((c) => ({ id: c.id, isReference: c.next })),
      },
    }),
  });

  await recalculateOrderStatus(order.id);
  await publishWorkflowActivity(order.id, "instant");

  const refreshed = await prisma.workflowItem.count({
    where: { orderId: order.id, isReference: true },
  });

  return {
    orderId: order.id,
    totalImageCount: nextTotal,
    referenceCount: refreshed,
    updatedCount: changed.length,
  };
}

function dedupeUpdates(updates: SetReferenceUpdate[]): SetReferenceUpdate[] {
  const map = new Map<string, boolean>();
  for (const update of updates) {
    if (typeof update.id !== "string" || !update.id.trim()) continue;
    if (typeof update.isReference !== "boolean") continue;
    map.set(update.id, update.isReference);
  }
  return [...map.entries()].map(([id, isReference]) => ({ id, isReference }));
}
