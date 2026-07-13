import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import type {
  OperationsOption,
  WorkflowOperationsFilters,
  WorkflowOperationsResponse,
  WorkflowOperationsRow,
} from "./contracts";
import { decodeOperationsCursor, encodeOperationsCursor } from "./cursor";

const activityExpression = Prisma.sql`GREATEST(
  COALESCE(w."finalQcCompletedAt", '-infinity'::timestamptz),
  COALESCE(w."finalQcAt", '-infinity'::timestamptz),
  COALESCE(w."completedAt", '-infinity'::timestamptz),
  COALESCE(w."qcInProgressAt", '-infinity'::timestamptz),
  COALESCE(w."needQcAt", '-infinity'::timestamptz),
  COALESCE(w."inProgressAt", '-infinity'::timestamptz),
  o."registeredAt"
)`;

type WorkflowQueryRow = {
  id: string;
  order_id: string;
  main_order_id: string | null;
  client_name: string | null;
  main_order_name: string;
  order_name: string;
  category: string | null;
  file_name: string;
  base_name: string;
  status: string;
  designer_name: string | null;
  qc_name: string | null;
  is_priority: boolean;
  has_final_qc: boolean;
  has_wrong_folder_status: boolean;
  issue_count: number;
  issue_statuses: string[] | null;
  current_folder: string | null;
  current_folder_type: string | null;
  last_activity_at: Date;
  sort_key: Date | string;
};

function contains(value: string): string {
  return `%${value.replace(/[%_]/g, "\\$&")}%`;
}

function workflowWhere(filters: WorkflowOperationsFilters): Prisma.Sql {
  const clauses: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (filters.search) {
    const search = contains(filters.search);
    clauses.push(Prisma.sql`(
      w."rawFileName" ILIKE ${search}
      OR w."baseName" ILIKE ${search}
      OR o."folderName" ILIKE ${search}
      OR COALESCE(o."clientName", '') ILIKE ${search}
      OR COALESCE(mo."mainFolderName", '') ILIKE ${search}
    )`);
  }
  if (filters.client) {
    clauses.push(Prisma.sql`LOWER(COALESCE(o."clientName", '')) = LOWER(${filters.client})`);
  }
  if (filters.mainOrderId) {
    clauses.push(Prisma.sql`o."mainOrderId" = ${filters.mainOrderId}`);
  }
  if (filters.orderId) clauses.push(Prisma.sql`o.id = ${filters.orderId}`);
  if (filters.category) {
    clauses.push(
      Prisma.sql`LOWER(COALESCE(o."orderCategoryName", o."imageCategory", '')) = LOWER(${filters.category})`
    );
  }
  if (filters.status && filters.status !== "all") {
    if (filters.status === "wrong_folder") {
      clauses.push(Prisma.sql`w."hasWrongFolderStatus" = TRUE`);
    } else if (filters.status === "final_qc") {
      clauses.push(Prisma.sql`w."hasFinalQc" = TRUE AND w.status <> 'final_qc_completed'`);
    } else {
      clauses.push(Prisma.sql`w.status = ${filters.status}`);
    }
  } else {
    clauses.push(
      Prisma.sql`w.status NOT IN ('completed', 'final_qc', 'final_qc_completed')`
    );
  }
  if (filters.designer) {
    clauses.push(Prisma.sql`LOWER(COALESCE(w."designerName", '')) = LOWER(${filters.designer})`);
  }
  if (filters.qc) {
    clauses.push(Prisma.sql`LOWER(COALESCE(w."qcName", '')) = LOWER(${filters.qc})`);
  }
  if (filters.priority !== "all") {
    clauses.push(Prisma.sql`o."isPriority" = ${filters.priority === "true"}`);
  }
  if (filters.issueStatus) {
    if (filters.issueStatus === "legacy") {
      clauses.push(Prisma.sql`EXISTS (
        SELECT 1 FROM "IssueOccurrence" io
        WHERE io."workflowItemId" = w.id
          AND (io."isInferred" = TRUE OR io."historicalCompleteness" = 'legacy_unknown')
      )`);
    } else {
      clauses.push(Prisma.sql`EXISTS (
        SELECT 1 FROM "IssueOccurrence" io
        WHERE io."workflowItemId" = w.id AND io.status = ${filters.issueStatus}
      )`);
    }
  }
  if (filters.filename) {
    clauses.push(Prisma.sql`w."rawFileName" ILIKE ${contains(filters.filename)}`);
  }
  return Prisma.sql`${Prisma.join(clauses, " AND ")}`;
}

