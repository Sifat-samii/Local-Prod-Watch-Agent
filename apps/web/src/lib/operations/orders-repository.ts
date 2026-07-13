import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import type {
  OperationsOption,
  OrderOperationsFilters,
  OrderOperationsResponse,
  OrderOperationsRow,
} from "./contracts";
import { decodeOperationsCursor, encodeOperationsCursor } from "./cursor";

type OrderQueryRow = {
  id: string;
  is_orphan: boolean;
  client_name: string | null;
  main_order_name: string;
  status: string;
  registered_at: Date;
  category_count: number;
  categories: string[] | null;
  total_images: number;
  qc_completed: number;
  qc2_completed: number;
  progress: number;
  is_priority: boolean;
  designers: string[] | null;
  qcs: string[] | null;
  active_issue_count: number;
  issue_statuses: string[] | null;
  last_activity_at: Date;
  delivery_state: string;
  sort_key: Date | string | number;
};

const ordersCte = Prisma.sql`
  WITH operations_orders AS (
    SELECT
      mo.id,
      FALSE AS is_orphan,
      mo."clientName" AS client_name,
      mo."mainFolderName" AS main_order_name,
      mo.status,
      mo."registeredAt" AS registered_at,
      COALESCE(stats.category_count, 0)::int AS category_count,
      COALESCE(stats.categories, ARRAY[]::text[]) AS categories,
      COALESCE(stats.total_images, 0)::int AS total_images,
      COALESCE(file_stats.qc_completed, 0)::int AS qc_completed,
      COALESCE(file_stats.qc2_completed, 0)::int AS qc2_completed,
      CASE
        WHEN COALESCE(stats.total_images, 0) = 0 THEN 0::float8
        ELSE ROUND((file_stats.qc_completed::numeric * 100) / stats.total_images, 1)::float8
      END AS progress,
      COALESCE(stats.is_priority, FALSE) AS is_priority,
      COALESCE(team.designers, ARRAY[]::text[]) AS designers,
      COALESCE(team.qcs, ARRAY[]::text[]) AS qcs,
      COALESCE(issues.active_issue_count, 0)::int AS active_issue_count,
      COALESCE(issues.issue_statuses, ARRAY[]::text[]) AS issue_statuses,
      GREATEST(mo."registeredAt", COALESCE(activity.last_activity_at, mo."registeredAt")) AS last_activity_at,
      mo.status AS delivery_state
    FROM "MainOrder" mo
    LEFT JOIN LATERAL (
      SELECT
        COUNT(DISTINCT o.id)::int AS category_count,
        ARRAY_AGG(DISTINCT COALESCE(o."orderCategoryName", o."imageCategory", o."folderName")) AS categories,
        COALESCE(SUM(o."totalImageCount"), 0)::int AS total_images,
        BOOL_OR(o."isPriority") AS is_priority
      FROM "Order" o
      WHERE o."mainOrderId" = mo.id
    ) stats ON TRUE
    LEFT JOIN LATERAL (
      SELECT
        COUNT(w.id) FILTER (
          WHERE w.status IN ('completed', 'final_qc', 'final_qc_completed') OR w."hasFinalQc" = TRUE
        )::int AS qc_completed,
        COUNT(w.id) FILTER (WHERE w.status = 'final_qc_completed')::int AS qc2_completed
      FROM "WorkflowItem" w
      JOIN "Order" o ON o.id = w."orderId"
      WHERE o."mainOrderId" = mo.id
    ) file_stats ON TRUE
    LEFT JOIN LATERAL (
      SELECT
        ARRAY_AGG(DISTINCT d."designerName") FILTER (WHERE d."designerName" IS NOT NULL) AS designers,
        ARRAY_AGG(DISTINCT q."qcName") FILTER (WHERE q."qcName" IS NOT NULL) AS qcs
      FROM "Order" o
      LEFT JOIN "OrderAssignedDesigner" d ON d."orderId" = o.id
      LEFT JOIN "OrderAssignedQc" q ON q."orderId" = o.id
      WHERE o."mainOrderId" = mo.id
    ) team ON TRUE
    LEFT JOIN LATERAL (
      SELECT
        COUNT(*) FILTER (WHERE io.status IN ('open', 'acknowledged'))::int AS active_issue_count,
        ARRAY_AGG(DISTINCT io.status) AS issue_statuses
      FROM "IssueOccurrence" io
      WHERE io."mainOrderId" = mo.id
    ) issues ON TRUE
    LEFT JOIN LATERAL (
      SELECT MAX(fe."occurredAt") AS last_activity_at
      FROM "FileEvent" fe
      JOIN "Order" o ON o.id = fe."orderId"
      WHERE o."mainOrderId" = mo.id
    ) activity ON TRUE

    UNION ALL

    SELECT
      'orphan-' || o.id AS id,
      TRUE AS is_orphan,
      o."clientName" AS client_name,
      o."folderName" AS main_order_name,
      o.status,
      o."registeredAt" AS registered_at,
      1::int AS category_count,
      ARRAY[COALESCE(o."orderCategoryName", o."imageCategory", o."folderName")]::text[] AS categories,
      o."totalImageCount"::int AS total_images,
      (
        SELECT COUNT(*)::int FROM "WorkflowItem" w
        WHERE w."orderId" = o.id
          AND (w.status IN ('completed', 'final_qc', 'final_qc_completed') OR w."hasFinalQc" = TRUE)
      ) AS qc_completed,
      (
        SELECT COUNT(*)::int FROM "WorkflowItem" w
        WHERE w."orderId" = o.id AND w.status = 'final_qc_completed'
      ) AS qc2_completed,
      CASE
        WHEN o."totalImageCount" = 0 THEN 0::float8
        ELSE ROUND((
          (
            SELECT COUNT(*)::numeric FROM "WorkflowItem" w
            WHERE w."orderId" = o.id
              AND (w.status IN ('completed', 'final_qc', 'final_qc_completed') OR w."hasFinalQc" = TRUE)
          ) * 100
        ) / o."totalImageCount", 1)::float8
      END AS progress,
      o."isPriority" AS is_priority,
      ARRAY(
        SELECT DISTINCT d."designerName" FROM "OrderAssignedDesigner" d
        WHERE d."orderId" = o.id ORDER BY d."designerName"
      ) AS designers,
      ARRAY(
        SELECT DISTINCT q."qcName" FROM "OrderAssignedQc" q
        WHERE q."orderId" = o.id ORDER BY q."qcName"
      ) AS qcs,
      (
        SELECT COUNT(*)::int FROM "IssueOccurrence" io
        WHERE io."orderId" = o.id AND io.status IN ('open', 'acknowledged')
      ) AS active_issue_count,
      ARRAY(
        SELECT DISTINCT io.status FROM "IssueOccurrence" io
        WHERE io."orderId" = o.id ORDER BY io.status
      ) AS issue_statuses,
      GREATEST(
        o."registeredAt",
        COALESCE((SELECT MAX(fe."occurredAt") FROM "FileEvent" fe WHERE fe."orderId" = o.id), o."registeredAt")
      ) AS last_activity_at,
      o.status AS delivery_state
    FROM "Order" o
    WHERE o."mainOrderId" IS NULL
  )
`;

