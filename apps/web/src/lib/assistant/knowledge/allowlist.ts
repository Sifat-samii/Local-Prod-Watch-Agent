import fs from "node:fs";
import path from "node:path";

/**
 * RAG allowlist — canonical docs only (frozen in docs/ADMIN-ASSISTANT.md).
 *
 * Only these files are indexed as source-of-truth knowledge. SQLite-era plans,
 * the MVP plan as sole workflow source, and stale db:push guidance are
 * deliberately excluded.
 */
export const ALLOWLISTED_DOC_PATHS = [
  "AGENTS.md",
  "README.md",
  "docs/WORKFLOW.md",
  "docs/ARCHITECTURE.md",
  "docs/IMPLEMENTATION-STATUS.md",
  "docs/ADMIN-METRICS.md",
  "docs/DATABASE-OPERATIONS.md",
] as const;

export type AllowlistedDocPath = (typeof ALLOWLISTED_DOC_PATHS)[number];

const ALLOWLIST_SET: ReadonlySet<string> = new Set(ALLOWLISTED_DOC_PATHS);

export function isAllowlistedDoc(docPath: string): boolean {
  return ALLOWLIST_SET.has(docPath.replaceAll("\\", "/"));
}

/**
 * Resolve the monorepo root at runtime. `next start` runs from apps/web, so we
 * walk up until we find a directory containing both AGENTS.md and docs/. Falls
 * back to two levels above cwd.
 */
let cachedRoot: string | null = null;

export function resolveRepoRoot(): string {
  if (cachedRoot) return cachedRoot;

  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const hasAgents = fs.existsSync(path.join(dir, "AGENTS.md"));
    const hasDocs = fs.existsSync(path.join(dir, "docs"));
    if (hasAgents && hasDocs) {
      cachedRoot = dir;
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  cachedRoot = path.resolve(process.cwd(), "..", "..");
  return cachedRoot;
}

export type AllowlistedDoc = {
  docPath: AllowlistedDocPath;
  absolutePath: string;
  content: string;
};

export function loadAllowlistedDocs(): AllowlistedDoc[] {
  const root = resolveRepoRoot();
  const docs: AllowlistedDoc[] = [];
  for (const docPath of ALLOWLISTED_DOC_PATHS) {
    const absolutePath = path.join(root, docPath);
    try {
      const content = fs.readFileSync(absolutePath, "utf8");
      docs.push({ docPath, absolutePath, content });
    } catch {
      // A missing doc is non-fatal; the assistant simply has less knowledge.
    }
  }
  return docs;
}
