import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { prisma } from "@/lib/db";
import {
  computeClientOrderStats,
  isActiveOrderStatus,
  validateCreateClientInput,
} from "@/lib/clients";
import { publishEvent } from "@/lib/realtime";
import { executeAuditedCommand } from "@/lib/audit-event";
import { randomUUID } from "node:crypto";

export async function GET(req: NextRequest) {
  try {
    await requireSession(OPERATOR_ROLES);
    const search = req.nextUrl.searchParams.get("search")?.trim().toLowerCase();

    const clients = await prisma.client.findMany({
      orderBy: { name: "asc" },
      include: {
        categoryTargetTimes: {
          select: { id: true },
        },
      },
    });
    const orders = await prisma.order.findMany({
      where: { clientName: { not: null } },
      select: { clientName: true, status: true, registeredAt: true },
    });

    const filtered = search
      ? clients.filter(
          (c) =>
            c.name.toLowerCase().includes(search) ||
            c.code?.toLowerCase().includes(search) ||
            c.nameKey.includes(search)
        )
      : clients;

    const rows = filtered.map((client) => ({
      id: client.id,
      name: client.name,
      code: client.code,
      status: client.status,
      categoriesCount: client.categoryTargetTimes.length,
      ...computeClientOrderStats(client.nameKey, orders),
      createdAt: client.createdAt.toISOString(),
    }));

    const summary = {
      totalClients: clients.length,
      totalCategories: clients.reduce((sum, client) => sum + client.categoryTargetTimes.length, 0),
      totalOrdersLinked: orders.length,
      activeOrders: orders.filter((o) => isActiveOrderStatus(o.status)).length,
    };

    return NextResponse.json({ clients: rows, summary });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession(OPERATOR_ROLES);
    const body = await req.json();
    const input = validateCreateClientInput(body);

    const existing = await prisma.client.findUnique({ where: { nameKey: input.nameKey } });
    if (existing) {
      return NextResponse.json({ error: "A client with this name already exists" }, { status: 409 });
    }

    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const client = await executeAuditedCommand({
      execute: (tx) =>
        tx.client.create({
          data: {
            name: input.name,
            nameKey: input.nameKey,
            code: input.code,
            contactPerson: input.contactPerson,
            email: input.email,
            phone: input.phone,
            status: input.status,
          },
        }),
      audit: (created) => ({
        eventType: "client.created",
        entityType: "Client",
        entityId: created.id,
        actorUserId: session.id,
        actorName: session.username,
        source: "api.clients",
        correlationId: requestId,
        requestId,
        reason: typeof body.reason === "string" ? body.reason : null,
        newState: {
          name: created.name,
          code: created.code,
          status: created.status,
        },
      }),
    });

    publishEvent("clients_updated", { clientId: client.id });

    return NextResponse.json({ client }, { status: 201 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
