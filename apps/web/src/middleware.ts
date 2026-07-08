import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { ADMIN_HOME, SHIFT_INCHARGE_HOME } from "@/lib/dashboard-routes";
import { isSameOriginRequest, isUnsafeMethod } from "@/lib/request-security";

const PUBLIC = [
  "/login",
  "/api/auth/login",
  "/api/auth/employee",
  "/api/events/ingest",
  "/api/events/agent-heartbeat",
];

function base64urlToString(value: string): string {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  return atob(padded);
}

function bytesToBase64url(bytes: ArrayBuffer): string {
  const binary = String.fromCharCode(...new Uint8Array(bytes));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function verifySessionCookie(raw: string, now = Date.now()): Promise<{ role: string } | null> {
  const [payload, signature] = raw.split(".");
  const secret = process.env.SESSION_SECRET;
  if (!payload || !signature || !secret) return null;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const expected = bytesToBase64url(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload))
  );
  if (signature !== expected) return null;

  try {
    const parsed = JSON.parse(base64urlToString(payload)) as { role?: string; exp?: number };
    if (!parsed.role || typeof parsed.exp !== "number" || parsed.exp <= now) return null;
    return { role: parsed.role };
  } catch {
    return null;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname.startsWith(p))) return NextResponse.next();
  if (pathname.startsWith("/api/events/")) return NextResponse.next();

  if (pathname.startsWith("/api/") && isUnsafeMethod(req.method) && !isSameOriginRequest(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const session = req.cookies.get("pt_session");
  if (!session && !pathname.startsWith("/api/auth/login")) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", req.url));
  }

  if (session) {
    const user = await verifySessionCookie(session.value);
    if (!user) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      return NextResponse.redirect(new URL("/login", req.url));
    }
    if (pathname.startsWith("/admin") && user.role !== "admin") {
      return NextResponse.redirect(new URL(SHIFT_INCHARGE_HOME, req.url));
    }
    if (pathname.startsWith("/shift-incharge") && user.role !== "shift_incharge") {
      return NextResponse.redirect(new URL(ADMIN_HOME, req.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
