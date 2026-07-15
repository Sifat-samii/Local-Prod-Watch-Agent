import { loadAllowlistedDocs } from "./allowlist";
import { chunkMarkdown, type DocChunk } from "./chunk";

/**
 * In-memory knowledge index (Phase 1: no DB, no pgvector). Built from the
 * allowlisted docs on first use and cached for the process. Admins can force a
 * rebuild via the health/reindex path.
 */

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "is", "are",
  "be", "as", "at", "by", "it", "this", "that", "with", "from", "how", "what",
  "when", "where", "which", "does", "do", "can", "i", "we", "you", "our",
]);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9_]+/g) ?? []).filter(
    (token) => token.length > 1 && !STOPWORDS.has(token)
  );
}

export type IndexedChunk = DocChunk & {
  tokens: string[];
  termFreq: Map<string, number>;
  length: number;
};

export type KnowledgeIndex = {
  builtAt: string;
  chunks: IndexedChunk[];
  docFreq: Map<string, number>;
  avgLength: number;
  docCount: number;
};

function buildIndex(): KnowledgeIndex {
  const docs = loadAllowlistedDocs();
  const chunks: IndexedChunk[] = [];
  const docFreq = new Map<string, number>();

  for (const doc of docs) {
    for (const chunk of chunkMarkdown(doc.docPath, doc.content)) {
      const tokens = tokenize(chunk.text);
      if (tokens.length === 0) continue;
      const termFreq = new Map<string, number>();
      for (const token of tokens) termFreq.set(token, (termFreq.get(token) ?? 0) + 1);
      for (const term of termFreq.keys()) docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
      chunks.push({ ...chunk, tokens, termFreq, length: tokens.length });
    }
  }

  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  return {
    builtAt: new Date().toISOString(),
    chunks,
    docFreq,
    avgLength: chunks.length ? totalLength / chunks.length : 0,
    docCount: docs.length,
  };
}

let cached: KnowledgeIndex | null = null;

export function getKnowledgeIndex(forceRebuild = false): KnowledgeIndex {
  if (forceRebuild || !cached) {
    cached = buildIndex();
  }
  return cached;
}

export function resetKnowledgeIndex(): void {
  cached = null;
}
