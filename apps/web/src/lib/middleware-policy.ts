import { ADMIN_HOME, SHIFT_INCHARGE_HOME } from "@/lib/dashboard-routes";
import type { EdgeSessionClaims } from "@/lib/edge-session";

export const PUBLIC_PATH_PREFIXES = [
  "/login",
  "/api/auth/login",
  "/api/auth/employee",
  "/api/auth/session",
  "/api/sse",
  "/api/events/ingest",
  "/api/events/agent-heartbeat",
] as const;

export type MiddlewareAction =
  | { type: "next" }
  | { type: "redirect"; pathname: string }
  | { type: "json"; status: number; body: { error: string } };

export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  if (pathname.startsWith("/api/events/")) return true;
  return false;
}

export function resolveMiddlewareAction(input: {
  pathname: string;
  method: string;
  hasSessionCookie: boolean;
  session: EdgeSessionClaims | null;
  sameOriginUnsafeRequest: boolean;
}): MiddlewareAction {
  const { pathname, hasSessionCookie, session, sameOriginUnsafeRequest } = input;

  if (isPublicPath(pathname)) return { type: "next" };

  if (pathname.startsWith("/api/") && sameOriginUnsafeRequest) {
    return { type: "json", status: 403, body: { error: "Invalid request origin" } };
  }

  if (!hasSessionCookie) {
    if (pathname.startsWith("/api/")) {
      return { type: "json", status: 401, body: { error: "Unauthorized" } };
    }
    return { type: "redirect", pathname: "/login" };
  }

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return { type: "json", status: 401, body: { error: "Unauthorized" } };
    }
    return { type: "redirect", pathname: "/login" };
  }

  if (pathname.startsWith("/admin") && session.role !== "admin") {
    return { type: "redirect", pathname: SHIFT_INCHARGE_HOME };
  }

  if (pathname.startsWith("/shift-incharge") && session.role !== "shift_incharge") {
    return { type: "redirect", pathname: ADMIN_HOME };
  }

  return { type: "next" };
}
