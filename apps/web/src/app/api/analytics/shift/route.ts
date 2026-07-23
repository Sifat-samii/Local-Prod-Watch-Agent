import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { getEmployeeStats, getCurrentShift } from "@/lib/analytics";
import { prisma } from "@/lib/db";

export async function GET() {
  try {
    await requireSession(OPERATOR_ROLES);
    const search = "";
    const employees = await getEmployeeStats(search);

    const recentEvents = await prisma.fileEvent.findMany({
      take: 50,
      orderBy: { occurredAt: "desc" },
      include: { order: { select: { folderName: true } } },
    });

    const flags = await prisma.fileFlag.findMany({
      take: 30,
      orderBy: { createdAt: "desc" },
      include: { order: { select: { folderName: true } } },
    });

    const orders = await prisma.order.findMany({
      include: { workflowItems: { select: { status: true } } },
      orderBy: { registeredAt: "desc" },
    });

    const currentShift = await getCurrentShift();

    return NextResponse.json({ employees, recentEvents, flags, orders, currentShift });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
