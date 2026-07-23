import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { validateUpsertCategoryInput } from "@/lib/clients";
import { upsertClientCategoryTiming } from "@/lib/client-target-times";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/realtime";
import { executeAuditedCommand } from "@/lib/audit-event";
import { randomUUID } from "node:crypto";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const session = await requireSession(OPERATOR_ROLES);
    const { id } = await context.params;
    const body = await req.json();

    const client = await prisma.client.findUnique({ where: { id } });
    if (!client) {
      return NextResponse.json({ error: "Client not found" }, { status: 404 });
    }

    const input = validateUpsertCategoryInput({
      imageCategory: body.imageCategory,
      productionMinutesPerImage: body.productionMinutesPerImage,
      qcMinutesPerImage: body.qcMinutesPerImage,
    });

    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const category = await executeAuditedCommand({
      execute: (tx) => upsertClientCategoryTiming(tx, client, input),
      audit: (created) => ({
        eventType: "client.target_time_upserted",
        entityType: "ClientCategoryTargetTime",
        entityId: created.id,
        actorUserId: session.id,
        actorName: session.username,
        source: "api.clients.categories",
        correlationId: requestId,
        requestId,
        reason: typeof body.reason === "string" ? body.reason : null,
        newState: {
          clientId: id,
          imageCategory: created.imageCategory,
          targetMinutesPerImage: created.targetMinutesPerImage,
          productionMinutesPerImage: created.productionMinutesPerImage,
          qcMinutesPerImage: created.qcMinutesPerImage,
        },
      }),
    });

    publishEvent("target_times_updated", { clientId: id, categoryId: category.id });
    publishEvent("clients_updated", { clientId: id });

    return NextResponse.json({ category }, { status: 201 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
