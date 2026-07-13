import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");
const batchArg = process.argv.find((arg) => arg.startsWith("--batch-size="));
const batchSize = Math.max(1, Number(batchArg?.split("=")[1] ?? 250));

async function expectedCounts() {
  const [
    inProgress,
    needQc,
    qcInProgress,
    completed,
    qc2Completed,
    correctionAttempts,
    qc1Approvals,
    legacyFlags,
  ] = await Promise.all([
    prisma.workflowItem.count({ where: { inProgressAt: { not: null } } }),
    prisma.workflowItem.count({ where: { needQcAt: { not: null } } }),
    prisma.workflowItem.count({ where: { qcInProgressAt: { not: null } } }),
    prisma.workflowItem.count({ where: { completedAt: { not: null } } }),
    prisma.workflowItem.count({
      where: { status: "final_qc_completed", finalQcCompletedAt: { not: null } },
    }),
    prisma.correctionLog.count(),
    prisma.workflowItem.count({
      where: {
        completedAt: { not: null },
        OR: [{ qcInProgressAt: { not: null } }, { inQcAt: { not: null } }],
      },
    }),
    prisma.fileFlag.count(),
  ]);
  return {
    transitions: {
      inProgress,
      needQc,
      qcInProgress,
      completed,
      qc2Completed,
      maximumExpected: inProgress + needQc + qcInProgress + completed + qc2Completed,
    },
    attempts: {
      provenQc1Rejections: correctionAttempts,
      inferredQc1Approvals: qc1Approvals,
      inferredQc2Approvals: qc2Completed,
      maximumExpected: correctionAttempts + qc1Approvals + qc2Completed,
    },
    legacyIssues: legacyFlags,
  };
}

type ItemRow = Awaited<ReturnType<typeof loadItems>>[number];

async function loadItems(cursor?: string) {
  return prisma.workflowItem.findMany({
    take: batchSize,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    orderBy: { id: "asc" },
    include: {
      order: { select: { mainOrderId: true } },
      correctionLogs: { orderBy: { correctionNumber: "asc" } },
    },
  });
}

function transitionRows(item: ItemRow) {
  const common = {
    workflowItemId: item.id,
    workflowItemKey: item.id,
    orderId: item.orderId,
    orderKey: item.orderId,
    mainOrderId: item.order.mainOrderId,
    mainOrderKey: item.order.mainOrderId,
    actorName: null,
    source: "backfill",
    receivedAt: null,
    processedAt: new Date(),
    reason: "Reconstructed from durable workflow milestone timestamps",
    isInferred: true,
  };
  const rows = [];
  if (item.inProgressAt) {
    rows.push({
      ...common,
      idempotencyKey: "backfill:transition:" + item.id + ":in_progress",
      previousStatus: "not_started",
      nextStatus: "in_progress",
      workflowStage: "production",
      occurredAt: item.inProgressAt,
    });
  }
  if (item.needQcAt) {
    rows.push({
      ...common,
      idempotencyKey: "backfill:transition:" + item.id + ":need_qc",
      previousStatus: "in_progress",
      nextStatus: "need_qc",
      workflowStage: "qc1",
      occurredAt: item.needQcAt,
    });
  }
  if (item.qcInProgressAt) {
    rows.push({
      ...common,
      idempotencyKey: "backfill:transition:" + item.id + ":qc_in_progress",
      previousStatus: "need_qc",
      nextStatus: "qc_in_progress",
      workflowStage: "qc1",
      occurredAt: item.qcInProgressAt,
    });
  }
  if (item.completedAt) {
    rows.push({
      ...common,
      idempotencyKey: "backfill:transition:" + item.id + ":completed",
      previousStatus: "qc_in_progress",
      nextStatus: "completed",
      workflowStage: "qc1",
      outcome: "approved",
      occurredAt: item.completedAt,
    });
  }
  if (item.status === "final_qc_completed" && item.finalQcCompletedAt) {
    rows.push({
      ...common,
      idempotencyKey: "backfill:transition:" + item.id + ":final_qc_completed",
      previousStatus: "completed",
      nextStatus: "final_qc_completed",
      workflowStage: "qc2",
      outcome: "approved",
      occurredAt: item.finalQcCompletedAt,
    });
  }
  return rows;
}

