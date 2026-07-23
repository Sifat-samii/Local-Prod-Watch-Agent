import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeSession } from "@/lib/auth";
import { verifySessionCookie } from "@/lib/edge-session";
import { getMiddlewareEnvStatus } from "@/lib/middleware-env";
import { isPublicPath, resolveMiddlewareAction } from "@/lib/middleware-policy";

describe("edge session verification", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "test-secret";
  });

  afterEach(() => {
    delete process.env.SESSION_SECRET;
  });

  it("accepts cookies signed by the Node auth encoder", async () => {
    const token = encodeSession(
      { id: "u1", username: "Admin 1", role: "admin" },
      new Date("2026-07-05T00:00:00Z").getTime()
    );

    await expect(
      verifySessionCookie(token, process.env.SESSION_SECRET, new Date("2026-07-06T00:00:00Z").getTime())
    ).resolves.toEqual({ role: "admin" });
  });

  it("returns null for missing secret without throwing", async () => {
    await expect(verifySessionCookie("payload.signature", undefined)).resolves.toBeNull();
  });

  it("returns null for tampered cookies without throwing", async () => {
    const token = encodeSession({ id: "u1", username: "Admin 1", role: "admin" });
    await expect(verifySessionCookie(`${token}x`, process.env.SESSION_SECRET)).resolves.toBeNull();
  });
});

