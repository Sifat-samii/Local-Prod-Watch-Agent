import crypto from "crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decodeSession, encodeSession } from "@/lib/auth";
import {
  checkLoginRateLimit,
  loginRateLimitKey,
  recordFailedLogin,
  recordSuccessfulLogin,
  resetLoginRateLimitsForTests,
} from "@/lib/login-rate-limit";
import { isSameOriginRequest, isUnsafeMethod } from "@/lib/request-security";
import { assertProductionSecrets, getProductionSecretIssues } from "@/lib/env-guard";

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

describe("production env guard", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSessionSecret = process.env.SESSION_SECRET;
  const originalAgentKey = process.env.AGENT_API_KEY;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    process.env.SESSION_SECRET = originalSessionSecret;
    process.env.AGENT_API_KEY = originalAgentKey;
  });

  it("allows development defaults", () => {
    process.env.NODE_ENV = "development";
    process.env.SESSION_SECRET = "change-me-in-production";
    process.env.AGENT_API_KEY = "dev-agent-key";
    expect(getProductionSecretIssues()).toEqual([]);
    expect(() => assertProductionSecrets()).not.toThrow();
  });

  it("rejects insecure production secrets", () => {
    process.env.NODE_ENV = "production";
    process.env.SESSION_SECRET = "change-me-in-production";
    process.env.AGENT_API_KEY = "dev-agent-key";
    expect(getProductionSecretIssues().length).toBeGreaterThan(0);
    expect(() => assertProductionSecrets()).toThrow(/SESSION_SECRET/);
  });
});

