import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { listAgentStatuses } from "@/lib/agent-status";

export async function GET() {
  try {
    await requireSession(["admin"]);
    const agents = await listAgentStatuses();
    return NextResponse.json({ agents });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
