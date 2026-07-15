import { NextResponse } from "next/server";
import { requireAssistantSession } from "@/lib/assistant/security/permissions";
import { isAssistantEnabled } from "@/lib/assistant/config";
import { checkOllamaHealth } from "@/lib/assistant/ollama/client";

export const runtime = "nodejs";

export async function GET() {
  if (!isAssistantEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    await requireAssistantSession();
    const health = await checkOllamaHealth();
    return NextResponse.json(health);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
