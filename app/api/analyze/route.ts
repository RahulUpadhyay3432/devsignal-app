// ORCHESTRATOR — POST /api/analyze
// 4-pass agentic pipeline with SSE streaming.
//
// Pass 1: Parallel data sweep (all free-tier modules, then BYO-key modules)
// Pass 2: Scoring engine + website assessment (Jina reader)
// Pass 3: Groq function-calling agent decides follow-up investigations
//          (Tavily Q&A, Exa competitive search, Jina deep-reads)
// Pass 4: Final LLM synthesis → CrossSignalAnalysis + ReadmeQuality
//
// Streams SSE events to the frontend so each module appears as it completes.
// Event format: { event: string, data: unknown }

import { NextRequest } from "next/server";
import { fetchGitHubHealth, fetchCrossRepoMentions } from "@/lib/github";
import { fetchHackerNewsData } from "@/lib/hackernews";
import { fetchStackOverflowData } from "@/lib/stackoverflow";
import { fetchDevToData } from "@/lib/devto";
import { fetchNpmData } from "@/lib/npm";
import { fetchPyPIData } from "@/lib/pypi";
import { fetchLibrariesIoData } from "@/lib/libraries";
import { fetchYouTubeData } from "@/lib/youtube";
import { fetchSearchVisibility, fetchBlogData } from "@/lib/serper";
import { computeGTMScore } from "@/lib/scoring";
import { route, parseJSON, GTM_PERSONA, ANTI_GENERIC } from "@/lib/llm-router";
import { assessWebsite } from "@/lib/providers/jina";
import { askTavily } from "@/lib/providers/tavily";
import { findRecentContent, findSimilarTools } from "@/lib/providers/exa";
import { readUrl } from "@/lib/providers/jina";
import { saveReport } from "@/lib/cache";
import { assessReadmeQuality } from "@/lib/llm";
import type {
  GitHubHealthData, CommunityBuzzData, ContentLandscapeData,
  PackageAdoptionData, SearchVisibilityData, CrossSignalAnalysis,
  ReadmeQuality, GTMScore,
} from "@/lib/types";
import { v4 as uuidv4 } from "uuid";
import { publicSseLimiter, checkLimit } from "@/lib/ratelimit";

// 60s is the ceiling on Vercel's Hobby plan and is plenty for the 4-pass
// pipeline (typically 6-15s, up to ~40s with every BYO key enabled).
// On Pro/Enterprise you can raise this to 300 here and in vercel.json.
export const maxDuration = 60;

// ─── SSE helpers ─────────────────────────────────────────────────────────────

type SSEController = ReadableStreamDefaultController<Uint8Array>;
const enc = new TextEncoder();

