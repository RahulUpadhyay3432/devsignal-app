"use client";

// "Where developers find you" — the screenshot moment.
// An infographic of every channel a developer could discover the tool through:
// icon, presence-strength bar, count, and a one-line insight. Confirmed gaps on
// high-value channels are flagged in amber. Built to be shared.

import type {
  GitHubHealthData, CommunityBuzzData, ContentLandscapeData, CrossSignalAnalysis,
} from "@/lib/types";
import { PlatformIcon, type PlatformKey } from "./PlatformIcons";
import { ShareScorecard } from "./ShareScorecard";

interface Row {
  key: PlatformKey;
  name: string;
  count: number;
  insight: string;
  highValue: boolean;
  locked: boolean; // needs an API key — presence is unknown, not a gap
}

export function WhereDevelopersFindYou({
  reportId, repoName, github, community, content, analysis,
}: {
  reportId: string;
  repoName: string;
  github: GitHubHealthData;
  community: CommunityBuzzData;
  content: ContentLandscapeData;
  analysis: CrossSignalAnalysis;
}) {
  const so = community.stackoverflow.derived;
  const hn = community.hackernews;
  const devto = community.devto.derived;
  const yt = content.youtube;
  const blogs = content.blogs.byPlatform;
  const blogsLocked = Object.keys(content.blogs.derived.totalByPlatform).length === 0;

  const rows: Row[] = [
    { key: "github",       name: "GitHub",        count: github.crossRepoMentions.length, highValue: true,  locked: false,
      insight: github.crossRepoMentions.length > 0 ? `${github.crossRepoMentions.length} repos reference you` : "No external references" },
    { key: "stackoverflow",name: "Stack Overflow",count: so.totalQuestions, highValue: true,  locked: false,
      insight: so.totalQuestions > 0 ? `${so.answerRate}% of questions answered` : "No questions asked yet" },
    { key: "youtube",      name: "YouTube",       count: yt.derived.totalVideos, highValue: true, locked: !yt.enabled,
      insight: !yt.enabled ? "Add a YouTube key to measure" : yt.derived.totalVideos > 0 ? `${yt.derived.totalViews.toLocaleString()} total views` : "No tutorials exist" },
    { key: "hackernews",   name: "Hacker News",   count: hn.stories.length, highValue: false, locked: false,
      insight: hn.stories.length > 0 ? `avg ${hn.avgPoints} points per story` : "Never reached the front page" },
    { key: "devto",        name: "Dev.to",        count: devto.totalArticles, highValue: false, locked: false,
      insight: devto.totalArticles > 0 ? `${devto.totalReactions} reactions` : "No articles published" },
    { key: "medium",       name: "Medium",        count: blogs.medium.length, highValue: true, locked: blogsLocked,
      insight: blogsLocked ? "Add a Serper key to measure" : blogs.medium.length > 0 ? `${blogs.medium.length} articles` : "No coverage" },
    { key: "substack",     name: "Substack",      count: blogs.substack.length, highValue: true, locked: blogsLocked,
      insight: blogsLocked ? "Add a Serper key to measure" : blogs.substack.length > 0 ? `${blogs.substack.length} newsletters` : "No newsletter coverage" },
    { key: "hashnode",     name: "Hashnode",      count: blogs.hashnode.length, highValue: false, locked: blogsLocked,
      insight: blogsLocked ? "—" : blogs.hashnode.length > 0 ? `${blogs.hashnode.length} articles` : "No coverage" },
    { key: "freecodecamp", name: "freeCodeCamp",  count: blogs.freecodecamp.length, highValue: false, locked: blogsLocked,
      insight: blogsLocked ? "—" : blogs.freecodecamp.length > 0 ? `${blogs.freecodecamp.length} articles` : "No coverage" },
    { key: "kaggle",       name: "Kaggle",        count: blogs.kaggle.length, highValue: false, locked: blogsLocked,
      insight: blogsLocked ? "—" : blogs.kaggle.length > 0 ? `${blogs.kaggle.length} notebooks` : "No notebooks" },
  ];

  // Sort: strongest presence first, then confirmed gaps, then locked/unknown last.
  const ranked = [...rows].sort((a, b) => {
    if (a.locked !== b.locked) return a.locked ? 1 : -1;
    return b.count - a.count;
  });

  const present = ranked.filter((r) => !r.locked);
  const maxCount = Math.max(...present.map((r) => r.count), 1);
  const totalReach = present.reduce((s, r) => s + r.count, 0);
  const activeChannels = present.filter((r) => r.count > 0).length;

  // Confirmed gaps = high-value channels with zero presence (measured, not locked).
  const gapRows = ranked.filter((r) => r.highValue && r.count === 0 && !r.locked);
  // Prefer the LLM's gap statements (richer, sometimes competitor-aware); fall
  // back to honest synthesized copy from the zero-presence high-value channels.
  const llmGaps = (analysis.contentLandscapeSummary?.contentGaps ?? []).filter(Boolean).slice(0, 3);
  const gapMessages = llmGaps.length > 0
    ? llmGaps
    : gapRows.map((r) => `No ${r.name} presence yet${r.key === "substack" ? " — where practitioners write in depth" : ""}.`);

  // Presence strength: log scale so a 2,000-question channel doesn't flatten a
  // 12-article one; floor at 10% so any real presence stays visible.
  const strength = (count: number) =>
    count <= 0 ? 0 : Math.max(10, Math.round((Math.log10(count + 1) / Math.log10(maxCount + 1)) * 100));

  const topCreators = yt.derived.topCreators.slice(0, 3);

  return (
    <section style={{
      borderRadius: "12px", border: "1px solid var(--border)",
      backgroundColor: "var(--surface-1)", boxShadow: "var(--shadow-card)", overflow: "hidden",
      animation: "card-enter 200ms ease-out forwards", animationDelay: "80ms", opacity: 0,
    }}>
      {/* Header */}
      <div style={{
        display: "flex", alignItems: "flex-start", justifyContent: "space-between",
        gap: "16px", padding: "20px 24px 16px", flexWrap: "wrap",
      }}>
        <div>
          <h2 style={{
            margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "19px", fontWeight: 600,
            letterSpacing: "-0.03em", color: "var(--ink)",
          }}>
            Where developers find {repoName}
          </h2>
          <p style={{ margin: "5px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)" }}>
            <span style={{ fontFamily: "var(--font-geist-mono)", fontWeight: 600, color: "var(--ink)" }}>
              {totalReach.toLocaleString()}
            </span>{" "}
            touchpoints across{" "}
            <span style={{ fontFamily: "var(--font-geist-mono)", fontWeight: 600, color: "var(--ink)" }}>
              {activeChannels}
            </span>{" "}
            of {present.length} channels
          </p>
        </div>
        <ShareScorecard reportId={reportId} repoName={repoName} />
      </div>

      {/* Platform rows */}
      <div style={{ padding: "4px 24px 8px" }}>
        {ranked.map((r, i) => {
          const isGap = r.highValue && r.count === 0 && !r.locked;
          const accent = r.locked ? "var(--ink-subtle)" : isGap ? "var(--warning)" : r.count > 0 ? "var(--blue)" : "var(--ink-subtle)";
          const w = strength(r.count);
          return (
            <div key={r.key} style={{
              display: "grid",
              gridTemplateColumns: "28px minmax(0,1.1fr) minmax(0,1.4fr) auto",
              alignItems: "center", gap: "14px",
              padding: "11px 0",
              borderTop: i === 0 ? "none" : "1px solid var(--border-subtle)",
            }}>
              {/* Icon tile */}
              <span style={{
                width: "28px", height: "28px", borderRadius: "7px",
                display: "flex", alignItems: "center", justifyContent: "center",
                backgroundColor: r.locked ? "var(--surface-2)" : isGap ? "var(--warning-muted)" : r.count > 0 ? "var(--blue-muted)" : "var(--surface-2)",
                border: `1px solid ${isGap ? "rgba(217,119,6,0.28)" : r.count > 0 && !r.locked ? "var(--blue-border)" : "var(--border)"}`,
                color: accent, flexShrink: 0,
              }}>
                <PlatformIcon platform={r.key} />
              </span>

              {/* Name + insight */}
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
                  <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", fontWeight: 500, color: r.count > 0 && !r.locked ? "var(--ink)" : "var(--ink-muted)", whiteSpace: "nowrap" }}>
                    {r.name}
                  </span>
                  {isGap && (
                    <span style={{
                      fontSize: "9px", fontWeight: 600, letterSpacing: "0.06em",
                      textTransform: "uppercase", color: "var(--warning)",
                      backgroundColor: "var(--warning-muted)", border: "1px solid rgba(217,119,6,0.3)",
                      borderRadius: "3px", padding: "1px 5px", lineHeight: 1.4,
                    }}>
                      Gap
                    </span>
                  )}
                </div>
                <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)" }}>
                  {r.insight}
                </span>
              </div>

              {/* Presence bar */}
              <div style={{ height: "8px", borderRadius: "4px", backgroundColor: "var(--surface-3)", overflow: "hidden", position: "relative" }}>
                {r.locked ? (
                  // unknown — dashed neutral hint, not a filled bar
                  <div style={{ position: "absolute", inset: 0, borderRadius: "4px", border: "1px dashed var(--border-strong)" }} />
                ) : (
                  <div style={{
                    height: "100%", width: `${w}%`, borderRadius: "4px",
                    backgroundColor: accent,
                    transformOrigin: "left center",
                    animation: "bar-grow 500ms cubic-bezier(0.16,1,0.3,1) both",
                    animationDelay: `${180 + i * 45}ms`,
                  }} />
                )}
              </div>

              {/* Count */}
              <span style={{
                fontFamily: "var(--font-geist-mono)", fontSize: "15px", fontWeight: 600,
                fontVariantNumeric: "tabular-nums", letterSpacing: "-0.03em",
                color: r.locked ? "var(--ink-subtle)" : isGap ? "var(--warning)" : r.count > 0 ? "var(--ink)" : "var(--ink-subtle)",
                textAlign: "right", minWidth: "44px",
              }}>
                {r.locked ? "—" : r.count.toLocaleString()}
              </span>
            </div>
          );
        })}
      </div>

      {/* Gap callouts */}
      {gapMessages.length > 0 && (
        <div style={{ padding: "8px 24px 4px" }}>
          <div style={{
            display: "flex", flexDirection: "column", gap: "1px",
            borderRadius: "8px", overflow: "hidden",
            border: "1px solid rgba(217,119,6,0.25)",
          }}>
            <div style={{
              padding: "9px 14px", backgroundColor: "var(--warning-muted)",
              display: "flex", alignItems: "center", gap: "8px",
            }}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" style={{ color: "var(--warning)", flexShrink: 0 }}>
                <path d="M7 1.5 13 12H1L7 1.5Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
                <path d="M7 5.5v3M7 10.2v.05" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
              <span style={{ fontSize: "10px", fontWeight: 600, color: "var(--warning)" }}>
                Coverage gaps to close
              </span>
            </div>
            {gapMessages.map((g, i) => (
              <div key={i} style={{
                padding: "10px 14px", backgroundColor: "var(--surface-2)",
                fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)",
                lineHeight: 1.5,
              }}>
                {g}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top creators */}
      {topCreators.length > 0 && (
        <div style={{ padding: "14px 24px 20px", display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)" }}>
            Top creators:
          </span>
          {topCreators.map((c) => (
            <span key={c.channel} style={{
              display: "inline-flex", alignItems: "baseline", gap: "6px",
              padding: "3px 9px", borderRadius: "5px",
              backgroundColor: "var(--surface-2)", border: "1px solid var(--border)",
            }}>
              <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-muted)" }}>{c.channel}</span>
              <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "10px", color: "var(--ink-subtle)" }}>{c.totalViews.toLocaleString()}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
