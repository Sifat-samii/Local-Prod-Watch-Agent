import type { AllowlistedDocPath } from "./allowlist";

/**
 * Markdown chunker. Splits a document by its heading structure so each chunk is
 * a coherent, citable section. Heading path is retained for citations, e.g.
 * "Current Workflow Conventions".
 */

export type DocChunk = {
  id: string;
  docPath: AllowlistedDocPath;
  /** Nearest heading text for the chunk, used as the citation section. */
  section: string;
  /** Full heading breadcrumb, e.g. "Workflow > QC2". */
  headingPath: string;
  text: string;
};

const MAX_CHUNK_CHARS = 1_600;

type HeadingFrame = { level: number; title: string };

function breadcrumb(stack: HeadingFrame[]): string {
  return stack.map((frame) => frame.title).join(" > ");
}

function pushChunk(
  chunks: DocChunk[],
  docPath: AllowlistedDocPath,
  stack: HeadingFrame[],
  buffer: string[]
): void {
  const text = buffer.join("\n").trim();
  if (!text) return;
  const section = stack.length ? stack[stack.length - 1].title : "(intro)";
  const headingPath = stack.length ? breadcrumb(stack) : "(intro)";

  // Hard-split oversized sections so no single chunk dominates the prompt.
  const parts: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (current.length + line.length + 1 > MAX_CHUNK_CHARS && current) {
      parts.push(current);
      current = "";
    }
    current += (current ? "\n" : "") + line;
  }
  if (current) parts.push(current);

  parts.forEach((part, partIndex) => {
    chunks.push({
      id: `${docPath}#${chunks.length}-${partIndex}`,
      docPath,
      section,
      headingPath,
      text: part,
    });
  });
}

export function chunkMarkdown(docPath: AllowlistedDocPath, content: string): DocChunk[] {
  const chunks: DocChunk[] = [];
  const stack: HeadingFrame[] = [];
  let buffer: string[] = [];
  let inFence = false;

  for (const line of content.split(/\r?\n/)) {
    const fenceMatch = /^\s*```/.test(line);
    if (fenceMatch) inFence = !inFence;

    const headingMatch = !inFence ? line.match(/^(#{1,6})\s+(.*)$/) : null;
    if (headingMatch) {
      pushChunk(chunks, docPath, stack, buffer);
      buffer = [];
      const level = headingMatch[1].length;
      const title = headingMatch[2].trim();
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, title });
      continue;
    }
    buffer.push(line);
  }
  pushChunk(chunks, docPath, stack, buffer);
  return chunks;
}
