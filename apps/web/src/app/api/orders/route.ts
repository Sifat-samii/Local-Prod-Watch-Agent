import { NextRequest, NextResponse } from "next/server";
import path from "path";
import fs from "fs/promises";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { prisma } from "@/lib/db";
import {
  registerOrderInventory,
  validateAssignmentFormats,
  captureMainOrderDeliveryTree,
} from "@/lib/state-engine";
import { registerWatch } from "@/lib/event-router";
import { publishEvent } from "@/lib/realtime";
import { recordAuditEvent } from "@/lib/audit-event";
import { NoShiftConfiguredError, requireCurrentShiftId } from "@/lib/shift-resolve";
import { designerKeysMatch, isValidAssignmentFormat, isValidQcAssignmentFormat, qcKeysMatch } from "@/lib/folder-utils";
import {
  ensureDesignerFolders,
  ensureFinalDoneRootBesideMainOrder,
  ensureQcFolders,
  ensureSystemOrderFolders,
  resolveFinalDoneRootBesideMainOrder,
} from "@/lib/designer-folders";
import {
  ensureFinalDoneCategoryFolder,
  ensureFinalDoneMainOrderTree,
  filterClientDeliveryTree,
  parseDeliveryTreeJson,
  resolveCategoryRelativePath,
} from "@/lib/qc2-paths";
import { resolveEmployeeAssignment, type AssignmentRole, type EmployeeRecord } from "@/lib/employee-directory";
import { findOrCreateMainOrder, enrichMainOrder, recalculateMainOrderStatus } from "@/lib/main-order";
import { CLOSED_ORDER_STATUSES } from "@/lib/order-status";
import { validateTrackedDrive } from "@/lib/drive-policy";
import {
  fetchAllLiveMainOrders,
  fetchLiveCategoryOrderRefresh,
  fetchLiveMainOrderById,
  liveCategoryOrderInclude,
  liveWorkflowItemSelect,
  normalizeCategoryOrderRelations,
  normalizeMainOrderRelations,
} from "@/lib/live-orders-query";

async function resolveAssignments(rawNames: string[], role: AssignmentRole): Promise<string[]> {
  const employees = (await prisma.employee.findMany()) as EmployeeRecord[];
  const resolved: string[] = [];

  for (const raw of rawNames) {
    const name = resolveEmployeeAssignment(employees, raw, role);
    if (!name) continue;
    const duplicate =
      role === "designer"
        ? resolved.some((existing) => designerKeysMatch(existing, name))
        : resolved.some((existing) => qcKeysMatch(existing, name));
    if (!duplicate) resolved.push(name);
  }

  return resolved;
}

const workflowItemSelect = {
  ...liveWorkflowItemSelect,
  editDurationSeconds: true,
  qcDurationSeconds: true,
};

const registeredWorkflowItemSelect = {
  id: true,
  status: true,
  hasFinalQc: true,
  isReference: true,
};

type WorkflowItemQueryRow = {
  id?: string;
  status?: string;
  hasFinalQc?: boolean;
  fileFlags?: Array<{
    id: string;
    flagType: string;
    details: string;
    fileName: string | null;
    createdAt: Date;
  }>;
  revertLogs?: Array<{
    revertedByDesigner: string | null;
    occurredAt: Date;
  }>;
};

function normalizeCategoryOrderRelationsLocal<T extends { workflowItems: WorkflowItemQueryRow[] }>(
  order: T
): T {
  return normalizeCategoryOrderRelations(order);
}

function normalizeMainOrderRelationsLocal<
  T extends { categoryOrders: Array<{ workflowItems: WorkflowItemQueryRow[] }> },
>(main: T): T {
  return normalizeMainOrderRelations(main);
}

const categoryOrderInclude = {
  shift: { select: { id: true, name: true } },
  assignedDesigners: true,
  assignedQcs: true,
  workflowItems: {
    select: workflowItemSelect,
    orderBy: { baseName: "asc" as const },
  },
  fileRevertLogs: { orderBy: { occurredAt: "desc" as const } },
  correctionLogs: { orderBy: { occurredAt: "desc" as const } },
};

const registeredCategoryOrderInclude = {
  shift: { select: { id: true, name: true } },
  assignedDesigners: true,
  assignedQcs: true,
  workflowItems: {
    select: registeredWorkflowItemSelect,
    orderBy: { baseName: "asc" as const },
  },
};

function statusWhere(status: string | null, scope: string | null) {
  if (status) return { status };
  if (scope === "active") return { status: { notIn: CLOSED_ORDER_STATUSES } };
  return undefined;
}

