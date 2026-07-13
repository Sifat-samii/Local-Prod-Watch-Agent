import crypto from "crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeSession, encodeSession, validateSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  checkLoginRateLimit,
  loginRateLimitKey,
  recordFailedLogin,
  recordSuccessfulLogin,
  resetLoginRateLimitsForTests,
} from "@/lib/login-rate-limit";
import { isSameOriginRequest, isUnsafeMethod } from "@/lib/request-security";
import { assertProductionSecrets, getProductionSecretIssues } from "@/lib/env-guard";
import { isSessionCookieSecure } from "@/lib/session-cookie";

function legacySessionToken(payload: object, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

describe("session security", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "test-secret";
  });

  it("accepts signed sessions before their embedded expiry", () => {
    const token = encodeSession(
      { id: "u1", username: "Admin 1", role: "admin" },
      new Date("2026-07-05T00:00:00Z").getTime()
    );

    expect(decodeSession(token, new Date("2026-07-06T00:00:00Z").getTime())).toEqual({
      id: "u1",
      username: "Admin 1",
      role: "admin",
    });
  });

  it("rejects expired or legacy signed sessions without embedded expiry", () => {
    const issuedAt = new Date("2026-07-05T00:00:00Z").getTime();
    const expired = encodeSession({ id: "u1", username: "Admin 1", role: "admin" }, issuedAt);
    const legacy = legacySessionToken({ id: "u1", username: "Admin 1", role: "admin" }, "test-secret");

    expect(decodeSession(expired, new Date("2026-07-20T00:00:00Z").getTime())).toBeNull();
    expect(decodeSession(legacy, issuedAt)).toBeNull();
  });

  it("rejects signed sessions for users missing from the current database", async () => {
    await expect(
      validateSessionUser({
        id: "missing-user-after-db-migration",
        username: "Old Shift Incharge",
        role: "shift_incharge",
      })
    ).resolves.toBeNull();
  });

  it("hydrates sessions from the current database role", async () => {
    const username = `Session Test ${crypto.randomUUID()}`;
    const user = await prisma.user.create({
      data: {
        username,
        passwordHash: "not-used",
        role: "shift_incharge",
      },
    });

    try {
      await expect(
        validateSessionUser({
          id: user.id,
          username: "Stale Username",
          role: "admin",
        })
      ).resolves.toEqual({
        id: user.id,
        username,
        role: "shift_incharge",
      });
    } finally {
      await prisma.user.delete({ where: { id: user.id } });
    }
  });

  it("rejects employee sessions when the current designation cannot log in", async () => {
    const employeeId = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const username = `Session Test Employee_${employeeId}`;
    const employee = await prisma.employee.create({
      data: {
        employeeId,
        name: "Session Test Employee",
        designation: "Graphic Designer",
      },
    });
    const user = await prisma.user.create({
      data: {
        username,
        passwordHash: "not-used",
        role: "admin",
      },
    });

    try {
      await expect(
        validateSessionUser({
          id: user.id,
          username,
          role: "admin",
        })
      ).resolves.toBeNull();
    } finally {
      await prisma.user.delete({ where: { id: user.id } });
      await prisma.employee.delete({ where: { id: employee.id } });
    }
  });
});

describe("request origin security", () => {
  it("allows same-origin unsafe requests and rejects cross-origin or missing-origin requests", () => {
    const sameOrigin = new NextRequest("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });
    const sameOriginReferer = new NextRequest("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { referer: "http://localhost:3000/shift-incharge/orders" },
    });
    const crossOrigin = new NextRequest("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { origin: "http://evil.test" },
    });
    const missingOrigin = new NextRequest("http://localhost:3000/api/orders", { method: "POST" });

    expect(isUnsafeMethod("POST")).toBe(true);
    expect(isUnsafeMethod("GET")).toBe(false);
    expect(isSameOriginRequest(sameOrigin)).toBe(true);
    expect(isSameOriginRequest(sameOriginReferer)).toBe(true);
    expect(isSameOriginRequest(crossOrigin)).toBe(false);
    expect(isSameOriginRequest(missingOrigin)).toBe(false);
  });

  it("allows requests when the browser origin matches the Host header (LAN dev access)", () => {
    const lanLogin = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "192.168.1.3:3000",
        origin: "http://192.168.1.3:3000",
      },
    });
    const lanReferer = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "192.168.1.3:3000",
        referer: "http://192.168.1.3:3000/login",
      },
    });

    expect(isSameOriginRequest(lanLogin)).toBe(true);
    expect(isSameOriginRequest(lanReferer)).toBe(true);
  });
});

describe("login rate limiting", () => {
  beforeEach(() => {
    resetLoginRateLimitsForTests();
  });

  it("blocks repeated failed attempts and clears after success", () => {
    const key = loginRateLimitKey("127.0.0.1", "Admin 1");
    const now = new Date("2026-07-05T00:00:00Z").getTime();

    for (let i = 0; i < 4; i++) {
      expect(recordFailedLogin(key, now + i).allowed).toBe(true);
    }

    expect(recordFailedLogin(key, now + 5).allowed).toBe(false);
    expect(checkLoginRateLimit(key, now + 6).allowed).toBe(false);

    recordSuccessfulLogin(key);
    expect(checkLoginRateLimit(key, now + 7).allowed).toBe(true);
  });
});

describe("session cookie security", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const originalCookieSecure = process.env.SESSION_COOKIE_SECURE;

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    if (originalCookieSecure === undefined) delete process.env.SESSION_COOKIE_SECURE;
    else process.env.SESSION_COOKIE_SECURE = originalCookieSecure;
  });

  it("disables Secure cookies for on-prem HTTP deployments", () => {
    process.env.NODE_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "http://192.168.0.112:3000";
    delete process.env.SESSION_COOKIE_SECURE;

    expect(isSessionCookieSecure()).toBe(false);
  });

  it("enables Secure cookies for HTTPS production deployments", () => {
    process.env.NODE_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "https://tracker.example.com";
    delete process.env.SESSION_COOKIE_SECURE;

    expect(isSessionCookieSecure()).toBe(true);
  });

  it("honors explicit SESSION_COOKIE_SECURE overrides", () => {
    process.env.NODE_ENV = "production";
    process.env.NEXT_PUBLIC_APP_URL = "https://tracker.example.com";
    process.env.SESSION_COOKIE_SECURE = "false";

    expect(isSessionCookieSecure()).toBe(false);
  });
});

describe("production env guard", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows development defaults", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SESSION_SECRET", "change-me-in-production");
    vi.stubEnv("AGENT_API_KEY", "dev-agent-key");
    expect(getProductionSecretIssues()).toEqual([]);
    expect(() => assertProductionSecrets()).not.toThrow();
  });

  it("rejects insecure production secrets", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SESSION_SECRET", "change-me-in-production");
    vi.stubEnv("AGENT_API_KEY", "dev-agent-key");
    expect(getProductionSecretIssues().length).toBeGreaterThan(0);
    expect(() => assertProductionSecrets()).toThrow(/SESSION_SECRET/);
  });
});

