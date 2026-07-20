// Fixtures for building the read screens in isolation (build step 1→2).
//
// These are ILLUSTRATIVE, not real data — used only to develop and review the
// three screens before the live /api/read pipeline is wired. The shipped flow
// streams real results; nothing here is shown to a user as fact.

import type { ReadResult } from "./types";

// A healthy, data-rich repo — exercises every card at full density.
export const FIXTURE_READ: ReadResult = {
  repo: {
    fullName: "lumeo/streamsync",
    displayName: "StreamSync",
    category: "Change-data-capture / streaming ETL",
    language: "Go",
  },
  diagnosis: {
    headline: "Strong adoption, almost no narrative.",
    oneLiner:
      "Engineers at real data teams are starring and shipping with StreamSync, but the public conversation is written by your competitors. You're winning in private and losing the search results.",
    challenge: "competitive",
  },
  stats: {
    stars: 8420,
    forks: 612,
    externalContributors: 143,
    downloads: "210k/mo · Go module",
    communitySize: 1900,
    starsDelta30d: 540,
  },
  stargazers: {
    resolved: 173,
    sampled: 500,
    companies: [
      { name: "Datadog", count: 9, domain: "datadoghq.com" },
      { name: "Shopify", count: 7, domain: "shopify.com" },
      { name: "Ramp", count: 5, domain: "ramp.com" },
      { name: "Vercel", count: 4, domain: "vercel.com" },
      { name: "Notion", count: 4, domain: "notion.so" },
      { name: "Retool", count: 3, domain: "retool.com" },
      { name: "Linear", count: 3, domain: "linear.app" },
      { name: "Cloudflare", count: 3, domain: "cloudflare.com" },
      { name: "Render", count: 2, domain: "render.com" },
      { name: "Supabase", count: 2, domain: "supabase.com" },
      { name: "PlanetScale", count: 2, domain: "planetscale.com" },
      { name: "Fly.io", count: 2, domain: "fly.io" },
    ],
  },
  mentions: [
    {
      source: "Hacker News",
      url: "https://news.ycombinator.com/item?id=00000001",
      snippet:
        "On a Show HN for a rival tool, a commenter said they reached for StreamSync once Debezium's operational overhead got too high.",
      date: "2026-05-22",
      sentiment: "pos",
    },
    {
      source: "Reddit",
      url: "https://www.reddit.com/r/dataengineering/comments/00000002",
      snippet:
        "In r/dataengineering, someone comparing CDC options called StreamSync easy to self-host but worried the docs thin out past the quick-start.",
      date: "2026-05-09",
      sentiment: "neutral",
    },
    {
      source: "Reddit",
      url: "https://www.reddit.com/r/dataengineering/comments/00000003",
      snippet:
        "A thread on replacing a managed pipeline mentioned StreamSync as the self-hosted choice that didn't fall over at higher write volumes.",
      date: "2026-04-28",
      sentiment: "pos",
    },
    {
      source: "Search",
      url: "https://example.dev/cdc-tools-2026",
      snippet:
        "A 'best CDC tools' roundup listed StreamSync briefly but pointed readers to a competitor's comparison page for the details.",
      date: "2026-04-15",
      sentiment: "neutral",
    },
  ],
  mentionInsight:
    "You come up mostly as the answer to 'Debezium is too heavy' — a wedge you don't claim anywhere on your own site.",
  absences: [
    { name: "No 'StreamSync vs Debezium' comparison page", type: "comparison" },
    { name: "Not on the Awesome-CDC list", type: "list", url: "https://github.com/topics/change-data-capture" },
    { name: "No published Helm chart", type: "registry" },
    { name: "No Stack Overflow tag", type: "channel" },
  ],
  firstMove:
    "Publish a 'StreamSync vs Debezium' page this week. The comparison already happens in threads without you — own the wording, the benchmarks, and the migration steps, then link it from your README and docs nav.",
  communityLinks: [
    { platform: "slack", url: "https://streamsync.slack.com", label: "Slack community" },
    { platform: "discord", url: "https://discord.gg/streamsync", label: "Discord server" },
  ],
};

// A brand-new repo — exercises every honest empty/thin state.
export const FIXTURE_READ_THIN: ReadResult = {
  repo: {
    fullName: "ana/tinyqueue",
    displayName: "tinyqueue",
    category: "Developer library",
    language: "TypeScript",
  },
  diagnosis: {
    headline: "Too early to read much yet.",
    oneLiner:
      "Not enough public signal to triangulate who's adopting tinyqueue or what's being said. Normal this early — the move is to create the first signals, not chase them.",
    challenge: "awareness",
  },
  stats: {
    stars: 38,
    forks: 3,
    externalContributors: 1,
  },
  stargazers: {
    resolved: 4,
    sampled: 38,
    companies: [
      { name: "Begin", count: 1, domain: "begin.com" },
      { name: "Hashnode", count: 1, domain: "hashnode.com" },
    ],
  },
  mentions: [],
  mentionInsight: "No mentions across Reddit or Hacker News yet.",
  absences: [
    { name: "Not published to npm", type: "registry" },
    { name: "No README quick-start", type: "channel" },
  ],
  firstMove:
    "Ship a first release to npm and post a short 'why I built this' to one community you already read. One real external signal beats ten more commits right now.",
  communityLinks: [],
};
