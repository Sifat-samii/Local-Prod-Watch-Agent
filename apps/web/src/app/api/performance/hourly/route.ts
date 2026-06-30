import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getCurrentShift, getHourlyReportForShift } from "@/lib/analytics";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/realtime";

export async function GET(req: NextRequest) {
  try {
    await requireSession(["shift_incharge", "admin"]);
    const shiftId = req.nextUrl.searchParams.get("shiftId");
    const current = await getCurrentShift();
    const id = shiftId ?? current?.id;
    if (!id) return NextResponse.json({ report: null });
    const report = await getHourlyReportForShift(id);
    return NextResponse.json({ report, currentShift: current });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await requireSession(["shift_incharge"]);
    const { id, complexEditExcused } = await req.json();
    const updated = await prisma.hourlyPerformance.update({
      where: { id },
      data: { complexEditExcused: !!complexEditExcused },
    });
    publishEvent("order_updated", { hourlyPerformanceId: updated.id });
    return NextResponse.json({ updated });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
