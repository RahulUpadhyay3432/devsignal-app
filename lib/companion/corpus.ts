// Companion corpus loader.
// The corpus is tiny (a handful of real DevTool GTM precedents), so we read the
// whole markdown file and hand it verbatim to the one LLM call. No parsing into
// typed entries, no retrieval — the model does the selection.

import { readFile } from "node:fs/promises";
import path from "node:path";

const CORPUS_PATH = path.join(process.cwd(), "docs", "DevSignal_Case_Studies.md");

export interface Corpus {
  /** Raw markdown text, passed verbatim into the LLM prompt. */
  text: string;
  /** Count of `### N.` entry headings — sanity/logging only. */
  entryCount: number;
}

/**
 * Read the case-study corpus from docs/DevSignal_Case_Studies.md.
 * Works under `next dev` (the test + eyeball path). If this is ever deployed,
 * docs/ may need outputFileTracingIncludes in next.config — out of scope for v1.
 */
export async function loadCorpus(): Promise<Corpus> {
  const text = await readFile(CORPUS_PATH, "utf8");
  const entryCount = (text.match(/^### \d+\./gm) ?? []).length;
  return { text, entryCount };
}
