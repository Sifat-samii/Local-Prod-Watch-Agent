import { prisma } from "./db";

const counters = {
  idempotencyConflicts: 0,
  auditWriteFailures: 0,
};

export function notePhase2IdempotencyConflict(): void {
  counters.idempotencyConflicts++;
}

export function noteAuditWriteFailure(): void {
  counters.auditWriteFailures++;
}

export function getPhase2ProcessCounters() {
  return { ...counters };
}

export async function getHistoricalFactCompleteness() {
  const [
    coverage,
    inferredTransitions,
    inferredAttempts,
    inferredIssues,
    failedReconciliationRuns,
  ] = await Promise.all([
    prisma.historicalFactCoverage.findUnique({ where: { id: "phase2" } }),
    prisma.workflowTransitionEvent.count({ where: { isInferred: true } }),
    prisma.qualityReviewAttempt.count({ where: { isInferred: true } }),
    prisma.issueOccurrence.count({ where: { isInferred: true } }),
    prisma.reconciliationRun.count({ where: { status: { in: ["failed", "partial"] } } }),
  ]);

  return {
    transitionCoverageStartedAt: coverage?.transitionCoverageStartedAt ?? null,
    qualityAttemptCoverageStartedAt: coverage?.qualityAttemptCoverageStartedAt ?? null,
    inferredTransitions,
    inferredAttempts,
    inferredIssues,
    failedReconciliationRuns,
    ...getPhase2ProcessCounters(),
  };
}
