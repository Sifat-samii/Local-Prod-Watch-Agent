import { NextRequest, NextResponse } from "next/server";
import path from "path";
import fs from "fs/promises";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  registerOrderInventory,
  validateAssignmentFormats,
} from "@/lib/state-engine";
import { registerWatch } from "@/lib/event-router";
import { getCurrentShift } from "@/lib/analytics";
import { publishEvent } from "@/lib/realtime";
import { designerKeysMatch, isValidAssignmentFormat, isValidQcAssignmentFormat, qcKeysMatch } from "@/lib/folder-utils";
import {
  ensureDesignerFolders,
  ensureDesignerSubmissionFolders,
  ensureFinalDoneOrderFolder,
  ensureQcFolders,
  ensureSystemOrderFolders,
} from "@/lib/designer-folders";
import { resolveEmployeeAssignment, type AssignmentRole, type EmployeeRecord } from "@/lib/employee-directory";
import { findTargetTime } from "@/lib/client-target-times";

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
  await ensureDesignerSubmissionFolders(order.folderPath, toAdd);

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
    await requireSession(["shift_incharge", "admin"]);
    const status = req.nextUrl.searchParams.get("status");

    const orders = await prisma.order.findMany({
      where: status ? { status } : undefined,
      include: {
        assignedDesigners: true,
        assignedQcs: true,
        workflowItems: {
          select: {
            id: true,
            baseName: true,
            rawFileName: true,
            status: true,
            imageCategory: true,
            targetEditMinutes: true,
            designerName: true,
            qcName: true,
            isReverted: true,
            hasWrongFolderStatus: true,
            wrongFolderDetails: true,
            wrongFolderAt: true,
            fileFlags: {
              select: {
                id: true,
                flagType: true,
                details: true,
                fileName: true,
              },
              orderBy: { createdAt: "asc" },
            },
            revertLogs: {
              select: {
                revertedByDesigner: true,
                occurredAt: true,
              },
              orderBy: { occurredAt: "desc" },
              take: 1,
            },
          },
          orderBy: { baseName: "asc" },
        },
        fileRevertLogs: {
          orderBy: { occurredAt: "desc" },
        },
        correctionLogs: {
          orderBy: { occurredAt: "desc" },
        },
      },
      orderBy: { registeredAt: "desc" },
    });
    return NextResponse.json({ orders });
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
      finalDonePath: bodyFinalDonePath,
      clientName: bodyClientName,
      imageCategory: bodyImageCategory,
      avgEditMinutes,
      designerNames,
      qcNames,
      existingOrderId,
    } = body;

    if (existingOrderId) {
      const shift = await getCurrentShift();
      const names: string[] = designerNames ?? [];
      const qcs: string[] = qcNames ?? [];
      const addedDesigners = await addDesignersToOrder(existingOrderId, shift!.id, names);
      await addQcsToOrder(existingOrderId, shift!.id, qcs);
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

    if (mainFolderPath) {
      const rel = path.relative(path.resolve(mainFolderPath), path.resolve(trackedFolderPath));
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        return NextResponse.json({ error: "Order category path must be inside the main order folder" }, { status: 400 });
      }
    }

    const mainFolderName = (bodyMainFolderName as string | undefined)?.trim() || (mainFolderPath ? path.basename(mainFolderPath) : "");
    const orderCategoryName = (bodyOrderCategoryName as string | undefined)?.trim() || path.basename(trackedFolderPath);
    const finalDoneRootPath = (bodyFinalDonePath as string | undefined)?.trim();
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

    let finalDoneOrderPath: string | null = null;
    if (finalDoneRootPath) {
      try {
        await fs.access(finalDoneRootPath);
      } catch {
        return NextResponse.json({ error: "_Final Done path does not exist" }, { status: 400 });
      }
      finalDoneOrderPath = await ensureFinalDoneOrderFolder(finalDoneRootPath, mainFolderName || folderName);
      if (!finalDoneOrderPath) {
        return NextResponse.json({ error: "Invalid _Final Done path or main order name" }, { status: 400 });
      }
    }

    const existing = await prisma.order.findUnique({ where: { folderPath: trackedFolderPath } });
    if (existing) {
      return NextResponse.json({ error: "Order already registered for this path" }, { status: 409 });
    }

    const existingName = await prisma.order.findFirst({ where: { folderName } });
    if (existingName) {
      return NextResponse.json({ error: "An order with this folder name already exists" }, { status: 409 });
    }

    const shift = await getCurrentShift();
    const names: string[] = (designerNames ?? []).map((n: string) => n.trim()).filter(Boolean);
    const qcs: string[] = (qcNames ?? []).map((n: string) => n.trim()).filter(Boolean);
    const uniqueNames = await resolveAssignments(names, "designer");
    const uniqueQcs = await resolveAssignments(qcs, "qc");
    const targetTime = await findTargetTime(prisma, clientName, imageCategory);
    const requestedAvgEditMinutes = Number(avgEditMinutes);
    const orderAvgEditMinutes =
      Number.isFinite(requestedAvgEditMinutes) && requestedAvgEditMinutes > 0
        ? requestedAvgEditMinutes
        : targetTime?.targetMinutesPerImage;
    if (!orderAvgEditMinutes) {
      return NextResponse.json({ error: "Average edit time must be greater than 0" }, { status: 400 });
    }

    await ensureSystemOrderFolders(trackedFolderPath);
    await ensureDesignerFolders(trackedFolderPath, uniqueNames);
    await ensureDesignerSubmissionFolders(trackedFolderPath, uniqueNames);
    await ensureQcFolders(trackedFolderPath, uniqueQcs);

    const order = await prisma.order.create({
      data: {
        folderName,
        folderPath: trackedFolderPath,
        clientName,
        imageCategory,
        avgEditMinutes: orderAvgEditMinutes,
        status: "not_started",
        registeredById: session.id,
        shiftId: shift?.id,
        finalDonePath: finalDoneOrderPath,
        assignedDesigners: {
          create: uniqueNames.map((designerName) => ({
            designerName,
            shiftId: shift!.id,
          })),
        },
        assignedQcs: {
          create: uniqueQcs.map((qcName) => ({
            qcName,
            shiftId: shift!.id,
          })),
        },
      },
    });

    await registerOrderInventory(order.id, trackedFolderPath);
    await validateAssignmentFormats(order.id, uniqueNames);
    await registerWatch(order.id, trackedFolderPath);

    publishEvent("order_created", { orderId: order.id });

    return NextResponse.json({ order });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
