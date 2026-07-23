import { homeForRole } from "@/lib/dashboard-routes";
import type { EdgeSessionClaims } from "@/lib/edge-session";
import type { UserRole } from "@/lib/session-types";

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

function pathMatchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Roles allowed for a dashboard page path, or null when the path is not role-gated. */
export function rolesAllowedForPath(pathname: string): UserRole[] | null {
  if (pathMatchesPrefix(pathname, "/admin/orders")) return ["admin", "accounts"];
  if (pathname.startsWith("/admin")) return ["admin"];

  if (
    pathMatchesPrefix(pathname, "/shift-incharge/orders") ||
    pathMatchesPrefix(pathname, "/shift-incharge/qc2")
  ) {
    return ["shift_incharge"];
  }
  if (pathname.startsWith("/shift-incharge")) return ["shift_incharge", "accounts"];
  if (pathname.startsWith("/employee")) return ["employee"];
  return null;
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

  const allowedRoles = rolesAllowedForPath(pathname);
  if (allowedRoles && !allowedRoles.includes(session.role)) {
    return { type: "redirect", pathname: homeForRole(session.role) };
  }

  return { type: "next" };
}