// One JSON payload per SSE message. Shape consumed by the live analysis canvas:
//   { kind: "worker" | "pass", id, status: "active" | "complete", message, finding? }
// plus terminal events: { kind: "meta" | "done" | "error", ... }.
// Guarded so a worker that resolves after the stream has closed (e.g. once the
// hard GitHub dependency failed) can't crash the function with enqueue-after-close.
function emit(ctrl: SSEController, payload: Record<string, unknown>): void {
  try {
    ctrl.enqueue(enc.encode(`data: ${JSON.stringify(payload)}\n\n`));
  } catch {
    /* controller already closed — drop the late event */
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Stable US grouping regardless of the server's locale (Vercel vs. local).
const fmt = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// Reject a promise after `ms` so a slow LLM can't blow the serverless function
// budget. The caller's .catch() turns the rejection into a graceful fallback.
function withDeadline<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} exceeded ${ms}ms`)), ms)),
  ]);
}

// ─── Groq function-calling tools (Pass 3) ────────────────────────────────────

const AGENT_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "search_competitive_landscape",
      description: "Search for competitor comparisons, alternatives, and market positioning data",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Specific search query about competitors or positioning" },
          reason: { type: "string", description: "Why this investigation is important for the GTM analysis" },
        },
        required: ["query", "reason"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "investigate_content_gap",
      description: "Find content opportunities: articles, tutorials, blog posts in a specific niche",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Content search query" },
          platform: { type: "string", description: "Target platform: medium, substack, youtube, reddit, hackernews" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "read_specific_url",
      description: "Read and extract key information from a specific URL (doc page, competitor site, review)",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "The URL to read" },
          focus: { type: "string", description: "What to look for on this page" },
        },
        required: ["url", "focus"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "find_similar_tools",
      description: "Use semantic search to find tools similar to this one (competitor discovery)",
      parameters: {
        type: "object",
        properties: {
          toolUrl: { type: "string", description: "The main website URL of this tool" },
          toolName: { type: "string" },
        },
        required: ["toolUrl", "toolName"],
      },
    },
  },
];

// ─── Pass 3: Agentic follow-up orchestration ─────────────────────────────────

async function runAgentPass(
  toolName: string,
  websiteUrl: string,
  scores: GTMScore,
  github: GitHubHealthData,
  keys: { tavily?: string; exa?: string; jina?: string; groq?: string }
): Promise<string[]> {
  // Build a compact signal summary for the agent
  const signalSummary = `
Tool: ${toolName} | Score: ${scores.composite}/100 (${scores.grade})
GitHub: ${Math.round(scores.modules.github.rawScore)} | Community: ${Math.round(scores.modules.community.rawScore)} | Content: ${Math.round(scores.modules.content.rawScore)} | Packages: ${Math.round(scores.modules.packages.rawScore)} | Search: ${Math.round(scores.modules.search.rawScore)}
Stars: ${github.repo.stars.toLocaleString()} | Contributors: ${github.derived.contributorCount} | Cross-repo: ${github.crossRepoMentions.length}
Weakest module: ${Object.entries(scores.modules).sort((a, b) => a[1].rawScore - b[1].rawScore)[0][0]}
`.trim();

  const agentSystem = `${GTM_PERSONA}\n\n${ANTI_GENERIC}

You are the agentic investigation phase of a GTM analysis pipeline.
Based on signal data, decide which 2-3 follow-up investigations would most improve the report quality.
Use the available tools. Be specific — pick investigations that address the weakest signals.`;

  const agentPrompt = `Here is the GTM signal summary for "${toolName}":
${signalSummary}

Website: ${websiteUrl || "not provided"}

Choose 2-3 targeted investigations to fill the most important gaps.
Focus on the lowest-scoring modules. Be specific about what you're looking for.`;

  const supplementalFindings: string[] = [];

  try {
    const groqKey = keys.groq ?? process.env.GROQ_API_KEY;
    if (!groqKey) return supplementalFindings;

    // Agent call with function calling
    const agentResponse = await route({
      task: "analyze",
      messages: [
        { role: "system", content: agentSystem },
        { role: "user", content: agentPrompt },
      ],
      responseFormat: "text",
      tools: AGENT_TOOLS,
      config: { groqKey },
    });

    const toolCalls = agentResponse.toolCalls ?? [];

    // Execute each tool call
    for (const call of toolCalls.slice(0, 3)) {
      try {
        const args = JSON.parse(call.function.arguments) as Record<string, string>;

        if (call.function.name === "search_competitive_landscape" && keys.tavily) {
          const result = await askTavily(args.query, keys.tavily);
          if (result.answer) {
            supplementalFindings.push(`Competitive landscape: ${result.answer}`);
          }
        }

        if (call.function.name === "investigate_content_gap" && keys.exa) {
          const results = await findRecentContent(args.query, keys.exa, 90);
          if (results.length > 0) {
            supplementalFindings.push(
              `Content opportunities: ${results.slice(0, 3).map((r) => `"${r.title}" (${r.url})`).join("; ")}`
            );
          }
        }

        if (call.function.name === "read_specific_url" && args.url) {
          const content = await readUrl(args.url, keys.jina);
          if (content?.content) {
            supplementalFindings.push(`From ${args.url}: ${content.content.slice(0, 400)}…`);
          }
        }

        if (call.function.name === "find_similar_tools" && keys.exa && args.toolUrl) {
          const similar = await findSimilarTools(args.toolName ?? toolName, args.toolUrl, keys.exa);
          if (similar.length > 0) {
            supplementalFindings.push(
              `Similar tools (competitive set): ${similar.slice(0, 4).map((r) => r.title).join(", ")}`
            );
          }
        }
      } catch (toolErr) {
        // Non-fatal: log and continue
        console.warn(`[agent] Tool call failed: ${call.function.name}`, toolErr);
      }
    }
  } catch (agentErr) {
    console.warn("[agent] Agent pass failed:", agentErr);
  }

  return supplementalFindings;
}

// ─── Pass 4: Final synthesis ─────────────────────────────────────────────────

