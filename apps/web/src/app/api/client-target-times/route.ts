import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { prisma } from "@/lib/db";

export async function GET() {
  try {
    await requireSession(OPERATOR_ROLES);
    const targetTimes = await prisma.clientCategoryTargetTime.findMany({
      orderBy: [{ clientName: "asc" }, { imageCategory: "asc" }],
      select: {
        id: true,
        clientName: true,
        imageCategory: true,
        targetMinutesPerImage: true,
        productionMinutesPerImage: true,
        qcMinutesPerImage: true,
      },
    });
    return NextResponse.json({ targetTimes });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
