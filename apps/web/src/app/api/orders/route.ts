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
import { ensureDesignerFolders, ensureQcFolders, ensureSystemOrderFolders } from "@/lib/designer-folders";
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

    const clientName = (bodyClientName as string | undefined)?.trim();
    const imageCategory = (bodyImageCategory as string | undefined)?.trim();
    if (!folderPath || !avgEditMinutes || !clientName || !imageCategory) {
      return NextResponse.json(
        { error: "folderPath, clientName, imageCategory, and avgEditMinutes required" },
        { status: 400 }
      );
    }

    const folderName = (bodyFolderName as string | undefined)?.trim() || path.basename(folderPath);
    if (!folderName) {
      return NextResponse.json({ error: "Order folder name is required" }, { status: 400 });
    }

    try {
      await fs.access(folderPath);
    } catch {
      return NextResponse.json({ error: "Folder path does not exist" }, { status: 400 });
    }

    const existing = await prisma.order.findUnique({ where: { folderPath } });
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
    const orderAvgEditMinutes = targetTime?.targetMinutesPerImage ?? Number(avgEditMinutes);

    await ensureSystemOrderFolders(folderPath);
    await ensureDesignerFolders(folderPath, uniqueNames);
    await ensureQcFolders(folderPath, uniqueQcs);

    const order = await prisma.order.create({
      data: {
        folderName,
        folderPath,
        clientName,
        imageCategory,
        avgEditMinutes: orderAvgEditMinutes,
        status: "not_started",
        registeredById: session.id,
        shiftId: shift?.id,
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

    await registerOrderInventory(order.id, folderPath);
    await validateAssignmentFormats(order.id, uniqueNames);
    await registerWatch(order.id, folderPath);

    publishEvent("order_created", { orderId: order.id });

    return NextResponse.json({ order });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
