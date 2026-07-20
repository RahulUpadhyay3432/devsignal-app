// POST /api/dev/draft-case  { url }
// Read a case-study article (via Jina) and extract a CaseStudy DRAFT for review.
// The accelerator for scaling the corpus: paste a URL, get a structured draft to
// verify before adding to case-studies.json. DEV-ONLY.
//
// Honesty: the model drafts ONLY from the page content, never invents companies or
// numbers; a human verifies the facts + that the source supports them before adding.

import { NextRequest, NextResponse } from "next/server";
import { readUrl } from "@/lib/providers/jina";
import { route, parseJSON, GTM_PERSONA } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";

export const maxDuration = 60;

const CHALLENGES = "awareness | search | community | activation | prioritization | intent | competitive";
const MOTIONS = "PLG | sales-led | community | content";

export async function POST(req: NextRequest): Promise<Response> {
  const isDev = process.env.NODE_ENV !== "production";
  if (!isDev && process.env.ALLOW_DEV_RESET !== "true") {
    return NextResponse.json({ error: "Not available in production." }, { status: 403 });
  }

  let body: { url?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid body." }, { status: 400 }); }
  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (!/^https?:\/\//i.test(url)) return NextResponse.json({ error: "A http(s) url is required." }, { status: 400 });

  const page = await readUrl(url, process.env.JINA_API_KEY).catch(() => null);
  if (!page?.content) return NextResponse.json({ error: "Could not read that URL." }, { status: 502 });

  const system = `${GTM_PERSONA}\n\n${UNTRUSTED_GUARD}\n\nYou extract ONE go-to-market case study from an article, for a library the product reasons from. Use ONLY facts stated in the article. Never invent companies, plays, or numbers. If a number isn't in the text, omit it rather than guess. Keep it specific and transferable. Return JSON only.`;

  const user = `Article (${url}):\n${fenceUntrusted(page.content.slice(0, 9000))}\n\nReturn ONLY this JSON:
{
  "id": "company-short-slug",
  "company": "Company name",
  "space": "the category they play in",
  "motion": "one of: ${MOTIONS}",
  "challenge": "the single best-fit of: ${CHALLENGES}",
  "summary": "one line: who they are",
  "play": "what they ACTUALLY did — the transferable GTM move, 2-4 sentences, specific",
  "outcome": "the verifiable result with any real numbers stated in the article",
  "tags": ["challenge", "motion", "industry", "and 4-7 keywords for matching"]
}`;

  try {
    const res = await route({
      task: "synthesize",
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      responseFormat: "json",
      maxTokens: 700,
    });
    const draft = parseJSON<Record<string, unknown>>(res);
    return NextResponse.json({ ok: true, draft: { ...draft, sourceUrl: url } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Extraction failed." }, { status: 500 });
  }
}
