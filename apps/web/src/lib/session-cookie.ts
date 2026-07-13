const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

export type SessionCookieAttributes = {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  maxAge: number;
  path: "/";
};

/**
 * Session cookies must only use Secure on HTTPS deployments.
 * Browsers reject Secure cookies over plain HTTP (except localhost), which breaks
 * on-prem LAN access when NODE_ENV is production.
 */
export function isSessionCookieSecure(): boolean {
  const explicit = process.env.SESSION_COOKIE_SECURE?.trim().toLowerCase();
  if (explicit === "true") return true;
  if (explicit === "false") return false;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrl) {
    try {
      return new URL(appUrl).protocol === "https:";
    } catch {
      // Fall through to NODE_ENV default when APP URL is malformed.
    }
  }

  return process.env.NODE_ENV === "production";
}

export function getSessionCookieAttributes(maxAge = SESSION_MAX_AGE): SessionCookieAttributes {
  return {
    httpOnly: true,
    secure: isSessionCookieSecure(),
    sameSite: "lax",
    maxAge,
    path: "/",
  };
}
