import { getKnowledgeIndex, tokenize, type KnowledgeIndex } from "./index";
import type { DocChunk } from "./chunk";

/**
 * BM25 retrieval over the in-memory knowledge index. Deterministic and
 * Ollama-independent, so retrieval quality is unit-testable on its own.
 */

const K1 = 1.5;
const B = 0.75;

export type RetrievedChunk = DocChunk & { score: number };

export type RetrievalResult = {
  chunks: RetrievedChunk[];
  hasEvidence: boolean;
  builtAt: string;
};

export type RetrieveOptions = {
  topK?: number;
  /** Minimum best-score for the result to count as relevant evidence. */
  minScore?: number;
  index?: KnowledgeIndex;
};

function idf(docFreq: number, docCount: number): number {
  // BM25 idf with +1 floor so common terms never go negative.
  return Math.log(1 + (docCount - docFreq + 0.5) / (docFreq + 0.5));
}

export function retrieve(query: string, options: RetrieveOptions = {}): RetrievalResult {
  const { topK = 6, minScore = 1.0 } = options;
  const index = options.index ?? getKnowledgeIndex();
  const queryTerms = [...new Set(tokenize(query))];
  const totalChunks = index.chunks.length;

  if (queryTerms.length === 0 || totalChunks === 0) {
    return { chunks: [], hasEvidence: false, builtAt: index.builtAt };
  }

  const scored: RetrievedChunk[] = index.chunks.map((chunk) => {
    let score = 0;
    for (const term of queryTerms) {
      const tf = chunk.termFreq.get(term);
      if (!tf) continue;
      const termIdf = idf(index.docFreq.get(term) ?? 0, totalChunks);
      const denom = tf + K1 * (1 - B + (B * chunk.length) / (index.avgLength || 1));
      score += termIdf * ((tf * (K1 + 1)) / denom);
    }
    return { ...chunk, score };
  });

  const ranked = scored
    .filter((chunk) => chunk.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  const hasEvidence = ranked.length > 0 && ranked[0].score >= minScore;
  return { chunks: ranked, hasEvidence, builtAt: index.builtAt };
}
