import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";

export async function GET() {
  try {
    await requireSession(OPERATOR_ROLES);
    return NextResponse.json(
      {
        error: "Hourly performance tracking is disabled. Use realtime dashboard data instead.",
      },
      { status: 410 }
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH() {
  try {
    await requireSession(["shift_incharge"]);
    return NextResponse.json(
      {
        error: "Hourly performance tracking is disabled.",
      },
      { status: 410 }
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
