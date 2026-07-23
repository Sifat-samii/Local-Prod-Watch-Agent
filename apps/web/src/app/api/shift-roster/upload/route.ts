import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { FLOOR_LEAD_ROLES } from "@/lib/role-access";
import { prisma } from "@/lib/db";
import { importWeeklyShiftRoster } from "@/lib/weekly-shift-roster-import";
import { publishEvent } from "@/lib/realtime";
import { randomUUID } from "node:crypto";

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession(FLOOR_LEAD_ROLES);

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "CSV file is required" }, { status: 400 });
    }

    const roleParam = (formData.get("role") as string | null) ?? "next";
    if (roleParam !== "next" && roleParam !== "active") {
      return NextResponse.json({ error: "role must be active or next" }, { status: 400 });
    }

    const csv = await file.text();
    const result = await importWeeklyShiftRoster(prisma, csv, {
      role: roleParam,
      sourceFileName: file.name,
      audit: {
        actorUserId: session.id,
        actorName: session.username,
        requestId: req.headers.get("x-request-id") ?? randomUUID(),
        reason:
          typeof formData.get("reason") === "string"
            ? String(formData.get("reason"))
            : null,
      },
    });

    publishEvent("shift_roster_updated", result);

    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
