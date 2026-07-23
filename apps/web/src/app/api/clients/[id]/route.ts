import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { clientNameMatches, getClientOrderStats, validateCreateClientInput } from "@/lib/clients";
import { normalizeTargetKey } from "@/lib/client-target-times";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/realtime";
import { executeAuditedCommand } from "@/lib/audit-event";
import { randomUUID } from "node:crypto";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    await requireSession(OPERATOR_ROLES);
    const { id } = await context.params;

    const client = await prisma.client.findUnique({
      where: { id },
      include: {
        categoryTargetTimes: {
          orderBy: { imageCategory: "asc" },
        },
      },
    });

    if (!client) {
      return NextResponse.json({ error: "Client not found" }, { status: 404 });
    }

    const stats = await getClientOrderStats(prisma, client.nameKey);

    const orders = await prisma.order.findMany({
      where: { clientName: { not: null } },
      select: {
        id: true,
        folderName: true,
        imageCategory: true,
        orderCategoryName: true,
        status: true,
        isPriority: true,
        registeredAt: true,
        clientName: true,
        assignedDesigners: { select: { designerName: true } },
        assignedQcs: { select: { qcName: true } },
      },
      orderBy: { registeredAt: "desc" },
    });

    const linkedOrders = orders
      .filter((o) => clientNameMatches(client.nameKey, o.clientName))
      .map((o) => ({
        id: o.id,
        folderName: o.folderName,
        category: o.imageCategory ?? o.orderCategoryName,
        status: o.status,
        isPriority: o.isPriority,
        registeredAt: o.registeredAt.toISOString(),
        designers: o.assignedDesigners.map((d) => d.designerName),
        qcs: o.assignedQcs.map((q) => q.qcName),
      }));

    const categories = await Promise.all(
      client.categoryTargetTimes.map(async (row) => {
        const orderCount = linkedOrders.filter(
          (o) => normalizeTargetKey(o.category ?? "") === row.imageCategoryKey
        ).length;
        return {
          id: row.id,
          imageCategory: row.imageCategory,
          targetMinutesPerImage: row.targetMinutesPerImage,
          productionMinutesPerImage: row.productionMinutesPerImage ?? row.targetMinutesPerImage / 2,
          qcMinutesPerImage: row.qcMinutesPerImage ?? row.targetMinutesPerImage / 2,
          linkedOrderCount: orderCount,
          updatedAt: row.updatedAt.toISOString(),
        };
      })
    );

    return NextResponse.json({
      client: {
        id: client.id,
        name: client.name,
        code: client.code,
        contactPerson: client.contactPerson,
        email: client.email,
        phone: client.phone,
        status: client.status,
        createdAt: client.createdAt.toISOString(),
        updatedAt: client.updatedAt.toISOString(),
        ...stats,
        categories,
        orders: linkedOrders,
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const session = await requireSession(OPERATOR_ROLES);
    const { id } = await context.params;
    const body = await req.json();

    const existing = await prisma.client.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Client not found" }, { status: 404 });
    }

    const input = validateCreateClientInput({
      name: body.name ?? existing.name,
      code: body.code ?? existing.code,
      contactPerson: body.contactPerson ?? existing.contactPerson,
      email: body.email ?? existing.email,
      phone: body.phone ?? existing.phone,
      status: body.status ?? existing.status,
    });

    if (input.nameKey !== existing.nameKey) {
      const duplicate = await prisma.client.findUnique({ where: { nameKey: input.nameKey } });
      if (duplicate) {
        return NextResponse.json({ error: "A client with this name already exists" }, { status: 409 });
      }
    }

    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const client = await executeAuditedCommand({
      execute: async (tx) => {
        const updated = await tx.client.update({
          where: { id },
          data: {
            name: input.name,
            nameKey: input.nameKey,
            code: input.code,
            contactPerson: input.contactPerson,
            email: input.email,
            phone: input.phone,
            status: input.status,
          },
        });
        if (input.name !== existing.name) {
          await tx.clientCategoryTargetTime.updateMany({
            where: { clientId: id },
            data: { clientName: input.name, clientNameKey: input.nameKey },
          });
          await tx.order.updateMany({
            where: { clientName: existing.name },
            data: { clientName: input.name },
          });
          await tx.mainOrder.updateMany({
            where: { clientName: existing.name },
            data: { clientName: input.name },
          });
        }
        return updated;
      },
      audit: (updated) => ({
        eventType: "client.updated",
        entityType: "Client",
        entityId: id,
        actorUserId: session.id,
        actorName: session.username,
        source: "api.clients",
        correlationId: requestId,
        requestId,
        reason: typeof body.reason === "string" ? body.reason : null,
        previousState: {
          name: existing.name,
          code: existing.code,
          status: existing.status,
        },
        newState: {
          name: updated.name,
          code: updated.code,
          status: updated.status,
        },
      }),
    });

    publishEvent("clients_updated", { clientId: id });

    return NextResponse.json({ client });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
