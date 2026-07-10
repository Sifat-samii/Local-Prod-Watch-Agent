import type { NextRequest } from "next/server";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isUnsafeMethod(method: string): boolean {
  return UNSAFE_METHODS.has(method.toUpperCase());
}

function getExpectedRequestOrigin(req: NextRequest): string {
  const host = req.headers.get("host")?.trim();
  if (host) return `${req.nextUrl.protocol}//${host}`;
  return req.nextUrl.origin;
}

export function isSameOriginRequest(req: NextRequest): boolean {
  const expectedOrigin = getExpectedRequestOrigin(req);
  const origin = req.headers.get("origin");
  if (origin) return origin === expectedOrigin;

  const referer = req.headers.get("referer");
  if (!referer) return false;

  try {
    return new URL(referer).origin === expectedOrigin;
  } catch {
    return false;
  }
}