describe("middleware env status", () => {
  const originalSessionSecret = process.env.SESSION_SECRET;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  afterEach(() => {
    if (originalSessionSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = originalSessionSecret;
    if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
  });

  it("reports missing production env vars without exposing values", () => {
    delete process.env.SESSION_SECRET;
    delete process.env.NEXT_PUBLIC_APP_URL;
    expect(getMiddlewareEnvStatus()).toEqual({
      sessionSecretConfigured: false,
      sessionSecretUsable: false,
      appUrlConfigured: false,
    });
  });

  it("flags insecure session secrets as unusable", () => {
    process.env.SESSION_SECRET = "dev-secret";
    process.env.NEXT_PUBLIC_APP_URL = "https://example.vercel.app";
    expect(getMiddlewareEnvStatus()).toEqual({
      sessionSecretConfigured: true,
      sessionSecretUsable: false,
      appUrlConfigured: true,
    });
  });
});

describe("middleware policy", () => {
  const adminSession = { role: "admin" as const };
  const shiftSession = { role: "shift_incharge" as const };
  const employeeSession = { role: "employee" as const };
  const accountsSession = { role: "accounts" as const };

  it("allows login and auth employee routes without a cookie", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/auth/login")).toBe(true);
    expect(isPublicPath("/api/auth/employee")).toBe(true);
    expect(isPublicPath("/api/auth/session")).toBe(true);
    expect(
      resolveMiddlewareAction({
        pathname: "/login",
        method: "GET",
        hasSessionCookie: false,
        session: null,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "next" });
  });

  it("lets realtime auth endpoints decide anonymous behavior", () => {
    expect(isPublicPath("/api/sse")).toBe(true);
    expect(
      resolveMiddlewareAction({
        pathname: "/api/sse",
        method: "GET",
        hasSessionCookie: false,
        session: null,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "next" });
    expect(
      resolveMiddlewareAction({
        pathname: "/api/auth/session",
        method: "GET",
        hasSessionCookie: false,
        session: null,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "next" });
  });

  it("redirects anonymous page requests to login", () => {
    expect(
      resolveMiddlewareAction({
        pathname: "/shift-incharge/production",
        method: "GET",
        hasSessionCookie: false,
        session: null,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "redirect", pathname: "/login" });
  });

  it("returns 401 for anonymous API requests", () => {
    expect(
      resolveMiddlewareAction({
        pathname: "/api/orders",
        method: "GET",
        hasSessionCookie: false,
        session: null,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "json", status: 401, body: { error: "Unauthorized" } });
  });

  it("allows authenticated requests through middleware", () => {
    expect(
      resolveMiddlewareAction({
        pathname: "/admin/overview",
        method: "GET",
        hasSessionCookie: true,
        session: adminSession,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "next" });
  });

  it("redirects invalid cookies on protected pages without crashing", () => {
    expect(
      resolveMiddlewareAction({
        pathname: "/admin/overview",
        method: "GET",
        hasSessionCookie: true,
        session: null,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "redirect", pathname: "/login" });
  });

  it("keeps agent event routes public", () => {
    expect(isPublicPath("/api/events/ingest")).toBe(true);
    expect(isPublicPath("/api/events/agent-heartbeat")).toBe(true);
    expect(
      resolveMiddlewareAction({
        pathname: "/api/events/agent-heartbeat",
        method: "POST",
        hasSessionCookie: false,
        session: null,
        sameOriginUnsafeRequest: true,
      })
    ).toEqual({ type: "next" });
  });

  it("blocks cross-origin unsafe API mutations", () => {
    expect(
      resolveMiddlewareAction({
        pathname: "/api/orders",
        method: "POST",
        hasSessionCookie: true,
        session: adminSession,
        sameOriginUnsafeRequest: true,
      })
    ).toEqual({ type: "json", status: 403, body: { error: "Invalid request origin" } });
  });

  it("enforces role-specific dashboard boundaries", () => {
    expect(
      resolveMiddlewareAction({
        pathname: "/admin/overview",
        method: "GET",
        hasSessionCookie: true,
        session: shiftSession,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "redirect", pathname: "/shift-incharge/shift-dashboard" });

    expect(
      resolveMiddlewareAction({
        pathname: "/shift-incharge/production",
        method: "GET",
        hasSessionCookie: true,
        session: adminSession,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "redirect", pathname: "/admin/overview" });

    expect(
      resolveMiddlewareAction({
        pathname: "/employee/dashboard",
        method: "GET",
        hasSessionCookie: true,
        session: employeeSession,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "next" });

    expect(
      resolveMiddlewareAction({
        pathname: "/admin/overview",
        method: "GET",
        hasSessionCookie: true,
        session: employeeSession,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "redirect", pathname: "/employee/dashboard" });

    expect(
      resolveMiddlewareAction({
        pathname: "/employee/tasks",
        method: "GET",
        hasSessionCookie: true,
        session: shiftSession,
        sameOriginUnsafeRequest: false,
      })
    ).toEqual({ type: "redirect", pathname: "/shift-incharge/shift-dashboard" });
  });

  it("allows Accounts on SI pages and Admin Orders, blocks SI Orders/QC2 and other admin pages", () => {
    for (const pathname of [
      "/shift-incharge/shift-dashboard",
      "/shift-incharge/production",
      "/shift-incharge/clients",
      "/shift-incharge/time-tracking",
      "/shift-incharge/performance",
      "/admin/orders",
    ]) {
      expect(
        resolveMiddlewareAction({
          pathname,
          method: "GET",
          hasSessionCookie: true,
          session: accountsSession,
          sameOriginUnsafeRequest: false,
        })
      ).toEqual({ type: "next" });
    }

    for (const pathname of [
      "/shift-incharge/orders",
      "/shift-incharge/qc2",
      "/admin/overview",
      "/admin/qc2",
      "/admin/workflow",
    ]) {
      expect(
        resolveMiddlewareAction({
          pathname,
          method: "GET",
          hasSessionCookie: true,
          session: accountsSession,
          sameOriginUnsafeRequest: false,
        })
      ).toEqual({ type: "redirect", pathname: "/shift-incharge/shift-dashboard" });
    }
  });

  it("uses request.url compatible redirect targets", () => {
    const request = new NextRequest("https://example.vercel.app/shift-incharge/production");
    const action = resolveMiddlewareAction({
      pathname: "/shift-incharge/production",
      method: "GET",
      hasSessionCookie: false,
      session: null,
      sameOriginUnsafeRequest: false,
    });
    expect(action).toEqual({ type: "redirect", pathname: "/login" });
    expect(new URL("/login", request.url).toString()).toBe("https://example.vercel.app/login");
  });
});
