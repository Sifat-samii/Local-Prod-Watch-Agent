import type { UserRole } from "./session-types";

export const SESSION_COOKIE_NAME = "pt_session";

export type EdgeSessionClaims = {
  role: UserRole;
};

function base64urlToString(value: string): string {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  return atob(padded);
}

function bytesToBase64url(bytes: ArrayBuffer): string {
  const bytesArray = new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < bytesArray.length; i += 1) {
    binary += String.fromCharCode(bytesArray[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function verifySessionCookie(
  raw: string,
  secret: string | undefined,
  now = Date.now()
): Promise<EdgeSessionClaims | null> {
  const [payload, signature] = raw.split(".");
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
    if (
      parsed.role !== "admin" &&
      parsed.role !== "shift_incharge" &&
      parsed.role !== "employee" &&
      parsed.role !== "accounts"
    ) {
      return null;
    }
    if (typeof parsed.exp !== "number" || parsed.exp <= now) return null;
    return { role: parsed.role };
  } catch {
    return null;
  }
}
