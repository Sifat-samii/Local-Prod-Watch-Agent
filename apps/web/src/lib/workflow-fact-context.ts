import { AsyncLocalStorage } from "node:async_hooks";

export type WorkflowFactSource =
  | "file_event"
  | "manual_action"
  | "reconciliation"
  | "qc2"
  | "system"
  | "backfill";

export type WorkflowFactContext = {
  source: WorkflowFactSource;
  eventId?: string | null;
  correlationId?: string | null;
  reconciliationRunId?: string | null;
  actorUserId?: string | null;
  actorEmployeeId?: string | null;
  actorName?: string | null;
  occurredAt?: Date;
  receivedAt?: Date | null;
  processedAt?: Date;
  reason?: string | null;
  isInferred?: boolean;
};

const workflowFactContext = new AsyncLocalStorage<WorkflowFactContext>();

export function getWorkflowFactContext(): WorkflowFactContext | undefined {
  return workflowFactContext.getStore();
}

export function withWorkflowFactContext<T>(
  context: WorkflowFactContext,
  operation: () => Promise<T>
): Promise<T> {
  return workflowFactContext.run(context, operation);
}
