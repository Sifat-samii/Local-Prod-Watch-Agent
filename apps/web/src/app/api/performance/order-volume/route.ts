import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { isValidWorkDate } from "@/lib/admin-filters";
import { formatWorkDate } from "@/lib/shift-window";
import { buildAvailableVsRegisteredVolume } from "@/lib/order-volume-comparison";

export async function GET(req: NextRequest) {
  try {
    await requireSession(OPERATOR_ROLES);
    const today = formatWorkDate(new Date());
    const fromDate = req.nextUrl.searchParams.get("fromDate")?.trim() || today;
    const toDate = req.nextUrl.searchParams.get("toDate")?.trim() || fromDate;

    if (!isValidWorkDate(fromDate) || !isValidWorkDate(toDate)) {
      return NextResponse.json({ error: "Invalid fromDate/toDate" }, { status: 400 });
    }

    const result = await buildAvailableVsRegisteredVolume({ fromDate, toDate });
    return NextResponse.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
