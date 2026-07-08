import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getClientOrderStats,
  getGlobalClientSummary,
  validateCreateClientInput,
} from "@/lib/clients";
import { publishEvent } from "@/lib/realtime";

export async function GET(req: NextRequest) {
  try {
    await requireSession(["shift_incharge", "admin"]);
    const search = req.nextUrl.searchParams.get("search")?.trim().toLowerCase();

    const clients = await prisma.client.findMany({
      orderBy: { name: "asc" },
      include: {
        categoryTargetTimes: {
          select: { id: true },
        },
      },
    });

    const filtered = search
      ? clients.filter(
          (c) =>
            c.name.toLowerCase().includes(search) ||
            c.code?.toLowerCase().includes(search) ||
            c.nameKey.includes(search)
        )
      : clients;

    const rows = await Promise.all(
      filtered.map(async (client) => {
        const stats = await getClientOrderStats(prisma, client.nameKey);
        return {
          id: client.id,
          name: client.name,
          code: client.code,
          status: client.status,
          categoriesCount: client.categoryTargetTimes.length,
          ...stats,
          createdAt: client.createdAt.toISOString(),
        };
      })
    );

    const summary = await getGlobalClientSummary(prisma);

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
    await requireSession(["shift_incharge", "admin"]);
    const body = await req.json();
    const input = validateCreateClientInput(body);

    const existing = await prisma.client.findUnique({ where: { nameKey: input.nameKey } });
    if (existing) {
      return NextResponse.json({ error: "A client with this name already exists" }, { status: 409 });
    }

    const client = await prisma.client.create({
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

    publishEvent("clients_updated", { clientId: client.id });

    return NextResponse.json({ client }, { status: 201 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