function contains(value: string): string {
  return `%${value.replace(/[%_]/g, "\\$&")}%`;
}

function orderWhere(filters: OrderOperationsFilters): Prisma.Sql {
  const clauses: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (filters.search) {
    const search = contains(filters.search);
    clauses.push(Prisma.sql`(
      ops.main_order_name ILIKE ${search}
      OR COALESCE(ops.client_name, '') ILIKE ${search}
      OR EXISTS (SELECT 1 FROM UNNEST(ops.categories) category WHERE category ILIKE ${search})
    )`);
  }
  if (filters.client) {
    clauses.push(Prisma.sql`LOWER(COALESCE(ops.client_name, '')) = LOWER(${filters.client})`);
  }
  if (filters.category) {
    clauses.push(Prisma.sql`EXISTS (
      SELECT 1 FROM UNNEST(ops.categories) category
      WHERE LOWER(category) = LOWER(${filters.category})
    )`);
  }
  if (filters.status) clauses.push(Prisma.sql`ops.status = ${filters.status}`);
  if (filters.priority !== "all") {
    clauses.push(Prisma.sql`ops.is_priority = ${filters.priority === "true"}`);
  }
  if (filters.issueStatus) {
    clauses.push(Prisma.sql`${filters.issueStatus} = ANY(ops.issue_statuses)`);
  }
  if (filters.deliveryState) {
    clauses.push(Prisma.sql`ops.delivery_state = ${filters.deliveryState}`);
  }
  return Prisma.sql`${Prisma.join(clauses, " AND ")}`;
}

