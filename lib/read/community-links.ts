// Community link detection from the README (already fetched in the repo stage).
// Zero network cost — pure regex over the markdown text.
// Detected links surface on the read as facts and feed synthesis as context.
// DETECT ONLY — never attempts to read inside Slack/Discord/etc.

export interface CommunityLink {
  platform: "slack" | "discord" | "discourse" | "matrix" | "blog";
  url: string;
  label: string;
}

const PATTERNS: Array<{ platform: CommunityLink["platform"]; re: RegExp; label: string }> = [
  {
    platform: "slack",
    re: /https?:\/\/[^\s\)\"\'<>\]]+slack[^\s\)\"\'<>\]]+/gi,
    label: "Slack community",
  },
  {
    platform: "discord",
    re: /https?:\/\/discord(?:\.gg|\.com\/invite\/)[^\s\)\"\'<>\]]+/gi,
    label: "Discord server",
  },
  {
    platform: "discourse",
    re: /https?:\/\/[^\s\)\"\'<>\]]*discuss\.[^\s\)\"\'<>\]]+/gi,
    label: "Discussion forum",
  },
  {
    platform: "matrix",
    re: /https?:\/\/(?:matrix\.to\/#\/|app\.element\.io\/#\/room\/)[^\s\)\"\'<>\]]+/gi,
    label: "Matrix channel",
  },
  {
    platform: "blog",
    re: /https?:\/\/[^\s\)\"\'<>\]]*(?:\/blog(?:\/|$)|\/changelog(?:\/|$)|medium\.com\/[^\s\)\"\'<>\]]+|[^\s\)\"\'<>\]]+\.hashnode\.(com|dev)|substack\.com\/[^\s\)\"\'<>\]]+)/gi,
    label: "Blog",
  },
];

export function detectCommunityLinks(readme: string | null): CommunityLink[] {
  if (!readme) return [];
  const seenUrls = new Set<string>();
  const seenPlatforms = new Set<string>();
  const links: CommunityLink[] = [];
  for (const { platform, re, label } of PATTERNS) {
    if (seenPlatforms.has(platform)) continue;
    re.lastIndex = 0;
    for (const m of readme.matchAll(re)) {
      const url = m[0].replace(/[)\]'".,;:]+$/, "");
      if (!seenUrls.has(url)) {
        seenUrls.add(url);
        seenPlatforms.add(platform);
        links.push({ platform, url, label });
        if (links.length >= 5) return links;
        break; // one per platform
      }
    }
  }
  return links;
}