async function runSynthesis(
  toolName: string,
  scores: GTMScore,
  github: GitHubHealthData,
  community: CommunityBuzzData,
  content: ContentLandscapeData,
  packages: PackageAdoptionData,
  search: SearchVisibilityData,
  supplementalFindings: string[],
  websiteAssessment: Awaited<ReturnType<typeof assessWebsite>>,
  llmConfig?: { provider: "groq" | "openai" | "anthropic"; apiKey: string }
): Promise<CrossSignalAnalysis> {
  const npm  = packages.npm;
  const pypi = packages.pypi;
  const dl   = npm.enabled  ? `${npm.weeklyDownloads.toLocaleString()} npm/week`
              : pypi.enabled ? `${pypi.lastWeek.toLocaleString()} PyPI/week`
              : "no package detected";

  const websiteNotes = websiteAssessment.accessible
    ? `Website (${websiteAssessment.url}): has-docs=${websiteAssessment.hasDocumentation}, has-pricing=${websiteAssessment.hasPricing}, has-quickstart=${websiteAssessment.hasQuickStart}, has-comparisons=${websiteAssessment.hasComparisons}`
    : `Website ${websiteAssessment.url}: inaccessible`;

  const supplementalSection = supplementalFindings.length > 0
    ? `\nAGENTIC INVESTIGATION FINDINGS:\n${supplementalFindings.map((f, i) => `${i + 1}. ${f}`).join("\n")}`
    : "";

  const userPrompt = `Analyze GTM signals for "${toolName}" and return analysis JSON.

COMPOSITE SCORE: ${scores.composite}/100 (${scores.grade})

MODULE SCORES:
GitHub Health:    ${Math.round(scores.modules.github.rawScore)}/100
Community Buzz:   ${Math.round(scores.modules.community.rawScore)}/100
Content Landscape: ${Math.round(scores.modules.content.rawScore)}/100
Package Adoption: ${Math.round(scores.modules.packages.rawScore)}/100
Search Visibility: ${Math.round(scores.modules.search.rawScore)}/100

RAW SIGNALS:
Stars: ${github.repo.stars.toLocaleString()} | Forks: ${github.repo.forks.toLocaleString()} | Contributors: ${github.derived.contributorCount}
Community commits: ${Math.round(github.derived.communityCommitPct)}% | Merge time: ${github.derived.medianPrMergeTimeHours ? `${Math.round(github.derived.medianPrMergeTimeHours)}h` : "unknown"}
HN stories (90d): ${community.hackernews.recentStoryCount} (avg ${community.hackernews.avgPoints} pts)
SO questions: ${community.stackoverflow.derived.totalQuestions} (${community.stackoverflow.derived.answerRate}% answered)
Dev.to: ${community.devto.derived.totalArticles} articles | Cross-repo: ${github.crossRepoMentions.length} repos
Downloads: ${dl} | Dependents: ${packages.libraries.dependentsCount}
YouTube: ${content.youtube.derived.totalVideos} tutorials (${content.youtube.derived.totalViews.toLocaleString()} views)
Search rank: ${search.derived.primaryKeywordRank ? `#${search.derived.primaryKeywordRank}` : "not found"}
"Best of" lists: ${search.derived.appearsInBestOfLists ? `yes (${search.derived.bestOfListCount})` : "no"}
${websiteNotes}
${supplementalSection}

Return this exact JSON (no markdown, no code fences):
{
  "executiveSummary": "3 sentences, written to the founder. Sentence 1: where you stand right now, with the number that proves it. Sentence 2: your single strongest signal and what it earns you. Sentence 3: the one gap costing you the most and what closing it unlocks. Specific. No hedging. No em dashes.",
  "overallGradeRationale": "2 sentences on why the ${scores.grade}, naming the numbers that drove it up or down.",
  "strengths": [{"title":"short, concrete","evidence":"the metric that proves it","data_points":["string"]}],
  "gaps": [{"title":"short, concrete","evidence":"the metric that proves it","opportunity":"the specific move that closes it","data_points":["string"]}],
  "crossSignalInsights": [{"insight":"one signal contradicting another, with both numbers","signals":["module"],"implication":"what it means for the next 90 days"}],
  "recommendations": [{"priority":1,"action":"imperative, e.g. 'Publish a comparison page for X vs Y'","expected_impact":"the measurable outcome","effort":"low","timeline":"this week","howTo":["concrete step 1","concrete step 2","concrete step 3"]}],
  "contentLandscapeSummary": {"whereDevelopersYouFindYou":{},"contentGaps":["string"],"topContentCreators":["string"]},
  "competitivePositioning": "1-2 sentences on where you sit versus the obvious alternatives, and the wedge."
}`;

  const systemPrompt = `${GTM_PERSONA}\n\n${ANTI_GENERIC}

GOOD executive summary (match this voice, not the content):
"You're an F today: 9 out of 100, and the number that explains it is zero. Zero cross-repo references, zero search presence, zero community threads. Your one real asset is 3.3M weekly npm downloads, which means people already trust the code; the gap is that none of them can find you when they go looking, so start by owning the 'best [category]' search results this month."

BAD executive summary (never write like this):
"This tool demonstrates moderate performance across several GTM dimensions and has room to improve its community engagement and search visibility to better leverage its existing strengths."

GOOD cross-signal insight (match this):
"npm downloads sit in the category's top 5% but Stack Overflow has 12 questions total. People are installing it and either breezing through or quietly giving up. Either way, your docs are the highest-leverage thing you can ship this quarter."`;

  const resp = await route({
    // larger budget — the analysis carries strengths, gaps, insights, ranked
    // recommendations each with execution steps; 2500 truncated rich repos.
    task: "synthesize",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    responseFormat: "json",
    maxTokens: 3000,
    config: llmConfig
      ? { [`${llmConfig.provider}Key`]: llmConfig.apiKey, preferredProvider: llmConfig.provider }
      : {},
  });

  const raw = parseJSON<Record<string, unknown>>(resp);

  // Normalize recommendation shape (handle snake_case + howTo aliases).
  function normalizeRecommendations(input: unknown): CrossSignalAnalysis["recommendations"] {
    if (!Array.isArray(input)) return [];
    return input.map((r) => {
      const rec = r as Record<string, unknown>;
      const how = rec.howTo ?? rec.how_to ?? rec.steps;
      return {
        priority: Number(rec.priority ?? 0),
        action: String(rec.action ?? ""),
        expectedImpact: String(rec.expectedImpact ?? rec.expected_impact ?? ""),
        effort: (rec.effort ?? "medium") as CrossSignalAnalysis["recommendations"][number]["effort"],
        timeline: (rec.timeline ?? "this month") as CrossSignalAnalysis["recommendations"][number]["timeline"],
        howTo: Array.isArray(how) ? (how as unknown[]).map(String).slice(0, 4) : undefined,
      };
    });
  }

  return {
    executiveSummary:      String(raw.executiveSummary      ?? raw.executive_summary      ?? ""),
    overallGradeRationale: String(raw.overallGradeRationale ?? raw.overall_grade_rationale ?? ""),
    strengths:              (raw.strengths ?? []) as CrossSignalAnalysis["strengths"],
    gaps:                   (raw.gaps ?? []) as CrossSignalAnalysis["gaps"],
    crossSignalInsights:    (raw.crossSignalInsights ?? raw.cross_signal_insights ?? []) as CrossSignalAnalysis["crossSignalInsights"],
    recommendations:        normalizeRecommendations(raw.recommendations),
    contentLandscapeSummary: (raw.contentLandscapeSummary ?? raw.content_landscape_summary ?? { whereDevelopersYouFindYou: {}, contentGaps: [], topContentCreators: [] }) as CrossSignalAnalysis["contentLandscapeSummary"],
    competitivePositioning: String(raw.competitivePositioning ?? raw.competitive_positioning ?? ""),
  };
}

// ─── Main route handler ───────────────────────────────────────────────────────

export async function POST(req: NextRequest): Promise<Response> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous";
  const limited = await checkLimit(publicSseLimiter, ip);
  if (limited) return limited;

  const body = await req.json();
  const {
    repoUrl, websiteUrl = "",
    gtmChallenge = null, role = null, stage = null,
    autoDetect, userInput,
    apiKeys = {},
  } = body as {
    repoUrl: string;
    websiteUrl?: string;
    gtmChallenge?: string | null;
    role?: string | null;
    stage?: string | null;
    autoDetect: Record<string, unknown>;
    userInput: Record<string, unknown>;
    apiKeys: Record<string, string>;
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const reportId = uuidv4();

      try {
        // ── Extract config ─────────────────────────────────────────────────
        const owner     = String(autoDetect.orgName ?? "");
        const repoName  = String(autoDetect.repoName ?? "");
        const toolName  = repoName || String(autoDetect.description ?? "tool").slice(0, 30);
        const ecosystem = String(autoDetect.ecosystem ?? "unknown");
        const keywords  = (autoDetect.keywords as string[]) ?? [];
        const category  = String(autoDetect.category ?? "Developer Tool");
        const problemStatement = String(autoDetect.problemStatement ?? "");
        const packageName      = String(autoDetect.packageName ?? "");
        const soTags           = (autoDetect.relevantSoTags as string[]) ?? [];

        const pat          = String(apiKeys.githubPat ?? process.env.GITHUB_PAT ?? "");
        const serperKey    = String(apiKeys.serperApiKey ?? process.env.SERPER_API_KEY ?? "");
        const youtubeKey   = String(apiKeys.youtubeApiKey ?? process.env.YOUTUBE_API_KEY ?? "");
        const librariesKey = String(apiKeys.librariesIoApiKey ?? process.env.LIBRARIES_IO_API_KEY ?? "");
        const soKey        = String(apiKeys.stackExchangeApiKey ?? process.env.STACK_EXCHANGE_API_KEY ?? "");
        const tavilyKey    = String(apiKeys.tavilyApiKey ?? process.env.TAVILY_API_KEY ?? "");
        const exaKey       = String(apiKeys.exaApiKey ?? process.env.EXA_API_KEY ?? "");
        const jinaKey      = String(apiKeys.jinaApiKey ?? process.env.JINA_API_KEY ?? "");
        // Resolve the LLM: client key first, then any configured server key
        // (groq → openai → anthropic), mirroring /api/auto-detect.
        const llmConfig: { provider: "groq" | "openai" | "anthropic"; apiKey: string } | undefined = (() => {
          if (apiKeys.llmApiKey) {
            return { provider: (apiKeys.llmProvider ?? "groq") as "groq" | "openai" | "anthropic", apiKey: apiKeys.llmApiKey };
          }
          if (process.env.GROQ_API_KEY)      return { provider: "groq",      apiKey: process.env.GROQ_API_KEY };
          if (process.env.OPENAI_API_KEY)    return { provider: "openai",    apiKey: process.env.OPENAI_API_KEY };
          if (process.env.ANTHROPIC_API_KEY) return { provider: "anthropic", apiKey: process.env.ANTHROPIC_API_KEY };
          return undefined;
        })();

        emit(ctrl, { kind: "meta", reportId, toolName, repo: `${owner}/${repoName}` });

        // ══ WORKERS — parallel data sweep, each streamed as it returns ═══════
        // Every worker emits `active` the instant it's dispatched, then
        // `complete` with a one-line finding when it resolves. They run fully
        // in parallel; events interleave in completion order.
        const results: Record<string, unknown> = {};

        // Libraries.io feeds the package score but isn't a discovery "channel",
        // so it rides along silently rather than as its own timeline row.
        const librariesPromise: Promise<PackageAdoptionData["libraries"] | null> =
          librariesKey && packageName
            ? fetchLibrariesIoData(ecosystem === "npm" ? "npm" : "pypi", packageName, librariesKey).catch(() => null)
            : Promise.resolve(null);

        interface WorkerDef {
          id: string;
          message: string;
          promise: Promise<unknown>;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          finding: (v: any) => string;
        }

        const workerDefs: WorkerDef[] = [
          {
            id: "github", message: "Scanning GitHub commits…",
            promise: fetchGitHubHealth(owner, repoName, pat || undefined),
            finding: (v: GitHubHealthData) => `${fmt(v.repo.stars)} stars · ${v.derived.contributorCount} contributors`,
          },
          {
            id: "crossrepo", message: "Mapping cross-repo usage…",
            promise: fetchCrossRepoMentions(toolName, packageName || null, owner, repoName, pat || undefined),
            finding: (v: unknown[]) => (v.length ? `${v.length} repos reference ${toolName}` : "No external references yet"),
          },
          {
            id: "hackernews", message: "Searching Hacker News…",
            promise: fetchHackerNewsData(toolName, keywords),
            finding: (v: CommunityBuzzData["hackernews"]) => (v.recentStoryCount ? `${v.recentStoryCount} stories in 90d · avg ${v.avgPoints} pts` : "No front-page hits yet"),
          },
          {
            id: "stackoverflow", message: "Checking Stack Overflow…",
            promise: fetchStackOverflowData(toolName, soTags, soKey || undefined),
            finding: (v: CommunityBuzzData["stackoverflow"]) => (v.derived.totalQuestions ? `${v.derived.totalQuestions} questions · ${v.derived.answerRate}% answered` : "No tagged questions yet"),
          },
          {
            id: "devto", message: "Reading Dev.to…",
            promise: fetchDevToData(toolName.toLowerCase().replace(/\s+/g, "-")),
            finding: (v: CommunityBuzzData["devto"]) => (v.derived.totalArticles ? `${v.derived.totalArticles} articles published` : "No articles yet"),
          },
        ];

        if (ecosystem === "npm" && packageName) {
          workerDefs.push({
            id: "npm", message: "Checking npm registry…",
            promise: fetchNpmData(packageName),
            finding: (v: PackageAdoptionData["npm"]) => `${fmt(v.weeklyDownloads)} weekly downloads`,
          });
        } else if (ecosystem === "pypi" && packageName) {
          workerDefs.push({
            id: "pypi", message: "Checking PyPI registry…",
            promise: fetchPyPIData(packageName),
            finding: (v: PackageAdoptionData["pypi"]) => `${fmt(v.lastWeek)} weekly downloads`,
          });
        }

        if (serperKey) {
          workerDefs.push({
            id: "serp", message: "Checking search rankings…",
            promise: fetchSearchVisibility(toolName, keywords, category, problemStatement, serperKey),
            finding: (v: SearchVisibilityData) => (v.derived.primaryKeywordRank ? `Ranks #${v.derived.primaryKeywordRank} for buyer terms` : "Not ranking for buyer terms yet"),
          });
        }
        if (youtubeKey) {
          workerDefs.push({
            id: "youtube", message: "Scanning YouTube tutorials…",
            promise: fetchYouTubeData(toolName, youtubeKey),
            finding: (v: ContentLandscapeData["youtube"]) => (v.derived.totalVideos ? `${v.derived.totalVideos} tutorials · ${fmt(v.derived.totalViews)} views` : "No tutorials yet"),
          });
        }
        if (serperKey) {
          workerDefs.push({
            id: "blogs", message: "Searching blogs & newsletters…",
            promise: fetchBlogData(toolName, serperKey),
            finding: (v: ContentLandscapeData["blogs"]) => {
              const total = Object.values(v.derived.totalByPlatform as Record<string, number>).reduce((s, n) => s + n, 0);
              return total ? `${total} blog & newsletter posts` : "No blog coverage yet";
            },
          });
        }
        if (websiteUrl) {
          workerDefs.push({
            id: "website", message: "Reading your docs…",
            promise: assessWebsite(websiteUrl, toolName, jinaKey || undefined),
            finding: (v: Awaited<ReturnType<typeof assessWebsite>>) => (v.accessible ? `${v.hasDocumentation ? "Docs found" : "No docs"} · ${v.hasQuickStart ? "quick-start present" : "quick-start missing"}` : "Couldn't read the site"),
          });
        }

        // Dispatch all workers at once; stream their status as each resolves.
        await Promise.all(workerDefs.map(async (w) => {
          emit(ctrl, { kind: "worker", id: w.id, status: "active", message: w.message });
          try {
            const v = await w.promise;
            results[w.id] = v;
            emit(ctrl, { kind: "worker", id: w.id, status: "complete", message: w.message, finding: w.finding(v) });
          } catch (e) {
            results[w.id] = null;
            // GitHub is the one hard dependency — surface the real reason and abort.
            if (w.id === "github") {
              throw e instanceof Error ? e : new Error("Could not load GitHub data for this repository.");
            }
            emit(ctrl, { kind: "worker", id: w.id, status: "complete", message: w.message, finding: "Couldn't reach this source" });
          }
        }));

        const libio = await librariesPromise;

        // ── Pull typed results back out of the sweep ────────────────────────
        const github  = results["github"] as GitHubHealthData;
        github.crossRepoMentions = (results["crossrepo"] as GitHubHealthData["crossRepoMentions"]) ?? [];

        const hn      = results["hackernews"]    as CommunityBuzzData["hackernews"]    | null;
        const so      = results["stackoverflow"] as CommunityBuzzData["stackoverflow"] | null;
        const devto   = results["devto"]         as CommunityBuzzData["devto"]         | null;
        const npm     = (results["npm"]  ?? null) as PackageAdoptionData["npm"]  | null;
        const pypi    = (results["pypi"] ?? null) as PackageAdoptionData["pypi"] | null;
        const serp    = (results["serp"] ?? null) as SearchVisibilityData | null;
        const youtube = (results["youtube"] ?? null) as ContentLandscapeData["youtube"] | null;
        const blogs   = (results["blogs"]   ?? null) as ContentLandscapeData["blogs"]   | null;
        const websiteAssessment = (results["website"] as Awaited<ReturnType<typeof assessWebsite>>) ?? {
          url: "", accessible: false, hasDocumentation: false, hasPricing: false, hasCommunityLinks: false, hasQuickStart: false, hasComparisons: false, contentLength: 0, extractedLinks: [],
        };

        // ── Assemble typed data structs ─────────────────────────────────────

        const communityData: CommunityBuzzData = {
          hackernews:   hn    ?? { stories: [], comments: [], sentiment: null, recentStoryCount: 0, avgPoints: 0 },
          stackoverflow: so   ?? { questions: [], tagInfo: null, unansweredQuestions: [], derived: { totalQuestions: 0, answerRate: 0, medianScore: 0, questionTrend: "stable" } },
          reddit:       { posts: [], subredditBreakdown: {}, sentiment: null, enabled: false },
          devto:        devto ?? { articles: [], derived: { totalArticles: 0, totalReactions: 0, latestPublishedAt: null } },
        };

        const contentData: ContentLandscapeData = {
          youtube: youtube ?? { tutorials: [], recentVideos: [], derived: { totalVideos: 0, totalViews: 0, latestVideoDate: null, avgViewsPerVideo: 0, topCreators: [] }, enabled: false },
          blogs:   blogs   ?? { byPlatform: { medium: [], substack: [], hashnode: [], freecodecamp: [], kaggle: [] }, derived: { totalByPlatform: {}, freshContentPct: 0, contentDiversityScore: 0 } },
          producthunt: { launches: [], enabled: false },
        };

        const packagesData: PackageAdoptionData = {
          npm:       npm     ?? { packageName: "", weeklyDownloads: 0, monthlyDownloads: 0, downloadTimeSeries: [], latestVersion: null, totalVersions: 0, maintainers: [], dependencyCount: 0, enabled: false },
          pypi:      pypi    ?? { packageName: "", lastDay: 0, lastWeek: 0, lastMonth: 0, downloadTimeSeries: [], latestVersion: null, python3Share: 0, enabled: false },
          libraries: libio   ?? { platform: "", packageName: "", dependentsCount: 0, dependentReposCount: 0, sourcerank: 0, latestReleaseNumber: null, latestReleasePublishedAt: null, repositoryUrl: null, keywords: [], enabled: false },
          githubDependencyRepos: github?.crossRepoMentions.filter((m) => m.type === "code") ?? [],
        };

        const searchData: SearchVisibilityData = serp ?? {
          queries: [],
          derived: { primaryKeywordRank: null, avgSecondaryKeywordRank: null, appearsInBestOfLists: false, bestOfListCount: 0, appearsInVsComparisons: false, hasHowToContent: false, appearsAsAlternative: false, integrationPresence: false },
          enabled: false,
        };

        // ══ PASS 1/4 — Analyzing patterns (scoring engine) ══════════════════
        emit(ctrl, { kind: "pass", id: "analyze", status: "active", message: "Analyzing patterns…" });
        await sleep(360); // let the row register before the (instant) compute lands
        const scores = computeGTMScore(github, communityData, contentData, packagesData, searchData);
        emit(ctrl, { kind: "pass", id: "analyze", status: "complete", message: `Scored ${scores.composite}/100 (${scores.grade})` });

        // ══ PASS 2/4 — Cross-referencing signals (agentic follow-ups) ═══════
        emit(ctrl, { kind: "pass", id: "crossref", status: "active", message: "Cross-referencing signals…" });
        const supplementalFindings = await runAgentPass(
          toolName, websiteUrl, scores, github,
          { tavily: tavilyKey || undefined, exa: exaKey || undefined, jina: jinaKey || undefined, groq: llmConfig?.provider === "groq" ? llmConfig?.apiKey : process.env.GROQ_API_KEY }
        );
        emit(ctrl, { kind: "pass", id: "crossref", status: "complete", message: supplementalFindings.length ? `Pulled ${plural(supplementalFindings.length, "extra lead", "extra leads")}` : "Signals cross-referenced" });

        // ══ PASS 3/4 — Identifying gaps (LLM synthesis) ═════════════════════
        emit(ctrl, { kind: "pass", id: "gaps", status: "active", message: "Identifying gaps…" });

        let analysis: CrossSignalAnalysis;
        let readmeQuality: ReadmeQuality | null = null;
        const llmAvail = !!llmConfig;

        const placeholderAnalysis = (note: string): CrossSignalAnalysis => ({
          executiveSummary: `${toolName} scored ${scores.composite}/100 (${scores.grade}). ${note}`,
          overallGradeRationale: note,
          strengths: [], gaps: [], crossSignalInsights: [], recommendations: [],
          contentLandscapeSummary: { whereDevelopersYouFindYou: {}, contentGaps: [], topContentCreators: [] },
          competitivePositioning: "",
        });

        if (llmConfig) {
          // Resilient: a parse/timeout failure degrades to a placeholder so the
          // report still completes with every hard number. The 42s deadline keeps
          // the whole function inside Vercel's 60s budget.
          [analysis, readmeQuality] = await Promise.all([
            withDeadline(
              runSynthesis(
                toolName, scores, github, communityData, contentData,
                packagesData, searchData, supplementalFindings, websiteAssessment, llmConfig
              ),
              42_000, "synthesis"
            ).catch((e) => {
              console.warn("[analyze] synthesis failed, using placeholder:", e instanceof Error ? e.message : e);
              return placeholderAnalysis("The written analysis didn't come through this time, but every number below is live. Re-run the scan for the full strategist read.");
            }),
            github.readmeContent
              ? withDeadline(assessReadmeQuality(github.readmeContent, llmConfig), 30_000, "readme").catch(() => null)
              : Promise.resolve(null),
          ]);
        } else {
          analysis = placeholderAnalysis("Add a Groq key (it's free) to get the written analysis and your ranked action plan. The scores below are already complete.");
        }
        emit(ctrl, { kind: "pass", id: "gaps", status: "complete", message: analysis.gaps.length ? `Found ${plural(analysis.gaps.length, "gap", "gaps")} worth closing` : "Gaps identified" });

        // ══ PASS 4/4 — Synthesizing recommendations + saving ════════════════
        emit(ctrl, { kind: "pass", id: "synth", status: "active", message: "Synthesizing recommendations…" });

        // LLM sentiment on top HN comments — silent enhancement, no row.
        if (hn && hn.comments.length > 0 && llmAvail && llmConfig) {
          try {
            const sentimentResp = await route({
              task: "classify",
              messages: [
                { role: "system", content: "Analyze sentiment of these Hacker News comments about a developer tool. Return JSON: {\"positive\":number,\"neutral\":number,\"negative\":number,\"keyThemes\":[\"string\"]}" },
                { role: "user", content: `Comments about "${toolName}":\n${hn.comments.slice(0, 20).map((c) => c.text).join("\n---\n")}` },
              ],
              responseFormat: "json",
              maxTokens: 300,
              config: { [`${llmConfig.provider}Key`]: llmConfig.apiKey, preferredProvider: llmConfig.provider },
            });
            const sentiment = parseJSON<{ positive: number; neutral: number; negative: number; keyThemes: string[] }>(sentimentResp);
            communityData.hackernews.sentiment = sentiment;
          } catch { /* non-fatal */ }
        }

        await saveReport({
          id: reportId,
          createdAt: new Date().toISOString(),
          repoFullName: `${owner}/${repoName}`,
          repoUrl: String(repoUrl),
          websiteUrl: String(websiteUrl),
          toolDescription: String(userInput.description ?? autoDetect.description ?? ""),
          challenge: gtmChallenge,
          role,
          stage,
          score: scores,
          githubData: github,
          communityData,
          contentData,
          packagesData,
          searchData,
          analysis,
          readmeQuality,
          autoDetect,
          websiteAssessment,
        });

        // A short beat so this final row is legible before the canvas hands off.
        await sleep(420);
        emit(ctrl, { kind: "pass", id: "synth", status: "complete", message: analysis.recommendations.length ? `${plural(analysis.recommendations.length, "move", "moves")}, ranked by impact` : "Recommendations ready" });

        emit(ctrl, { kind: "done", reportId, composite: scores.composite, grade: scores.grade });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Pipeline failed";
        console.error("[analyze]", message);
        emit(ctrl, { kind: "error", message });
      } finally {
        ctrl.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type":  "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection":    "keep-alive",
      "X-Accel-Buffering": "no", // Disable Nginx buffering for SSE
    },
  });
}
