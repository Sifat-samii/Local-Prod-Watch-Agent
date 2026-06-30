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
import { designerKeysMatch, isValidAssignmentFormat } from "@/lib/folder-utils";

async function addDesignersToOrder(orderId: string, shiftId: string, rawNames: string[]) {
  const existing = await prisma.orderAssignedDesigner.findMany({ where: { orderId } });
  const added: string[] = [];

  for (const raw of rawNames) {
    const designerName = raw.trim();
    if (!designerName || !isValidAssignmentFormat(designerName)) continue;
    if (existing.some((e) => designerKeysMatch(e.designerName, designerName))) continue;
    if (added.some((a) => designerKeysMatch(a, designerName))) continue;

    await prisma.orderAssignedDesigner.create({
      data: { orderId, shiftId, designerName },
    });
    added.push(designerName);
    existing.push({ designerName } as (typeof existing)[number]);
  }

  return added;
}

export async function GET(req: NextRequest) {
  try {
    await requireSession(["shift_incharge", "admin"]);
    const status = req.nextUrl.searchParams.get("status");

    const orders = await prisma.order.findMany({
      where: status ? { status } : undefined,
      include: {
        assignedDesigners: true,
        workflowItems: {
          select: {
            id: true,
            baseName: true,
            rawFileName: true,
            status: true,
            designerName: true,
            qcName: true,
            isReverted: true,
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
    const { folderPath, folderName: bodyFolderName, avgEditMinutes, designerNames, existingOrderId } = body;

    if (existingOrderId) {
      const shift = await getCurrentShift();
      const names: string[] = designerNames ?? [];
      await addDesignersToOrder(existingOrderId, shift!.id, names);
      await validateAssignmentFormats(existingOrderId, names);
      publishEvent("order_updated", { orderId: existingOrderId });
      return NextResponse.json({ ok: true, orderId: existingOrderId });
    }

    if (!folderPath || !avgEditMinutes) {
      return NextResponse.json({ error: "folderPath and avgEditMinutes required" }, { status: 400 });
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
    const uniqueNames: string[] = [];
    for (const n of names) {
      if (!isValidAssignmentFormat(n)) continue;
      if (uniqueNames.some((u) => designerKeysMatch(u, n))) continue;
      uniqueNames.push(n);
    }

    const order = await prisma.order.create({
      data: {
        folderName,
        folderPath,
        avgEditMinutes: Number(avgEditMinutes),
        status: "not_started",
        registeredById: session.id,
        shiftId: shift?.id,
        assignedDesigners: {
          create: uniqueNames.map((designerName) => ({
            designerName,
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
