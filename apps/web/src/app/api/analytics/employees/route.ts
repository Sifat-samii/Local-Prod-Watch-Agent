import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getEmployeeStats } from "@/lib/analytics";

export async function GET(req: NextRequest) {
  try {
    await requireSession(["admin"]);
    const search = req.nextUrl.searchParams.get("search") ?? undefined;
    const employees = await getEmployeeStats(search);
    return NextResponse.json({ employees });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
