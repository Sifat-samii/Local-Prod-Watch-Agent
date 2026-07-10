const INSECURE_SESSION_SECRETS = new Set(["change-me-in-production", "dev-secret", "secret"]);

export type MiddlewareEnvStatus = {
  sessionSecretConfigured: boolean;
  sessionSecretUsable: boolean;
  appUrlConfigured: boolean;
};

export function getMiddlewareEnvStatus(): MiddlewareEnvStatus {
  const sessionSecret = process.env.SESSION_SECRET?.trim() ?? "";
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() ?? "";

  return {
    sessionSecretConfigured: sessionSecret.length > 0,
    sessionSecretUsable: sessionSecret.length > 0 && !INSECURE_SESSION_SECRETS.has(sessionSecret),
    appUrlConfigured: appUrl.length > 0,
  };
}
