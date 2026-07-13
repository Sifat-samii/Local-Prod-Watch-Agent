import { prisma } from "../db";

function iso(value: Date | null | undefined): string | null {
  return value?.toISOString() ?? null;
}

export async function getWorkflowOperationsTrace(workflowItemId: string) {
  const item = await prisma.workflowItem.findUnique({
    where: { id: workflowItemId },
    select: {
      id: true,
      orderId: true,
      baseName: true,
      rawFileName: true,
      completedFileName: true,
      finalQcFileName: true,
      status: true,
      hasFinalQc: true,
      designerName: true,
      qcName: true,
      imageCategory: true,
      targetEditMinutes: true,
      hasWrongFolderStatus: true,
      wrongFolderDetails: true,
      wrongFolderAt: true,
      inProgressAt: true,
      needQcAt: true,
      qcInProgressAt: true,
      completedAt: true,
      finalQcAt: true,
      finalQcCompletedAt: true,
      order: {
        select: {
          id: true,
          folderName: true,
          folderPath: true,
          clientName: true,
          orderCategoryName: true,
          imageCategory: true,
          isPriority: true,
          mainOrder: {
            select: { id: true, mainFolderName: true },
          },
          assignedDesigners: { select: { designerName: true } },
          assignedQcs: { select: { qcName: true } },
        },
      },
      fileInstances: {
        select: {
          id: true,
          fileName: true,
          relativePath: true,
          folderType: true,
          detectedAt: true,
        },
        orderBy: [{ detectedAt: "desc" }, { id: "desc" }],
        take: 20,
      },
      fileEvents: {
        select: {
          id: true,
          eventType: true,
          fileName: true,
          filePath: true,
          fromPath: true,
          toPath: true,
          occurredAt: true,
          metadata: true,
        },
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        take: 100,
      },
      correctionLogs: {
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        take: 50,
      },
      revertLogs: {
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        take: 50,
      },
      qc2RenameLogs: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
      },
    },
  });
  if (!item) return null;

  const [transitions, attempts, issues, reconciliationItems, arrangeRuns] =
    await Promise.all([
    prisma.workflowTransitionEvent.findMany({
      where: { workflowItemKey: workflowItemId },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: 100,
    }),
    prisma.qualityReviewAttempt.findMany({
      where: { workflowItemKey: workflowItemId },
      orderBy: [{ resolvedAt: "desc" }, { id: "desc" }],
      take: 50,
    }),
    prisma.issueOccurrence.findMany({
      where: { workflowItemKey: workflowItemId },
      orderBy: [{ openedAt: "desc" }, { id: "desc" }],
      take: 50,
    }),
    prisma.reconciliationRunItem.findMany({
      where: { workflowItemKey: workflowItemId },
      include: {
        reconciliationRun: {
          select: {
            id: true,
            scope: true,
            source: true,
            reason: true,
            status: true,
            startedAt: true,
            completedAt: true,
            correlationId: true,
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
    }),
    prisma.qc2ArrangeRun.findMany({
      where: { orderId: item.orderId },
      select: {
        id: true,
        mode: true,
        status: true,
        movedCount: true,
        skippedCount: true,
        failedCount: true,
        startedAt: true,
        completedAt: true,
      },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      take: 20,
    }),
  ]);

  const correlationIds = transitions.flatMap((row) =>
    row.correlationId ? [row.correlationId] : [],
  );
  const audits = await prisma.auditEvent.findMany({
    where: {
      OR: [
        { workflowItemId },
        { entityId: workflowItemId },
        ...(correlationIds.length > 0
          ? [{ correlationId: { in: correlationIds } }]
          : []),
      ],
    },
    select: {
      id: true,
      eventType: true,
      entityType: true,
      entityId: true,
      source: true,
      actorName: true,
      correlationId: true,
      reason: true,
      result: true,
      occurredAt: true,
    },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: 50,
  });

  const timeline = [
    ...transitions.map((row) => ({
      id: row.id,
      kind: "transition",
      label: row.previousStatus + " → " + row.nextStatus,
      occurredAt: row.occurredAt.toISOString(),
      source: row.source,
      correlationId: row.correlationId,
      detail: row.outcome ?? row.reason,
      inferred: row.isInferred,
    })),
    ...item.fileEvents.map((row) => ({
      id: row.id,
      kind: "file_event",
      label: row.eventType,
      occurredAt: row.occurredAt.toISOString(),
      source: "file_event",
      correlationId: null,
      detail: row.toPath ?? row.fromPath ?? row.filePath,
      inferred: false,
    })),
  ]
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 150);

  return {
    current: {
      id: item.id,
      fileName:
        item.finalQcFileName ?? item.completedFileName ?? item.rawFileName,
      baseName: item.baseName,
      status: item.status,
      hasFinalQc: item.hasFinalQc,
      designerName: item.designerName,
      qcName: item.qcName,
      imageCategory: item.imageCategory,
      targetEditMinutes: item.targetEditMinutes,
      isPriority: item.order.isPriority,
      wrongFolder: item.hasWrongFolderStatus
        ? {
            details: item.wrongFolderDetails,
            occurredAt: iso(item.wrongFolderAt),
          }
        : null,
      milestones: {
        inProgressAt: iso(item.inProgressAt),
        needQcAt: iso(item.needQcAt),
        qcInProgressAt: iso(item.qcInProgressAt),
        completedAt: iso(item.completedAt),
        finalQcAt: iso(item.finalQcAt),
        finalQcCompletedAt: iso(item.finalQcCompletedAt),
      },
      currentFolder: item.fileInstances[0]
        ? {
            relativePath: item.fileInstances[0].relativePath,
            folderType: item.fileInstances[0].folderType,
            detectedAt: item.fileInstances[0].detectedAt.toISOString(),
          }
        : null,
      order: {
        id: item.order.id,
        folderName: item.order.folderName,
        clientName: item.order.clientName,
        category: item.order.orderCategoryName ?? item.order.imageCategory,
        mainOrder: item.order.mainOrder,
      },
      assignments: {
        designers: item.order.assignedDesigners.map((row) => row.designerName),
        qcs: item.order.assignedQcs.map((row) => row.qcName),
      },
    },
    timeline,
    transitions: transitions.map((row) => ({
      ...row,
      occurredAt: row.occurredAt.toISOString(),
      receivedAt: iso(row.receivedAt),
      processedAt: row.processedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    })),
    attempts: attempts.map((row) => ({
      ...row,
      startedAt: iso(row.startedAt),
      resolvedAt: row.resolvedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    })),
    corrections: item.correctionLogs.map((row) => ({
      ...row,
      occurredAt: row.occurredAt.toISOString(),
      reclaimedAt: iso(row.reclaimedAt),
    })),
    reverts: item.revertLogs.map((row) => ({
      ...row,
      occurredAt: row.occurredAt.toISOString(),
      reclaimedAt: iso(row.reclaimedAt),
      reviewedAt: iso(row.reviewedAt),
    })),
    issues: issues.map((row) => ({
      ...row,
      openedAt: row.openedAt.toISOString(),
      resolvedAt: iso(row.resolvedAt),
      ignoredAt: iso(row.ignoredAt),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    fileEvents: item.fileEvents.map((row) => ({
      ...row,
      occurredAt: row.occurredAt.toISOString(),
    })),
    reconciliation: reconciliationItems.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      reconciliationRun: {
        ...row.reconciliationRun,
        startedAt: row.reconciliationRun.startedAt.toISOString(),
        completedAt: iso(row.reconciliationRun.completedAt),
      },
    })),
    qc2: {
      arrangeRuns: arrangeRuns.map((row) => ({
        ...row,
        startedAt: row.startedAt.toISOString(),
        completedAt: iso(row.completedAt),
      })),
      renameLogs: item.qc2RenameLogs.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    },
    audits: audits.map((row) => ({
      ...row,
      occurredAt: row.occurredAt.toISOString(),
    })),
    completeness: {
      transitionHistoryHasInferredRows: transitions.some((row) => row.isInferred),
      attemptHistoryHasInferredRows: attempts.some((row) => row.isInferred),
      truncated: {
        transitions: transitions.length === 100,
        fileEvents: item.fileEvents.length === 100,
      },
    },
    generatedAt: new Date().toISOString(),
  };
}
