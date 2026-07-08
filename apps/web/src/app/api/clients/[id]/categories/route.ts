import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { validateUpsertCategoryInput } from "@/lib/clients";
import { upsertClientCategoryTiming } from "@/lib/client-target-times";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/realtime";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, context: RouteContext) {
  try {
    await requireSession(["shift_incharge", "admin"]);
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

    const category = await upsertClientCategoryTiming(prisma, client, input);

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
