// POST /api/auto-detect
// Phase 1 orchestrator: GitHub URL → pre-populated form data.
// Runs in ~2-4 seconds (parallel GitHub fetch + optional LLM call).
//
// Request body: { repoUrl, githubPat?, llmProvider?, llmApiKey? }
// Response:     AutoDetectResult | { error, code }

import { NextRequest, NextResponse } from "next/server";
import { detectFromUrl } from "@/lib/auto-detect";
import type { LLMProvider } from "@/lib/types";

// Vercel edge function timeout budget
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  // ── Parse request ─────────────────────────────────────────────────────────
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body.", code: "BAD_REQUEST" },
      { status: 400 }
    );
  }

  const { repoUrl, githubPat, llmProvider, llmApiKey } = body as {
    repoUrl?: string;
    githubPat?: string;
    llmProvider?: LLMProvider;
    llmApiKey?: string;
  };

  if (!repoUrl || typeof repoUrl !== "string" || !repoUrl.trim()) {
    return NextResponse.json(
      { error: "repoUrl is required.", code: "MISSING_URL" },
      { status: 400 }
    );
  }

  // ── Resolve credentials ───────────────────────────────────────────────────
  // Client-provided keys take precedence; fall back to server env vars.
  const pat = githubPat ?? process.env.GITHUB_PAT;

  const llmConfig = (() => {
    if (llmApiKey) {
      return { provider: llmProvider ?? ("groq" as LLMProvider), apiKey: llmApiKey };
    }
    if (process.env.GROQ_API_KEY) {
      return { provider: "groq" as LLMProvider, apiKey: process.env.GROQ_API_KEY };
    }
    if (process.env.OPENAI_API_KEY) {
      return { provider: "openai" as LLMProvider, apiKey: process.env.OPENAI_API_KEY };
    }
    if (process.env.ANTHROPIC_API_KEY) {
      return { provider: "anthropic" as LLMProvider, apiKey: process.env.ANTHROPIC_API_KEY };
    }
    return undefined; // no LLM → metadata-based fallback
  })();

  // ── Run detection ─────────────────────────────────────────────────────────
  try {
    const result = await detectFromUrl(repoUrl.trim(), pat, llmConfig);
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";

    // Order matters: check validation + auth before the generic "not found".
    if (msg.startsWith("Invalid URL:") || msg.includes("Invalid GitHub URL")) {
      return NextResponse.json({ error: msg, code: "INVALID_URL" }, { status: 400 });
    }
    if (msg.includes("rate limit") || msg.includes("Rate limit")) {
      return NextResponse.json({ error: msg, code: "RATE_LIMITED" }, { status: 429 });
    }
    if (msg.includes("401") || msg.includes("rejected the token")) {
      return NextResponse.json({ error: msg, code: "BAD_TOKEN" }, { status: 401 });
    }
    if (msg.includes("not found") || msg.includes("private") || msg.includes("404")) {
      return NextResponse.json({ error: msg, code: "REPO_NOT_FOUND" }, { status: 404 });
    }

    // Network-level failures (DNS, TLS, timeout) get a distinct hint.
    if (msg.includes("fetch failed") || msg.includes("ENOTFOUND") || msg.includes("ETIMEDOUT")) {
      return NextResponse.json(
        { error: "Couldn't reach GitHub. Check your connection and try again.", code: "NETWORK_ERROR" },
        { status: 502 }
      );
    }

    console.error("[auto-detect] Unexpected error:", msg);
    return NextResponse.json(
      {
        error: "We couldn't read that repo. Double-check the URL points to a public GitHub repository, then try again.",
        code: "INTERNAL_ERROR",
      },
      { status: 500 }
    );
  }
}
