// ContentLandscape — "Where Developers Find You" section (weight: 20%)
// The visual content ecosystem map described in spec § 10.
// Shows platform-by-platform breakdown with bar + metadata:
//   YouTube, Medium, Substack, Hashnode, Kaggle, freeCodeCamp,
//   Dev.to, Stack Overflow, Hacker News, Reddit, GitHub, Product Hunt,
//   "Best of" lists.
//
// Highlights: top content creators, content gaps (platforms with 0 results
// where competitors have coverage), content freshness %.
//
// Chart: <ContentMap> — radar or horizontal bar across all platforms
// TODO: implement platform rows, gap warnings, creator list

import type { ContentLandscapeData, CommunityBuzzData, SearchVisibilityData, ModuleScore } from "@/lib/types";
import { ModuleCard } from "./ModuleCard";

interface ContentLandscapeProps {
  content: ContentLandscapeData;
  community: CommunityBuzzData; // for HN/SO/Reddit rows
  search: SearchVisibilityData; // for "best of" presence
  score: ModuleScore;
}

export function ContentLandscape({ content, community, search, score }: ContentLandscapeProps) {
  const { youtube, blogs, producthunt } = content;
  void community; void search;

  return (
    <ModuleCard score={score} id="content">
      <div className="space-y-3">
        {/* Platform rows */}
        <PlatformRow
          name="YouTube"
          count={youtube.derived.totalVideos}
          meta={`${youtube.derived.totalViews.toLocaleString()} total views`}
          enabled={youtube.enabled}
        />
        <PlatformRow
          name="Medium"
          count={blogs.byPlatform.medium.length}
        />
        <PlatformRow
          name="Substack"
          count={blogs.byPlatform.substack.length}
        />
        <PlatformRow
          name="Hashnode"
          count={blogs.byPlatform.hashnode.length}
        />
        <PlatformRow
          name="Dev.to"
          count={community.devto.derived.totalArticles}
          meta={`${community.devto.derived.totalReactions} reactions`}
        />
        <PlatformRow
          name="freeCodeCamp"
          count={blogs.byPlatform.freecodecamp.length}
        />
        <PlatformRow
          name="Kaggle"
          count={blogs.byPlatform.kaggle.length}
        />
        {producthunt.enabled && producthunt.launches.length > 0 && (
          <PlatformRow
            name="Product Hunt"
            count={producthunt.launches.length}
            meta={`${producthunt.launches[0]?.votesCount ?? 0} upvotes`}
          />
        )}
      </div>

      {/* TODO: <ContentMap data={content} community={community} /> */}
      {/* TODO: top content creators list */}
      {/* TODO: content gap warnings */}
    </ModuleCard>
  );
}

function PlatformRow({
  name,
  count,
  meta,
  enabled = true,
}: {
  name: string;
  count: number;
  meta?: string;
  enabled?: boolean;
}) {
  const pct = Math.min(100, count * 8); // rough visual scaling

  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="w-28 text-muted-foreground">{name}</span>
      <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
        {enabled && count > 0 && (
          <div className="h-full rounded-full bg-primary/70" style={{ width: `${pct}%` }} />
        )}
      </div>
      <span className="tabular-nums w-12 text-right">
        {enabled ? count : "—"}
      </span>
      {meta && <span className="text-muted-foreground hidden md:block">{meta}</span>}
    </div>
  );
}
