import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import type { ShiftWindow } from "../shift-window";
import type {
  IssueOperationsFilters,
  IssueOperationsResponse,
  IssueOperationsRow,
  OperationsOption,
} from "./contracts";

function ageCutoff(age: string, now: Date): Date | null {
  const hours =
    age === "over_4h"
      ? 4
      : age === "over_24h"
        ? 24
        : age === "over_72h"
          ? 72
          : null;
  return hours == null ? null : new Date(now.getTime() - hours * 3_600_000);
}

function issueWhere(
  filters: IssueOperationsFilters,
  window: ShiftWindow | null,
  now: Date
): Prisma.IssueOccurrenceWhereInput {
  const cutoff = ageCutoff(filters.age, now);
  return {
    ...(filters.status === "legacy"
      ? {
          OR: [
            { isInferred: true },
            { historicalCompleteness: "legacy_unknown" },
          ],
        }
      : filters.status !== "all"
        ? { status: filters.status }
        : {}),
    ...(filters.severity ? { severity: filters.severity } : {}),
    ...(filters.type ? { issueType: filters.type } : {}),
    ...(filters.orderId ? { orderId: filters.orderId } : {}),
    ...(filters.client
      ? {
          order: {
            is: { clientName: { equals: filters.client, mode: "insensitive" } },
          },
        }
      : {}),
    ...(filters.owner
      ? {
          OR: [
            { ownerUserId: filters.owner },
            { ownerEmployeeId: filters.owner },
            { ownerUser: { is: { username: { equals: filters.owner, mode: "insensitive" } } } },
            { ownerEmployee: { is: { name: { equals: filters.owner, mode: "insensitive" } } } },
          ],
        }
      : {}),
    ...(cutoff ? { openedAt: { lte: cutoff } } : {}),
    ...(window
      ? {
          AND: [
            { openedAt: { gte: window.windowStart, lt: window.windowEnd } },
          ],
        }
      : {}),
  };
}

function issueOrderBy(
  filters: IssueOperationsFilters
): Prisma.IssueOccurrenceOrderByWithRelationInput[] {
  if (filters.sort === "status_asc") return [{ status: "asc" }, { openedAt: "desc" }, { id: "desc" }];
  if (filters.sort === "severity_desc") {
    // Current domain strings sort critical first with ascending lexical order.
    return [{ severity: "asc" }, { openedAt: "desc" }, { id: "desc" }];
  }
  return [{ openedAt: "desc" }, { id: "desc" }];
}

function option(value: string | null, label?: string | null): OperationsOption | null {
  return value ? { value, label: label || value } : null;
}

export async function listIssueOperations(
  filters: IssueOperationsFilters,
  window: ShiftWindow | null,
  now = new Date(),
  options: { includeOptions?: boolean } = {}
): Promise<IssueOperationsResponse> {
  const where = issueWhere(filters, window, now);
  const [rows, total, grouped, optionData] =
    await Promise.all([
      prisma.issueOccurrence.findMany({
        where,
        orderBy: issueOrderBy(filters),
        take: filters.pageSize + 1,
        ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
        include: {
          order: {
            select: {
              id: true,
              folderName: true,
              clientName: true,
              mainOrder: { select: { id: true, mainFolderName: true } },
            },
          },
          workflowItem: {
            select: {
              id: true,
              rawFileName: true,
              completedFileName: true,
              finalQcFileName: true,
            },
          },
          ownerUser: { select: { id: true, username: true } },
          ownerEmployee: { select: { employeeId: true, name: true } },
        },
      }),
      prisma.issueOccurrence.count({ where }),
      prisma.issueOccurrence.groupBy({
        by: ["status"],
        where: {
          ...(window ? { openedAt: { gte: window.windowStart, lt: window.windowEnd } } : {}),
        },
        _count: { _all: true },
      }),
      options.includeOptions === false
        ? Promise.resolve(null)
        : Promise.all([
            prisma.order.findMany({
              where: { clientName: { not: null } },
              select: { clientName: true },
              distinct: ["clientName"],
              orderBy: { clientName: "asc" },
            }),
            prisma.issueOccurrence.findMany({
              select: { issueType: true },
              distinct: ["issueType"],
              orderBy: { issueType: "asc" },
            }),
            prisma.user.findMany({
              where: { issueOccurrencesOwned: { some: {} } },
              select: { id: true, username: true },
              orderBy: { username: "asc" },
            }),
            prisma.employee.findMany({
              where: { issueOccurrencesOwned: { some: {} } },
              select: { employeeId: true, name: true },
              orderBy: { name: "asc" },
            }),
          ]),
    ]);
  const [clients, types, ownerUsers, ownerEmployees] = optionData ?? [[], [], [], []];

  const hasMore = rows.length > filters.pageSize;
  const visible = hasMore ? rows.slice(0, filters.pageSize) : rows;

  return {
    rows: visible.map(
      (row): IssueOperationsRow => ({
        id: row.id,
        issueType: row.issueType,
        severity: row.severity,
        status: row.status,
        source: row.source,
        details: row.details,
        clientName: row.order?.clientName ?? null,
        mainOrderId: row.order?.mainOrder?.id ?? row.mainOrderId,
        mainOrderName: row.order?.mainOrder?.mainFolderName ?? null,
        orderId: row.order?.id ?? row.orderId,
        orderName: row.order?.folderName ?? null,
        workflowItemId: row.workflowItem?.id ?? row.workflowItemId,
        fileName:
          row.workflowItem?.finalQcFileName ??
          row.workflowItem?.completedFileName ??
          row.workflowItem?.rawFileName ??
          null,
        openedAt: row.openedAt.toISOString(),
        ageHours: Math.max(
          0,
          Math.round(((now.getTime() - row.openedAt.getTime()) / 3_600_000) * 10) / 10
        ),
        owner:
          row.ownerEmployee?.name ??
          row.ownerUser?.username ??
          row.ownerEmployeeId ??
          row.ownerUserId ??
          null,
        resolutionAt: (row.resolvedAt ?? row.ignoredAt)?.toISOString() ?? null,
        resolutionReason: row.resolutionReason,
        correlationId: row.correlationId,
        isLegacy: row.isInferred || row.historicalCompleteness === "legacy_unknown",
      })
    ),
    page: {
      nextCursor: hasMore ? visible.at(-1)?.id ?? null : null,
      hasMore,
      pageSize: filters.pageSize,
      total,
    },
    filters,
    summary: Object.fromEntries(grouped.map((row) => [row.status, row._count._all])),
    ...(optionData ? { options: {
      clients: clients.flatMap((row) => option(row.clientName) ?? []),
      types: types.flatMap((row) => option(row.issueType) ?? []),
      owners: [
        ...ownerUsers.map((row) => ({ value: row.id, label: row.username })),
        ...ownerEmployees.map((row) => ({ value: row.employeeId, label: row.name })),
      ],
    } } : {}),
    generatedAt: now.toISOString(),
  };
}
