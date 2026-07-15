import { NextResponse, type NextRequest } from "next/server";
import { requireAssistantSession } from "@/lib/assistant/security/permissions";
import { isAssistantEnabled } from "@/lib/assistant/config";
import { ChatRequestSchema } from "@/lib/assistant/schema";
import { answerAssistantChat } from "@/lib/assistant/answer-chat";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!isAssistantEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    const user = await requireAssistantSession();

    const body = await req.json().catch(() => null);
    const parsed = ChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await answerAssistantChat({
      user,
      message: parsed.data.message,
      mode: parsed.data.mode,
      filters: parsed.data.context?.filters,
    });
    return NextResponse.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
