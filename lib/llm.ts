// Multi-provider LLM client
// Used for: keyword extraction (auto-detect Phase 1), cross-signal analysis,
// README quality scoring.
// Supports: Groq (default — fastest, generous free tier), OpenAI, Anthropic.

import type {
  KeywordExtractionResult,
  CrossSignalAnalysis,
  ReadmeQuality,
  GTMScore,
  GitHubHealthData,
  CommunityBuzzData,
  ContentLandscapeData,
  PackageAdoptionData,
  SearchVisibilityData,
  LLMProvider,
} from "./types";
import { stripJsonFences } from "./llm-router";

export interface LLMConfig {
  provider: LLMProvider;
  apiKey: string;
}

// ─── System prompts ──────────────────────────────────────────────────────────

const KEYWORD_EXTRACTION_SYSTEM = `You are a DevTool GTM analyst. Extract structured data from a GitHub repository.
Return ONLY a JSON object with these exact keys — no markdown, no explanation:
{
  "keywords": ["5-7 search terms developers use to find this type of tool"],
  "category": "Product category, e.g. 'Data Integration' or 'CI/CD Tool'",
  "competitors": ["2-4 competitor tool names (names only, no URLs)"],
  "targetPersona": "One of: backend|frontend|devops|data-engineer|ml-engineer|fullstack|platform|security",
  "relevantSubreddits": ["2-4 subreddit names without r/ prefix"],
  "relevantSoTags": ["2-4 Stack Overflow tag names"],
  "problemStatement": "One phrase: the core problem this tool solves"
}`;

const README_QUALITY_SYSTEM = `You are a DevTool documentation expert. Score this README for developer-facing quality.
Return ONLY a JSON object with these exact keys — no markdown, no explanation:
{
  "score": <integer 0-100>,
  "checks": {
    "hasValueProp": <bool>,
    "hasInstallInstructions": <bool>,
    "hasQuickStart": <bool>,
    "hasBadges": <bool>,
    "hasApiDocs": <bool>,
    "hasScreenshot": <bool>,
    "hasContributingGuide": <bool>,
    "hasCommunityLinks": <bool>,
    "hasComparisonSection": <bool>,
    "hasSeoKeywords": <bool>
  },
  "improvements": ["Specific, actionable improvement suggestion", ...]
}`;

// ─── Provider implementations ────────────────────────────────────────────────

// Groq model ids, env-overridable (kept in sync with lib/llm-router.ts). The old
// llama-3.3-70b-versatile was decommissioned by Groq on 2026-08-16; the quality tier
// now defaults to openai/gpt-oss-120b. The 8B extraction model is not deprecated.
const GROQ_70B = process.env.GROQ_MODEL_70B?.trim() || "openai/gpt-oss-120b";
const GROQ_8B = process.env.GROQ_MODEL_8B?.trim() || "llama-3.1-8b-instant";

async function callGroq(
  messages: Array<{ role: string; content: string }>,
  system: string,
  apiKey: string,
  model = GROQ_70B
): Promise<string> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: system }, ...messages],
      response_format: { type: "json_object" },
      temperature: 0.1,
      max_tokens: 1000,
    }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`Groq API ${res.status}: ${err.slice(0, 200)}`);
  }

  const data = await res.json();
  return data.choices[0].message.content;
}

async function callOpenAI(
  messages: Array<{ role: string; content: string }>,
  system: string,
  apiKey: string
): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [{ role: "system", content: system }, ...messages],
      response_format: { type: "json_object" },
      temperature: 0.1,
      max_tokens: 1000,
    }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`OpenAI API ${res.status}: ${err.slice(0, 200)}`);
  }

  const data = await res.json();
  return data.choices[0].message.content;
}

async function callAnthropic(
  messages: Array<{ role: string; content: string }>,
  system: string,
  apiKey: string
): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 1000,
      system,
      messages,
    }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`Anthropic API ${res.status}: ${err.slice(0, 200)}`);
  }

  const data = await res.json();
  return data.content[0].text;
}

async function callLLM(
  messages: Array<{ role: string; content: string }>,
  system: string,
  config: LLMConfig,
  // "fast" → small/cheap model (8B-class) for extraction; "quality" → default.
  tier: "fast" | "quality" = "quality"
): Promise<string> {
  switch (config.provider) {
    case "groq":
      return callGroq(
        messages, system, config.apiKey,
        tier === "fast" ? GROQ_8B : GROQ_70B
      );
    case "openai":
      return callOpenAI(messages, system, config.apiKey);
    case "anthropic":
      return callAnthropic(messages, system, config.apiKey);
    default:
      throw new Error(`Unknown LLM provider: ${config.provider}`);
  }
}

// ─── LLM Call 1: Keyword extraction (auto-detect phase) ──────────────────────