async function addDesignersToOrder(orderId: string, shiftId: string, rawNames: string[]) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { folderPath: true } });
  if (!order) throw new Error("Order not found");

  const existing = await prisma.orderAssignedDesigner.findMany({ where: { orderId } });
  const toAdd: string[] = [];

  const normalizedNames = await resolveAssignments(rawNames, "designer");

  for (const designerName of normalizedNames) {
    if (!designerName || !isValidAssignmentFormat(designerName)) continue;
    if (existing.some((e) => designerKeysMatch(e.designerName, designerName))) continue;
    if (toAdd.some((a) => designerKeysMatch(a, designerName))) continue;
    toAdd.push(designerName);
  }

  await ensureDesignerFolders(order.folderPath, toAdd);

  for (const designerName of toAdd) {
    await prisma.orderAssignedDesigner.create({
      data: { orderId, shiftId, designerName },
    });
  }

  return toAdd;
}

async function addQcsToOrder(orderId: string, shiftId: string, rawNames: string[]) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { folderPath: true } });
  if (!order) throw new Error("Order not found");

  const existing = await prisma.orderAssignedQc.findMany({ where: { orderId } });
  const toAdd: string[] = [];

  const normalizedNames = await resolveAssignments(rawNames, "qc");

  for (const qcName of normalizedNames) {
    if (!qcName || !isValidQcAssignmentFormat(qcName)) continue;
    if (existing.some((e) => qcKeysMatch(e.qcName, qcName))) continue;
    if (toAdd.some((a) => qcKeysMatch(a, qcName))) continue;
    toAdd.push(qcName);
  }

  await ensureSystemOrderFolders(order.folderPath);
  await ensureQcFolders(order.folderPath, toAdd);

  for (const qcName of toAdd) {
    await prisma.orderAssignedQc.create({
      data: { orderId, shiftId, qcName },
    });
  }

  return toAdd;
}

