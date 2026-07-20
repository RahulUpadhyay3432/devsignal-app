import { NextRequest, NextResponse } from "next/server";
import { route, parseJSON, GTM_PERSONA, ANTI_GENERIC } from "@/lib/llm-router";
import { assessReadmeQuality } from "@/lib/llm";
import type { CrossSignalAnalysis, GTMScore, GitHubHealthData, CommunityBuzzData, ContentLandscapeData, PackageAdoptionData, SearchVisibilityData } from "@/lib/types";

export const maxDuration = 60;

// ─── Prompt for cross-signal synthesis (Call 2) ──────────────────────────────

function buildSynthesisPrompt(
  toolName: string,
  scores: GTMScore,
  github: GitHubHealthData,
  community: CommunityBuzzData,
  content: ContentLandscapeData,
  packages: PackageAdoptionData,
  search: SearchVisibilityData
): string {
  const npm = packages.npm;
  const pypi = packages.pypi;
  const dl = npm.enabled ? `npm: ${npm.weeklyDownloads.toLocaleString()}/week`
    : pypi.enabled ? `PyPI: ${pypi.lastWeek.toLocaleString()}/week` : "no package";

  return `Analyze these GTM signals for "${toolName}" and return a JSON object.

SCORES:
Composite: ${scores.composite}/100 (${scores.grade})
GitHub: ${Math.round(scores.modules.github.rawScore)}/100 | Community: ${Math.round(scores.modules.community.rawScore)}/100 | Content: ${Math.round(scores.modules.content.rawScore)}/100 | Packages: ${Math.round(scores.modules.packages.rawScore)}/100 | Search: ${Math.round(scores.modules.search.rawScore)}/100

KEY DATA POINTS:
- Stars: ${github.repo.stars.toLocaleString()} | Forks: ${github.repo.forks.toLocaleString()} | Contributors: ${github.derived.contributorCount}
- Community commits: ${Math.round(github.derived.communityCommitPct)}%
- HN stories (90d): ${community.hackernews.recentStoryCount} | Avg points: ${community.hackernews.avgPoints}
- SO questions: ${community.stackoverflow.derived.totalQuestions} | Answer rate: ${community.stackoverflow.derived.answerRate}%
- Dev.to articles: ${community.devto.derived.totalArticles}
- Downloads: ${dl}
- YouTube tutorials: ${content.youtube.derived.totalVideos} (${content.youtube.derived.totalViews.toLocaleString()} views)
- Cross-repo mentions: ${github.crossRepoMentions.length}
- Search rank: ${search.derived.primaryKeywordRank ? `#${search.derived.primaryKeywordRank}` : "not found"}

Return this exact JSON structure (no markdown):
{
  "executive_summary": "3 sentences. First: what this tool IS and where it stands. Second: strongest signal. Third: most urgent gap.",
  "overall_grade_rationale": "2 sentences explaining the ${scores.grade} grade with specific numbers.",
  "strengths": [{ "title": "...", "evidence": "specific data", "data_points": ["..."] }],
  "gaps": [{ "title": "...", "evidence": "specific data", "opportunity": "concrete action", "data_points": ["..."] }],
  "cross_signal_insights": [{ "insight": "signal A vs signal B", "signals": ["module1","module2"], "implication": "what this means for GTM" }],
  "recommendations": [{ "priority": 1, "action": "...", "expected_impact": "...", "effort": "low|medium|high", "timeline": "this week|this month|this quarter" }],
  "content_landscape_summary": {
    "where_developers_find_you": { "youtube": ${content.youtube.derived.totalVideos}, "medium": ${content.blogs?.byPlatform?.medium?.length ?? 0}, "devto": ${community.devto.derived.totalArticles} },
    "content_gaps": ["..."],
    "top_content_creators": ["..."]
  },
  "competitive_positioning": "1-2 sentences on market positioning vs likely alternatives."
}`;
}

// ─── Route ───────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { scores, github, community, content, packages, search, readmeContent, toolName, llmConfig } = body as {
    scores: GTMScore;
    github: GitHubHealthData;
    community: CommunityBuzzData;
    content: ContentLandscapeData;
    packages: PackageAdoptionData;
    search: SearchVisibilityData;
    readmeContent: string | null;
    toolName: string;
    llmConfig?: { provider: "groq" | "openai" | "anthropic"; apiKey: string };
  };

  const systemPrompt = `${GTM_PERSONA}\n\n${ANTI_GENERIC}

FEW-SHOT EXAMPLE (for tone calibration only, do not copy content):
Good insight: "Stars growing 22% week-over-week but Stack Overflow questions flat for 60 days. Users are adopting but the onboarding experience is creating silent drop-off, not community support demand."
Bad insight: "This tool has good GitHub metrics and could improve its community presence." [too vague, no numbers]`;

  try {
    // Call 2: Cross-signal analysis
    const analysisResponse = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: buildSynthesisPrompt(toolName, scores, github, community, content, packages, search) },
      ],
      responseFormat: "json",
      maxTokens: 2000,
      config: llmConfig ? { [llmConfig.provider + "Key"]: llmConfig.apiKey, preferredProvider: llmConfig.provider } : {},
    });

    const raw = parseJSON<Record<string, unknown>>(analysisResponse);

    // Normalize field names (LLM might use snake_case)
    const normalized: CrossSignalAnalysis = {
      executiveSummary:       String(raw.executiveSummary      ?? raw.executive_summary      ?? ""),
      overallGradeRationale:  String(raw.overallGradeRationale ?? raw.overall_grade_rationale ?? ""),
      strengths:              (raw.strengths ?? []) as CrossSignalAnalysis["strengths"],
      gaps:                   (raw.gaps ?? []) as CrossSignalAnalysis["gaps"],
      crossSignalInsights:    (raw.crossSignalInsights ?? raw.cross_signal_insights ?? []) as CrossSignalAnalysis["crossSignalInsights"],
      recommendations:        (raw.recommendations ?? []) as CrossSignalAnalysis["recommendations"],
      contentLandscapeSummary: (raw.contentLandscapeSummary ?? raw.content_landscape_summary ?? {
        whereDevelopersYouFindYou: {}, contentGaps: [], topContentCreators: [],
      }) as CrossSignalAnalysis["contentLandscapeSummary"],
      competitivePositioning: String(raw.competitivePositioning ?? raw.competitive_positioning ?? ""),
    };

    // Call 3: README quality (only if we have readme content)
    let readmeQuality = null;
    if (readmeContent && llmConfig) {
      try {
        readmeQuality = await assessReadmeQuality(readmeContent, llmConfig);
      } catch {
        // Non-fatal
      }
    }

    return NextResponse.json({ analysis: normalized, readmeQuality });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Insights failed" }, { status: 500 });
  }
}
