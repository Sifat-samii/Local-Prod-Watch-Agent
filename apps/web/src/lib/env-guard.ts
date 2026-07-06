const INSECURE_SESSION_SECRETS = new Set(["change-me-in-production", "dev-secret", "secret"]);
const INSECURE_AGENT_KEYS = new Set(["dev-agent-key", "change-me"]);

export function getProductionSecretIssues(): string[] {
  if (process.env.NODE_ENV !== "production") return [];

  const issues: string[] = [];
  const sessionSecret = process.env.SESSION_SECRET?.trim();
  if (!sessionSecret || INSECURE_SESSION_SECRETS.has(sessionSecret)) {
    issues.push("SESSION_SECRET must be set to a unique production value");
  }

  const agentKey = process.env.AGENT_API_KEY?.trim();
  if (!agentKey || INSECURE_AGENT_KEYS.has(agentKey)) {
    issues.push("AGENT_API_KEY must be set to a unique production value");
  }

  return issues;
}

export function assertProductionSecrets(): void {
  const issues = getProductionSecretIssues();
  if (issues.length > 0) {
    throw new Error(issues.join("; "));
  }
}