export async function extractKeywords(
  readmeExcerpt: string,
  description: string,
  topics: string[],
  config: LLMConfig
): Promise<KeywordExtractionResult> {
  const userContent = [
    description && `Description: ${description}`,
    topics.length && `Topics: ${topics.join(", ")}`,
    readmeExcerpt && `README excerpt:\n${readmeExcerpt.slice(0, 2500)}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const raw = await callLLM(
    [{ role: "user", content: userContent }],
    KEYWORD_EXTRACTION_SYSTEM,
    config,
    "fast" // 8B model — keyword extraction doesn't need the big model
  );

  const parsed: Record<string, unknown> = JSON.parse(stripJsonFences(raw));

  return {
    keywords: Array.isArray(parsed.keywords) ? (parsed.keywords as string[]).slice(0, 7) : [],
    category: String(parsed.category ?? "Developer Tool"),
    competitors: Array.isArray(parsed.competitors) ? (parsed.competitors as string[]).slice(0, 5) : [],
    targetPersona: String(parsed.targetPersona ?? parsed.target_persona ?? "backend"),
    relevantSubreddits: Array.isArray(parsed.relevantSubreddits)
      ? (parsed.relevantSubreddits as string[]).slice(0, 4)
      : [],
    relevantSoTags: Array.isArray(parsed.relevantSoTags)
      ? (parsed.relevantSoTags as string[]).slice(0, 4)
      : [],
    problemStatement: String(parsed.problemStatement ?? parsed.problem_statement ?? ""),
  };
}

// ─── LLM Call 2: Cross-signal analysis ───────────────────────────────────────

const CROSS_SIGNAL_SYSTEM = `You are a senior DevTool GTM strategist. Analyze these multi-source signals and return structured insights.
Return ONLY a JSON object — no markdown, no explanation.`;

export async function analyzeSignals(
  data: {
    github: GitHubHealthData;
    community: CommunityBuzzData;
    content: ContentLandscapeData;
    packages: PackageAdoptionData;
    search: SearchVisibilityData;
  },
  scores: GTMScore,
  config: LLMConfig
): Promise<CrossSignalAnalysis> {
  const userContent = `
Composite score: ${scores.composite}/100 (${scores.grade})
Module scores: ${Object.entries(scores.modules)
    .map(([k, v]) => `${k}: ${Math.round(v.score)}/100`)
    .join(", ")}

GitHub: ${data.github.repo.stars} stars, ${data.github.derived.contributorCount} contributors, ${Math.round(data.github.derived.communityCommitPct)}% community commits
Community: ${data.community.hackernews.recentStoryCount} HN stories (90d), ${data.community.stackoverflow.derived.totalQuestions} SO questions (${Math.round(data.community.stackoverflow.derived.answerRate)}% answered)
Content: YouTube tutorials: ${data.content.youtube.derived.totalVideos}, Dev.to: ${data.community.devto.derived.totalArticles}
Packages: ${data.packages.npm.enabled ? `npm ${data.packages.npm.weeklyDownloads}/week` : data.packages.pypi.enabled ? `PyPI ${data.packages.pypi.lastWeek}/week` : "no package"}
Search: primary keyword rank ${data.search.enabled ? data.search.derived.primaryKeywordRank ?? "not found" : "disabled"}
`;

  const raw = await callLLM(
    [{ role: "user", content: userContent }],
    CROSS_SIGNAL_SYSTEM,
    config
  );

  const parsed: Record<string, unknown> = JSON.parse(stripJsonFences(raw));

  return {
    executiveSummary: String(parsed.executiveSummary ?? parsed.executive_summary ?? ""),
    overallGradeRationale: String(parsed.overallGradeRationale ?? ""),
    strengths: Array.isArray(parsed.strengths) ? parsed.strengths as CrossSignalAnalysis["strengths"] : [],
    gaps: Array.isArray(parsed.gaps) ? parsed.gaps as CrossSignalAnalysis["gaps"] : [],
    crossSignalInsights: Array.isArray(parsed.crossSignalInsights) ? parsed.crossSignalInsights as CrossSignalAnalysis["crossSignalInsights"] : [],
    recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations as CrossSignalAnalysis["recommendations"] : [],
    contentLandscapeSummary: (parsed.contentLandscapeSummary as CrossSignalAnalysis["contentLandscapeSummary"]) ?? {
      whereDevelopersYouFindYou: {},
      contentGaps: [],
      topContentCreators: [],
    },
    competitivePositioning: String(parsed.competitivePositioning ?? ""),
  };
}

// ─── LLM Call 3: README quality ──────────────────────────────────────────────

export async function assessReadmeQuality(
  readmeContent: string,
  config: LLMConfig
): Promise<ReadmeQuality> {
  const raw = await callLLM(
    [{ role: "user", content: `README content:\n\n${readmeContent.slice(0, 6000)}` }],
    README_QUALITY_SYSTEM,
    config
  );

  const parsed: Record<string, unknown> = JSON.parse(stripJsonFences(raw));
  const checks = (parsed.checks ?? {}) as Record<string, unknown>;

  return {
    score: typeof parsed.score === "number" ? Math.min(100, Math.max(0, parsed.score)) : 0,
    checks: {
      hasValueProp: Boolean(checks.hasValueProp),
      hasInstallInstructions: Boolean(checks.hasInstallInstructions),
      hasQuickStart: Boolean(checks.hasQuickStart),
      hasBadges: Boolean(checks.hasBadges),
      hasApiDocs: Boolean(checks.hasApiDocs),
      hasScreenshot: Boolean(checks.hasScreenshot),
      hasContributingGuide: Boolean(checks.hasContributingGuide),
      hasCommunityLinks: Boolean(checks.hasCommunityLinks),
      hasComparisonSection: Boolean(checks.hasComparisonSection),
      hasSeoKeywords: Boolean(checks.hasSeoKeywords),
    },
    improvements: Array.isArray(parsed.improvements)
      ? (parsed.improvements as string[]).slice(0, 8)
      : [],
  };
}
