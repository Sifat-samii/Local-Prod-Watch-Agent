import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { resolveAdminFiltersFromRequest } from "@/lib/admin-filters";
import {
  approvedOvertimeToCsv,
  buildAdminOvertimeReport,
} from "@/lib/admin-overtime";

export async function GET(req: NextRequest) {
  try {
    await requireSession(["admin"]);
    const parsed = await resolveAdminFiltersFromRequest(req.nextUrl.searchParams);
    if (parsed.error) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const report = await buildAdminOvertimeReport(parsed, "approved");
    const csv = approvedOvertimeToCsv(report.sessions);
    const filename = `overtime-approved-${parsed.filters.workDate}.csv`;

    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