export async function GET(req: NextRequest) {
  try {
    await requireSession(OPERATOR_ROLES);
    const status = req.nextUrl.searchParams.get("status");
    const shape = req.nextUrl.searchParams.get("shape");
    const scope = req.nextUrl.searchParams.get("scope");
    const view = req.nextUrl.searchParams.get("view");
    const mainOrdersOnly = shape === "main-orders";
    const filteredStatusWhere = statusWhere(status, scope);
    const include =
      view === "registered"
        ? registeredCategoryOrderInclude
        : view === "live"
          ? liveCategoryOrderInclude
          : categoryOrderInclude;

    const refreshOrderId = req.nextUrl.searchParams.get("orderId");
    const refreshMainOrderId = req.nextUrl.searchParams.get("mainOrderId");

    if (mainOrdersOnly && view === "live" && refreshOrderId) {
      const refresh = await fetchLiveCategoryOrderRefresh(refreshOrderId);
      if (!refresh) {
        return NextResponse.json({ error: "Order not found" }, { status: 404 });
      }
      return NextResponse.json({ refresh: "category", ...refresh });
    }

    if (mainOrdersOnly && view === "live" && refreshMainOrderId) {
      const mainOrder = await fetchLiveMainOrderById(refreshMainOrderId);
      if (!mainOrder) {
        return NextResponse.json({ error: "Main order not found" }, { status: 404 });
      }
      return NextResponse.json({ refresh: "mainOrder", mainOrder });
    }

    if (mainOrdersOnly && view === "live" && !refreshOrderId && !refreshMainOrderId) {
      const mainOrders = await fetchAllLiveMainOrders();
      return NextResponse.json({ mainOrders });
    }

    const mainOrdersRaw = await prisma.mainOrder.findMany({
      where: filteredStatusWhere,
      include: {
        categoryOrders: {
          where: filteredStatusWhere,
          include,
          orderBy: { orderCategoryName: "asc" },
        },
      },
      orderBy: { registeredAt: "desc" },
    });

    const mainOrders = mainOrdersRaw.map((m) =>
      enrichMainOrder(normalizeMainOrderRelationsLocal(m))
    );

    const orphanOrders = await prisma.order.findMany({
      where: {
        mainOrderId: null,
        ...(filteredStatusWhere ?? {}),
      },
      include,
      orderBy: { registeredAt: "desc" },
    });

    const orphanMainOrders = orphanOrders.map((order) => {
      const normalized = normalizeCategoryOrderRelationsLocal(order);
      return enrichMainOrder({
        id: `orphan-${order.id}`,
        mainFolderName: order.folderName.split(" - ")[0] ?? order.folderName,
        mainFolderPath: order.folderPath,
        clientName: order.clientName,
        finalDoneRootPath: null,
        status: order.status,
        readyToUploadAt: order.readyToUploadAt,
        categoryOrders: [normalized],
      });
    });

    const orders = mainOrdersOnly
      ? undefined
      : (
          await prisma.order.findMany({
            where: filteredStatusWhere,
            include,
            orderBy: { registeredAt: "desc" },
          })
        ).map(normalizeCategoryOrderRelationsLocal);

    return NextResponse.json({
      mainOrders: [...mainOrders, ...orphanMainOrders],
      ...(orders ? { orders } : {}),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession(["shift_incharge"]);
    const body = await req.json();
    const {
      folderPath,
      folderName: bodyFolderName,
      mainFolderPath: bodyMainFolderPath,
      mainFolderName: bodyMainFolderName,
      orderCategoryPath,
      orderCategoryName: bodyOrderCategoryName,
      clientName: bodyClientName,
      imageCategory: bodyImageCategory,
      avgEditMinutes,
      productionMinutes,
      qcMinutes,
      designerNames,
      qcNames,
      existingOrderId,
      isPriority: bodyIsPriority,
    } = body;

    if (existingOrderId) {
      const shiftId = await requireCurrentShiftId();
      const names: string[] = designerNames ?? [];
      const qcs: string[] = qcNames ?? [];
      const addedDesigners = await addDesignersToOrder(existingOrderId, shiftId, names);
      await addQcsToOrder(existingOrderId, shiftId, qcs);
      await validateAssignmentFormats(existingOrderId, addedDesigners);
      publishEvent("order_updated", { orderId: existingOrderId });
      return NextResponse.json({ ok: true, orderId: existingOrderId });
    }

    const trackedFolderPath = ((orderCategoryPath as string | undefined) ?? (folderPath as string | undefined))?.trim();
    const mainFolderPath = (bodyMainFolderPath as string | undefined)?.trim();
    const clientName = (bodyClientName as string | undefined)?.trim();
    const imageCategory = (bodyImageCategory as string | undefined)?.trim();
    if (!trackedFolderPath || !avgEditMinutes || !clientName || !imageCategory) {
      return NextResponse.json(
        { error: "orderCategoryPath, clientName, imageCategory, and avgEditMinutes required" },
        { status: 400 }
      );
    }
    const trackedDriveCheck = validateTrackedDrive(trackedFolderPath, "Order category path");
    if (!trackedDriveCheck.ok) {
      return NextResponse.json({ error: trackedDriveCheck.error }, { status: 400 });
    }
    if (mainFolderPath) {
      const mainDriveCheck = validateTrackedDrive(mainFolderPath, "Main order folder path");
      if (!mainDriveCheck.ok) {
        return NextResponse.json({ error: mainDriveCheck.error }, { status: 400 });
      }
    }

    if (mainFolderPath) {
      const rel = path.relative(path.resolve(mainFolderPath), path.resolve(trackedFolderPath));
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        return NextResponse.json({ error: "Order category path must be inside the main order folder" }, { status: 400 });
      }
    }

    const mainFolderName = (bodyMainFolderName as string | undefined)?.trim() || (mainFolderPath ? path.basename(mainFolderPath) : "");
    const orderCategoryName = (bodyOrderCategoryName as string | undefined)?.trim() || path.basename(trackedFolderPath);
    const folderName =
      (bodyFolderName as string | undefined)?.trim() ||
      (mainFolderName ? `${mainFolderName} - ${orderCategoryName}` : orderCategoryName);
    if (!folderName) {
      return NextResponse.json({ error: "Order folder name is required" }, { status: 400 });
    }

    try {
      await fs.access(trackedFolderPath);
    } catch {
      return NextResponse.json({ error: "Folder path does not exist" }, { status: 400 });
    }

    if (!mainFolderPath || !mainFolderName) {
      return NextResponse.json({ error: "Main order folder path and name are required" }, { status: 400 });
    }

    const resolvedMainPath = path.resolve(mainFolderPath);
    const existingMainOrder = await prisma.mainOrder.findUnique({
      where: { mainFolderPath: resolvedMainPath },
      select: { finalDoneRootPath: true },
    });
    const finalDoneRootPath = existingMainOrder?.finalDoneRootPath
      ? path.resolve(existingMainOrder.finalDoneRootPath)
      : resolveFinalDoneRootBesideMainOrder(mainFolderPath);
    const finalDoneDriveCheck = validateTrackedDrive(finalDoneRootPath, "_Final Done folder path");
    if (!finalDoneDriveCheck.ok) {
      return NextResponse.json({ error: finalDoneDriveCheck.error }, { status: 400 });
    }
    if (!existingMainOrder?.finalDoneRootPath) {
      await ensureFinalDoneRootBesideMainOrder(mainFolderPath);
    } else {
      await fs.mkdir(finalDoneRootPath, { recursive: true });
    }

    const mainOrder = await findOrCreateMainOrder({
      mainFolderPath,
      mainFolderName,
      clientName,
      finalDoneRootPath,
      registeredById: session.id,
    });

    // Snapshot the client's inner folder tree under _Final Done/<main order>/Tiff/.
    await captureMainOrderDeliveryTree(mainOrder.id).catch(() => {});

    const mainWithTree = await prisma.mainOrder.findUnique({
      where: { id: mainOrder.id },
      select: { deliveryTreeJson: true },
    });
    const deliveryTree = filterClientDeliveryTree(
      parseDeliveryTreeJson(mainWithTree?.deliveryTreeJson)
    );
    if (deliveryTree.length > 0) {
      await ensureFinalDoneMainOrderTree(
        finalDoneRootPath,
        mainFolderPath,
        deliveryTree
      ).catch(() => {});
    }

    const categoryRelativePath = resolveCategoryRelativePath(
      mainFolderPath,
      trackedFolderPath
    );
    const finalDoneOrderPath = await ensureFinalDoneCategoryFolder(
      finalDoneRootPath,
      mainFolderPath,
      categoryRelativePath
    );
    if (!finalDoneOrderPath) {
      return NextResponse.json({ error: "Could not prepare _Final Done category folder" }, { status: 400 });
    }

    const existing = await prisma.order.findUnique({ where: { folderPath: trackedFolderPath } });
    if (existing) {
      return NextResponse.json({ error: "Order already registered for this path" }, { status: 409 });
    }

    const existingName = await prisma.order.findFirst({ where: { folderName } });
    if (existingName) {
      return NextResponse.json({ error: "An order with this folder name already exists" }, { status: 409 });
    }

    const shiftId = await requireCurrentShiftId();
    const names: string[] = (designerNames ?? []).map((n: string) => n.trim()).filter(Boolean);
    const qcs: string[] = (qcNames ?? []).map((n: string) => n.trim()).filter(Boolean);
    const uniqueNames = await resolveAssignments(names, "designer");
    const uniqueQcs = await resolveAssignments(qcs, "qc");
    const requestedAvgEditMinutes = Number(avgEditMinutes);
    const orderProductionMinutes = Number(productionMinutes);
    const orderQcMinutes = Number(qcMinutes);
    if (!Number.isFinite(requestedAvgEditMinutes) || requestedAvgEditMinutes <= 0) {
      return NextResponse.json({ error: "Average edit time must be greater than 0" }, { status: 400 });
    }
    if (
      !Number.isFinite(orderProductionMinutes) ||
      orderProductionMinutes < 0 ||
      !Number.isFinite(orderQcMinutes) ||
      orderQcMinutes < 0
    ) {
      return NextResponse.json({ error: "Production and QC times must be zero or greater" }, { status: 400 });
    }

    await ensureSystemOrderFolders(trackedFolderPath);
    await ensureDesignerFolders(trackedFolderPath, uniqueNames);
    await ensureQcFolders(trackedFolderPath, uniqueQcs);

    const order = await prisma.order.create({
      data: {
        folderName,
        folderPath: trackedFolderPath,
        clientName,
        imageCategory,
        orderCategoryName,
        avgEditMinutes: requestedAvgEditMinutes,
        productionMinutesPerImage: orderProductionMinutes,
        qcMinutesPerImage: orderQcMinutes,
        status: "not_started",
        registeredById: session.id,
        shiftId,
        mainOrderId: mainOrder.id,
        finalDonePath: finalDoneOrderPath,
        isPriority: Boolean(bodyIsPriority),
        assignedDesigners: {
          create: uniqueNames.map((designerName) => ({
            designerName,
            shiftId,
          })),
        },
        assignedQcs: {
          create: uniqueQcs.map((qcName) => ({
            qcName,
            shiftId,
          })),
        },
      },
    });

    await registerOrderInventory(order.id, trackedFolderPath);
    await validateAssignmentFormats(order.id, uniqueNames);
    await registerWatch(order.id, trackedFolderPath);
    await recalculateMainOrderStatus(mainOrder.id);
    await recordAuditEvent({
      eventType: "order.registered",
      entityType: "Order",
      entityId: order.id,
      orderId: order.id,
      mainOrderId: mainOrder.id,
      actorUserId: session.id,
      actorName: session.username,
      source: "api.orders",
      newStatus: order.status,
      correlationId: req.headers.get("x-request-id"),
      requestId: req.headers.get("x-request-id"),
      reason: typeof body.reason === "string" ? body.reason : null,
      toPath: trackedFolderPath,
      fileName: folderName,
      newState: {
        status: order.status,
        isPriority: order.isPriority,
        assignedDesigners: uniqueNames,
        assignedQcs: uniqueQcs,
      },
      metadata: {
        clientName,
        imageCategory,
        orderCategoryName,
        isPriority: order.isPriority,
      },
    });

    publishEvent("order_created", { orderId: order.id });

    return NextResponse.json({ order });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e instanceof NoShiftConfiguredError || msg === "NO_SHIFT_CONFIGURED") {
      return NextResponse.json({ error: "No shift configured. Run db:seed first." }, { status: 503 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
