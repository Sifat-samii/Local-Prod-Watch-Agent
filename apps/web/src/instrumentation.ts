export async function register() {
  // Next.js loads instrumentation from the Edge middleware bundle on Vercel.
  // Node-only startup checks must not throw here or every request fails with
  // MIDDLEWARE_INVOCATION_FAILED.
  if (process.env.NEXT_RUNTIME === "edge") return;

  const { assertProductionSecrets } = await import("@/lib/env-guard");
  assertProductionSecrets();
}