function sortParts(filters: WorkflowOperationsFilters): {
  sortKey: Prisma.Sql;
  orderBy: Prisma.Sql;
  cursor: Prisma.Sql;
} {
  const decoded = decodeOperationsCursor(filters.cursor, filters.sort);
  if (filters.sort === "filename_asc") {
    const expression = Prisma.sql`LOWER(w."rawFileName")`;
    return {
      sortKey: expression,
      orderBy: Prisma.sql`${expression} ASC, w.id ASC`,
      cursor: decoded
        ? Prisma.sql`AND (${expression} > ${decoded.key} OR (${expression} = ${decoded.key} AND w.id > ${decoded.id}))`
        : Prisma.empty,
    };
  }
  if (filters.sort === "status_asc") {
    const expression = Prisma.sql`w.status`;
    return {
      sortKey: expression,
      orderBy: Prisma.sql`${expression} ASC, w.id ASC`,
      cursor: decoded
        ? Prisma.sql`AND (${expression} > ${decoded.key} OR (${expression} = ${decoded.key} AND w.id > ${decoded.id}))`
        : Prisma.empty,
    };
  }
  if (filters.sort === "client_asc") {
    const expression = Prisma.sql`LOWER(COALESCE(o."clientName", ''))`;
    return {
      sortKey: expression,
      orderBy: Prisma.sql`${expression} ASC, w.id ASC`,
      cursor: decoded
        ? Prisma.sql`AND (${expression} > ${decoded.key} OR (${expression} = ${decoded.key} AND w.id > ${decoded.id}))`
        : Prisma.empty,
    };
  }
  const cursorDate = decoded ? new Date(decoded.key) : null;
  const millisecondActivity = Prisma.sql`date_trunc('milliseconds', ${activityExpression})`;
  const utcCursor = decoded
    ? Prisma.sql`(${decoded.key}::timestamptz AT TIME ZONE 'UTC')`
    : Prisma.empty;
  return {
    sortKey: millisecondActivity,
    orderBy: Prisma.sql`${millisecondActivity} DESC, w.id DESC`,
    cursor:
      decoded && cursorDate && !Number.isNaN(cursorDate.getTime())
        ? Prisma.sql`AND (${millisecondActivity} < ${utcCursor} OR (${millisecondActivity} = ${utcCursor} AND w.id < ${decoded.id}))`
        : Prisma.empty,
  };
}

function option(value: string | null, label?: string | null): OperationsOption | null {
  if (!value) return null;
  return { value, label: label || value };
}

