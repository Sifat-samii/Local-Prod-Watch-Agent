import { requireSession } from "@/lib/auth";
import type { SessionUser } from "@/lib/session-types";

/**
 * Assistant access control. Phase 1 is admin-only. Later phases can widen this to
 * mapped scopes (e.g. shift_incharge), but auth always runs BEFORE any retrieval
 * or tool call.
 */
export const ASSISTANT_PERMISSION = "assistant:admin" as const;

export async function requireAssistantSession(): Promise<SessionUser> {
  return requireSession(["admin"]);
}