function attemptRows(item: ItemRow) {
  const common = {
    workflowItemId: item.id,
    workflowItemKey: item.id,
    orderId: item.orderId,
    orderKey: item.orderId,
    mainOrderId: item.order.mainOrderId,
    mainOrderKey: item.order.mainOrderId,
    source: "backfill",
    isInferred: true,
    reason: "Historical attempt sequence is incomplete; outcome reconstructed from durable evidence",
  };
  const rows: Prisma.QualityReviewAttemptCreateManyInput[] = item.correctionLogs.map((log) => ({
    ...common,
    idempotencyKey: "backfill:attempt:qc1:rejected:" + log.id,
    stage: "qc1",
    attemptNumber: log.correctionNumber,
    reviewerName: log.qcName,
    startedAt: null,
    resolvedAt: log.occurredAt,
    outcome: "rejected",
    correctionLogId: log.id,
    correctionLogKey: log.id,
  }));
  if (item.completedAt && (item.qcInProgressAt || item.inQcAt)) {
    rows.push({
      ...common,
      idempotencyKey: "backfill:attempt:qc1:approved:" + item.id,
      stage: "qc1",
      attemptNumber: item.correctionLogs.length + 1,
      reviewerName: item.qcName,
      startedAt: item.qcInProgressAt ?? item.inQcAt,
      resolvedAt: item.completedAt,
      outcome: "approved",
      correctionLogId: null,
      correctionLogKey: null,
    });
  }
  if (item.status === "final_qc_completed" && item.finalQcCompletedAt) {
    rows.push({
      ...common,
      idempotencyKey: "backfill:attempt:qc2:approved:" + item.id,
      stage: "qc2",
      attemptNumber: 1,
      reviewerName: null,
      startedAt: item.finalQcAt,
      resolvedAt: item.finalQcCompletedAt,
      outcome: "approved",
      correctionLogId: null,
      correctionLogKey: null,
    });
  }
  return rows;
}

async function backfillItems() {
  let cursor: string | undefined;
  let transitions = 0;
  let attempts = 0;
  for (;;) {
    const items = await loadItems(cursor);
    if (items.length === 0) break;
    const transitionData = items.flatMap(transitionRows);
    const attemptData = items.flatMap(attemptRows);
    const [transitionResult, attemptResult] = await prisma.$transaction([
      prisma.workflowTransitionEvent.createMany({
        data: transitionData,
        skipDuplicates: true,
      }),
      prisma.qualityReviewAttempt.createMany({
        data: attemptData,
        skipDuplicates: true,
      }),
    ]);
    transitions += transitionResult.count;
    attempts += attemptResult.count;
    cursor = items.at(-1)!.id;
  }
  return { transitions, attempts };
}

async function backfillIssues() {
  let cursor: string | undefined;
  let inserted = 0;
  for (;;) {
    const flags = await prisma.fileFlag.findMany({
      take: batchSize,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: { id: "asc" },
      include: { order: { select: { mainOrderId: true } } },
    });
    if (flags.length === 0) break;
    const result = await prisma.issueOccurrence.createMany({
      data: flags.map((flag) => ({
        legacyFlagId: flag.id,
        issueType: flag.flagType,
        severity: ["wrong_folder", "qc_revert", "correction"].includes(flag.flagType)
          ? "warning"
          : "info",
        status: "open",
        source: "legacy_import",
        workflowItemId: flag.workflowItemId,
        workflowItemKey: flag.workflowItemId,
        orderId: flag.orderId,
        orderKey: flag.orderId,
        mainOrderId: flag.order.mainOrderId,
        mainOrderKey: flag.order.mainOrderId,
        openedAt: flag.createdAt,
        details: flag.details,
        isInferred: true,
        historicalCompleteness: "legacy_unknown",
      })),
      skipDuplicates: true,
    });
    inserted += result.count;
    cursor = flags.at(-1)!.id;
  }
  return inserted;
}

async function main() {
  const expected = await expectedCounts();
  console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", batchSize, expected }, null, 2));
  if (!apply) return;
  const facts = await backfillItems();
  const issues = await backfillIssues();
  console.log(JSON.stringify({ applied: { ...facts, issues } }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