export async function listWorkflowOperations(
  filters: WorkflowOperationsFilters,
  options: { includeOptions?: boolean } = {}
): Promise<WorkflowOperationsResponse> {
  const where = workflowWhere(filters);
  const sort = sortParts(filters);
  const limit = filters.pageSize + 1;
  const rowsPromise = prisma.$queryRaw<WorkflowQueryRow[]>(Prisma.sql`
    SELECT
      w.id,
      o.id AS order_id,
      o."mainOrderId" AS main_order_id,
      o."clientName" AS client_name,
      COALESCE(mo."mainFolderName", o."folderName") AS main_order_name,
      o."folderName" AS order_name,
      COALESCE(o."orderCategoryName", o."imageCategory") AS category,
      COALESCE(w."finalQcFileName", w."completedFileName", w."needQcFileName", w."rawFileName") AS file_name,
      w."baseName" AS base_name,
      w.status,
      w."designerName" AS designer_name,
      w."qcName" AS qc_name,
      o."isPriority" AS is_priority,
      w."hasFinalQc" AS has_final_qc,
      w."hasWrongFolderStatus" AS has_wrong_folder_status,
      COALESCE(issue.issue_count, 0)::int AS issue_count,
      COALESCE(issue.issue_statuses, ARRAY[]::text[]) AS issue_statuses,
      current_file."relativePath" AS current_folder,
      current_file."folderType" AS current_folder_type,
      ${activityExpression} AS last_activity_at,
      ${sort.sortKey} AS sort_key
    FROM "WorkflowItem" w
    JOIN "Order" o ON o.id = w."orderId"
    LEFT JOIN "MainOrder" mo ON mo.id = o."mainOrderId"
    LEFT JOIN LATERAL (
      SELECT fi."relativePath", fi."folderType"
      FROM "FileInstance" fi
      WHERE fi."workflowItemId" = w.id
      ORDER BY fi."detectedAt" DESC, fi.id DESC
      LIMIT 1
    ) current_file ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS issue_count, ARRAY_AGG(DISTINCT io.status) AS issue_statuses
      FROM "IssueOccurrence" io
      WHERE io."workflowItemId" = w.id
        AND io.status IN ('open', 'acknowledged')
    ) issue ON TRUE
    WHERE ${where}
    ${sort.cursor}
    ORDER BY ${sort.orderBy}
    LIMIT ${limit}
  `);

  const countPromise = prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
    SELECT COUNT(*)::int AS count
    FROM "WorkflowItem" w
    JOIN "Order" o ON o.id = w."orderId"
    LEFT JOIN "MainOrder" mo ON mo.id = o."mainOrderId"
    WHERE ${where}
  `);

  const optionDataPromise = options.includeOptions === false
    ? Promise.resolve(null)
    : Promise.all([
        prisma.order.findMany({
          where: { clientName: { not: null } },
          select: { clientName: true },
          distinct: ["clientName"],
          orderBy: { clientName: "asc" },
        }),
        prisma.mainOrder.findMany({
          select: { id: true, mainFolderName: true },
          orderBy: { registeredAt: "desc" },
          take: 200,
        }),
        prisma.order.findMany({
          select: { orderCategoryName: true, imageCategory: true },
          distinct: ["orderCategoryName", "imageCategory"],
          orderBy: { orderCategoryName: "asc" },
        }),
        prisma.workflowItem.findMany({
          where: { designerName: { not: null } },
          select: { designerName: true },
          distinct: ["designerName"],
          orderBy: { designerName: "asc" },
        }),
        prisma.workflowItem.findMany({
          where: { qcName: { not: null } },
          select: { qcName: true },
          distinct: ["qcName"],
          orderBy: { qcName: "asc" },
        }),
      ]);
  const [rows, countRows, optionData] = await Promise.all([
    rowsPromise,
    countPromise,
    optionDataPromise,
  ]);
  const hasMore = rows.length > filters.pageSize;
  const visible = hasMore ? rows.slice(0, filters.pageSize) : rows;
  const last = visible.at(-1);
  const nextCursor =
    hasMore && last
      ? encodeOperationsCursor({
          sort: filters.sort,
          key:
            last.sort_key instanceof Date
              ? last.sort_key.toISOString()
              : String(last.sort_key),
          id: last.id,
        })
      : null;

  const [clients, mainOrders, categories, designers, qcs] = optionData ?? [[], [], [], [], []];

  return {
    rows: visible.map(
      (row): WorkflowOperationsRow => ({
        id: row.id,
        orderId: row.order_id,
        mainOrderId: row.main_order_id,
        clientName: row.client_name,
        mainOrderName: row.main_order_name,
        orderName: row.order_name,
        category: row.category,
        fileName: row.file_name,
        baseName: row.base_name,
        status: row.status,
        designerName: row.designer_name,
        qcName: row.qc_name,
        isPriority: row.is_priority,
        hasFinalQc: row.has_final_qc,
        hasWrongFolderStatus: row.has_wrong_folder_status,
        issueCount: Number(row.issue_count),
        issueStatuses: row.issue_statuses ?? [],
        currentFolder: row.current_folder,
        currentFolderType: row.current_folder_type,
        lastActivityAt: row.last_activity_at.toISOString(),
      })
    ),
    page: {
      nextCursor,
      hasMore,
      pageSize: filters.pageSize,
      total: Number(countRows[0]?.count ?? 0),
    },
    filters,
    ...(optionData ? { options: {
      clients: clients.flatMap((row) => option(row.clientName) ?? []),
      mainOrders: mainOrders.map((row) => ({ value: row.id, label: row.mainFolderName })),
      categories: categories.flatMap((row) => {
        const value = row.orderCategoryName ?? row.imageCategory;
        return option(value) ?? [];
      }),
      designers: designers.flatMap((row) => option(row.designerName) ?? []),
      qcs: qcs.flatMap((row) => option(row.qcName) ?? []),
    } } : {}),
    generatedAt: new Date().toISOString(),
  };
}
