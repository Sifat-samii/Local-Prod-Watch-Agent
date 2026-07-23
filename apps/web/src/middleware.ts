import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionCookie } from "@/lib/edge-session";
import { getMiddlewareEnvStatus } from "@/lib/middleware-env";
import { resolveMiddlewareAction } from "@/lib/middleware-policy";
import { isSameOriginRequest, isUnsafeMethod } from "@/lib/request-security";

function toResponse(action: ReturnType<typeof resolveMiddlewareAction>, requestUrl: string) {
  if (action.type === "next") return NextResponse.next();
  if (action.type === "redirect") {
    return NextResponse.redirect(new URL(action.pathname, requestUrl));
  }
  return NextResponse.json(action.body, { status: action.status });
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const envStatus = getMiddlewareEnvStatus();

  const sessionCookie = req.cookies.get(SESSION_COOKIE_NAME);
  const session =
    sessionCookie && envStatus.sessionSecretConfigured
      ? await verifySessionCookie(sessionCookie.value, process.env.SESSION_SECRET)
      : null;

  const action = resolveMiddlewareAction({
    pathname,
    method: req.method,
    hasSessionCookie: Boolean(sessionCookie?.value),
    session,
    sameOriginUnsafeRequest:
      pathname.startsWith("/api/") && isUnsafeMethod(req.method) && !isSameOriginRequest(req),
  });

  return toResponse(action, req.url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
