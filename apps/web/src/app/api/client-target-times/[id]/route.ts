import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { validateUpsertCategoryInput } from "@/lib/clients";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/realtime";
import { executeAuditedCommand } from "@/lib/audit-event";
import { randomUUID } from "node:crypto";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const session = await requireSession(OPERATOR_ROLES);
    const { id } = await context.params;
    const body = await req.json();

    const existing = await prisma.clientCategoryTargetTime.findUnique({
      where: { id },
      include: { client: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "Category timing not found" }, { status: 404 });
    }

    const input = validateUpsertCategoryInput({
      imageCategory: body.imageCategory ?? existing.imageCategory,
      productionMinutesPerImage:
        body.productionMinutesPerImage ??
        existing.productionMinutesPerImage ??
        existing.targetMinutesPerImage / 2,
      qcMinutesPerImage:
        body.qcMinutesPerImage ?? existing.qcMinutesPerImage ?? existing.targetMinutesPerImage / 2,
    });

    if (input.imageCategoryKey !== existing.imageCategoryKey) {
      const duplicate = await prisma.clientCategoryTargetTime.findUnique({
        where: {
          clientNameKey_imageCategoryKey: {
            clientNameKey: existing.clientNameKey,
            imageCategoryKey: input.imageCategoryKey,
          },
        },
      });
      if (duplicate && duplicate.id !== id) {
        return NextResponse.json({ error: "This category already exists for the client" }, { status: 409 });
      }
    }

    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const category = await executeAuditedCommand({
      execute: (tx) =>
        tx.clientCategoryTargetTime.update({
          where: { id },
          data: {
            imageCategory: input.imageCategory,
            imageCategoryKey: input.imageCategoryKey,
            targetMinutesPerImage: input.targetMinutesPerImage,
            productionMinutesPerImage: input.productionMinutesPerImage,
            qcMinutesPerImage: input.qcMinutesPerImage,
          },
        }),
      audit: (updated) => ({
        eventType: "client.target_time_updated",
        entityType: "ClientCategoryTargetTime",
        entityId: id,
        actorUserId: session.id,
        actorName: session.username,
        source: "api.client-target-times",
        correlationId: requestId,
        requestId,
        reason: typeof body.reason === "string" ? body.reason : null,
        previousState: {
          imageCategory: existing.imageCategory,
          targetMinutesPerImage: existing.targetMinutesPerImage,
          productionMinutesPerImage: existing.productionMinutesPerImage,
          qcMinutesPerImage: existing.qcMinutesPerImage,
        },
        newState: {
          imageCategory: updated.imageCategory,
          targetMinutesPerImage: updated.targetMinutesPerImage,
          productionMinutesPerImage: updated.productionMinutesPerImage,
          qcMinutesPerImage: updated.qcMinutesPerImage,
        },
      }),
    });

    publishEvent("target_times_updated", { categoryId: category.id, clientId: existing.clientId });
    publishEvent("clients_updated", { clientId: existing.clientId });

    return NextResponse.json({ category });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
