// CommunityBuzz — module card for Community Buzz Score (weight: 20%)
// Surfaces signals from: Hacker News, Stack Overflow, Reddit (optional),
//                        Dev.to, GitHub cross-repo mentions.
//
// Layout:
//   - HN: story count (last 90d), avg points, sentiment pill
//   - SO: question count, answer rate, top unanswered questions
//   - Reddit: mention count by subreddit (if enabled)
//   - Dev.to: article count + total reactions
//   - Cross-repo: repos referencing the tool across GitHub
//
// Chart: <CommunityTimeline> — mentions over time across all platforms
// TODO: implement feed items, sentiment pills, unanswered Q list

import type { CommunityBuzzData, ModuleScore } from "@/lib/types";
import { ModuleCard } from "./ModuleCard";

interface CommunityBuzzProps {
  data: CommunityBuzzData;
  score: ModuleScore;
}

export function CommunityBuzz({ data, score }: CommunityBuzzProps) {
  const { hackernews, stackoverflow, reddit, devto } = data;

  return (
    <ModuleCard score={score} id="community">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Metric label="HN stories (90d)" value={hackernews.recentStoryCount.toString()} />
        <Metric label="HN avg points" value={Math.round(hackernews.avgPoints).toString()} />
        <Metric label="SO questions" value={stackoverflow.derived.totalQuestions.toString()} />
        <Metric label="SO answer rate" value={`${Math.round(stackoverflow.derived.answerRate)}%`} />
        <Metric label="Dev.to articles" value={devto.derived.totalArticles.toString()} />
        <Metric label="Dev.to reactions" value={devto.derived.totalReactions.toString()} />
        {reddit.enabled && (
          <>
            <Metric label="Reddit mentions" value={reddit.posts.length.toString()} />
            <Metric label="Top subreddit" value={topSubreddit(reddit.subredditBreakdown)} />
          </>
        )}
      </div>

      {/* TODO: <CommunityTimeline data={data} /> */}
      {/* TODO: HN sentiment pill */}
      {/* TODO: Unanswered SO questions list */}
    </ModuleCard>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function topSubreddit(breakdown: Record<string, number>): string {
  const entries = Object.entries(breakdown).sort((a, b) => b[1] - a[1]);
  return entries[0] ? `r/${entries[0][0]} (${entries[0][1]})` : "—";
}
