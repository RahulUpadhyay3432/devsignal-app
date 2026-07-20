// POST /api/dev/embed-cases — embed the case-study corpus into
// lib/knowledge/case-embeddings.json, turning on / refreshing semantic retrieval.
//
// INCREMENTAL: re-embeds only NEW or CHANGED cases (by a content hash), reusing
// existing vectors otherwise, so re-running after adding 30 cases costs 30 calls,
// not the whole corpus. Pass ?force=1 to re-embed everything (e.g. model change).
//
// DEV-ONLY (refuses on production unless ALLOW_DEV_RESET=true), and a no-op unless an
// embedding key (OPENAI_API_KEY or JINA_API_KEY) is set. Run locally after adding
// cases, then commit the generated JSON so production uses it. Without a key the
// retriever falls back to deterministic tag matching, so nothing is blocked.

import { NextRequest, NextResponse } from "next/server";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { CASE_STUDIES } from "@/lib/knowledge/case-studies";
import { embedText, caseStudyText, expectedEmbedModel } from "@/lib/knowledge/embeddings";

export const maxDuration = 120;

const hashOf = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);

interface EmbFile { _model?: string; _count?: number; _hashes?: Record<string, string>; vectors?: Record<string, number[]> }

export async function POST(req: NextRequest): Promise<Response> {
  const isDev = process.env.NODE_ENV !== "production";
  if (!isDev && process.env.ALLOW_DEV_RESET !== "true") {
    return NextResponse.json({ error: "Not available in production." }, { status: 403 });
  }
  const model = expectedEmbedModel();
  if (!model) {
    return NextResponse.json({ error: "No embedding key set (OPENAI_API_KEY or JINA_API_KEY). Tag-match retrieval is active without one." }, { status: 400 });
  }

  const force = new URL(req.url).searchParams.get("force") === "1";
  const file = path.join(process.cwd(), "lib", "knowledge", "case-embeddings.json");

  // Load existing vectors so we only embed what changed (unless forced or model changed).
  let prev: EmbFile = {};
  try { prev = JSON.parse(await readFile(file, "utf8")) as EmbFile; } catch { prev = {}; }
  const reusable = !force && prev._model === model;
  const prevVectors = reusable ? (prev.vectors ?? {}) : {};
  const prevHashes = reusable ? (prev._hashes ?? {}) : {};

  const vectors: Record<string, number[]> = {};
  const hashes: Record<string, string> = {};
  let embedded = 0, reused = 0;

  for (const c of CASE_STUDIES) {
    const h = hashOf(caseStudyText(c));
    hashes[c.id] = h;
    if (prevHashes[c.id] === h && Array.isArray(prevVectors[c.id])) {
      vectors[c.id] = prevVectors[c.id];
      reused++;
      continue;
    }
    const emb = await embedText(caseStudyText(c));
    if (!emb) return NextResponse.json({ error: `Embedding failed for ${c.id}.` }, { status: 502 });
    vectors[c.id] = emb.vector;
    embedded++;
  }

  const out = { _model: model, _count: CASE_STUDIES.length, _hashes: hashes, vectors };
  await writeFile(file, JSON.stringify(out), "utf8");

  return NextResponse.json({ ok: true, model, total: CASE_STUDIES.length, embedded, reused });
}
