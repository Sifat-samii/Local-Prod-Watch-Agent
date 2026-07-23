import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import {
  getOvertimeSessionsForWorkDate,
  serializeOvertimeSession,
  startManualOvertimeSession,
} from "@/lib/overtime-tracking";
import { getShifts } from "@/lib/analytics";
import { getCurrentShiftFromHour } from "@/lib/performance";
import { getShiftWindow } from "@/lib/shift-window";

export async function GET(req: NextRequest) {
  try {
    await requireSession(OPERATOR_ROLES);
    const workDateParam = req.nextUrl.searchParams.get("date");
    const shiftIdParam = req.nextUrl.searchParams.get("shiftId");

    let workDate = workDateParam;
    if (!workDate) {
      const shifts = await getShifts();
      const shift = shiftIdParam
        ? shifts.find((s) => s.id === shiftIdParam)
        : getCurrentShiftFromHour(new Date().getHours(), shifts);
      if (!shift) {
        return NextResponse.json({ error: "No shift configured" }, { status: 503 });
      }
      workDate = getShiftWindow(new Date(), shift).workDate;
    }

    const sessions = await getOvertimeSessionsForWorkDate(workDate);
    return NextResponse.json({
      workDate,
      sessions: sessions.map(serializeOvertimeSession),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireSession(OPERATOR_ROLES);
    const body = (await req.json()) as { employeeId?: string; employeeName?: string };
    if (!body.employeeId || !body.employeeName) {
      return NextResponse.json({ error: "employeeId and employeeName required" }, { status: 400 });
    }
    const session = await startManualOvertimeSession(body.employeeId, body.employeeName);
    return NextResponse.json({ session: serializeOvertimeSession({ ...session, activities: [] }) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
