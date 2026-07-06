export async function register() {
  const { assertProductionSecrets } = await import("@/lib/env-guard");
  assertProductionSecrets();
}