function sortParts(filters: OrderOperationsFilters): {
  expression: Prisma.Sql;
  orderBy: Prisma.Sql;
  cursor: Prisma.Sql;
} {
  const decoded = decodeOperationsCursor(filters.cursor, filters.sort);
  if (filters.sort === "client_asc") {
    const expression = Prisma.sql`LOWER(COALESCE(ops.client_name, ''))`;
    return {
      expression,
      orderBy: Prisma.sql`${expression} ASC, ops.id ASC`,
      cursor: decoded
        ? Prisma.sql`AND (${expression} > ${decoded.key} OR (${expression} = ${decoded.key} AND ops.id > ${decoded.id}))`
        : Prisma.empty,
    };
  }
  if (filters.sort === "progress_desc") {
    const expression = Prisma.sql`ops.progress`;
    const key = decoded ? Number(decoded.key) : null;
    return {
      expression,
      orderBy: Prisma.sql`${expression} DESC, ops.id DESC`,
      cursor:
        decoded && key != null && Number.isFinite(key)
          ? Prisma.sql`AND (${expression} < ${key} OR (${expression} = ${key} AND ops.id < ${decoded.id}))`
          : Prisma.empty,
    };
  }
  const rawExpression =
    filters.sort === "registered_desc"
      ? Prisma.sql`ops.registered_at`
      : Prisma.sql`ops.last_activity_at`;
  const expression = Prisma.sql`date_trunc('milliseconds', ${rawExpression})`;
  const key = decoded ? new Date(decoded.key) : null;
  const utcCursor = decoded
    ? Prisma.sql`(${decoded.key}::timestamptz AT TIME ZONE 'UTC')`
    : Prisma.empty;
  return {
    expression,
    orderBy: Prisma.sql`${expression} DESC, ops.id DESC`,
    cursor:
      decoded && key && !Number.isNaN(key.getTime())
        ? Prisma.sql`AND (${expression} < ${utcCursor} OR (${expression} = ${utcCursor} AND ops.id < ${decoded.id}))`
        : Prisma.empty,
  };
}

function option(value: string | null): OperationsOption | null {
  return value ? { value, label: value } : null;
}

export async function listOrderOperations(
  filters: OrderOperationsFilters,
  options: { includeOptions?: boolean } = {}
): Promise<OrderOperationsResponse> {
  const where = orderWhere(filters);
  const sort = sortParts(filters);
  const rowsPromise = prisma.$queryRaw<OrderQueryRow[]>(Prisma.sql`
    ${ordersCte}
    SELECT ops.*, ${sort.expression} AS sort_key
    FROM operations_orders ops
    WHERE ${where}
    ${sort.cursor}
    ORDER BY ${sort.orderBy}
    LIMIT ${filters.pageSize + 1}
  `);
  const countPromise = prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
    ${ordersCte}
    SELECT COUNT(*)::int AS count FROM operations_orders ops WHERE ${where}
  `);

  const optionDataPromise = options.includeOptions === false
    ? Promise.resolve(null)
    : Promise.all([
        prisma.mainOrder.findMany({
          where: { clientName: { not: null } },
          select: { clientName: true },
          distinct: ["clientName"],
          orderBy: { clientName: "asc" },
        }),
        prisma.order.findMany({
          select: { orderCategoryName: true, imageCategory: true },
          distinct: ["orderCategoryName", "imageCategory"],
          orderBy: { orderCategoryName: "asc" },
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

  const [clients, categories] = optionData ?? [[], []];

  return {
    rows: visible.map(
      (row): OrderOperationsRow => ({
        id: row.id,
        isOrphan: row.is_orphan,
        clientName: row.client_name,
        mainOrderName: row.main_order_name,
        status: row.status,
        registeredAt: row.registered_at.toISOString(),
        categoryCount: Number(row.category_count),
        categories: row.categories ?? [],
        totalImages: Number(row.total_images),
        qcCompleted: Number(row.qc_completed),
        qc2Completed: Number(row.qc2_completed),
        progress: Number(row.progress),
        isPriority: row.is_priority,
        designers: row.designers ?? [],
        qcs: row.qcs ?? [],
        activeIssueCount: Number(row.active_issue_count),
        lastActivityAt: row.last_activity_at.toISOString(),
        deliveryState: row.delivery_state,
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
      categories: categories.flatMap((row) => {
        const value = row.orderCategoryName ?? row.imageCategory;
        return option(value) ?? [];
      }),
    } } : {}),
    generatedAt: new Date().toISOString(),
  };
}
