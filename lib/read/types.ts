// The Read — typed contract for the first-run experience (spec §5 / §7 Stage 0).
//
// This is the single shape the UI consumes and the pipeline emits. The three
// screens (repo input → scan → read) are built against this first, with a
// fixture, then the real /api/read pipeline fills it in. Answer-first: the
// diagnosis leads; everything else is evidence for it. No composite score.
//
// Honesty rules baked into the shape:
//  - `stargazers.{resolved,sampled}` force the coverage line ("Of N stars, M
//    list a company") — never imply we resolved everyone.
//  - `mentions[].snippet` is always PARAPHRASED, never a verbatim quote.
//  - optional stats are absent (not zero) when there's no signal, so the UI can
//    show a delta/registry only where one truly exists.

export type ReadSentiment = "pos" | "neg" | "neutral";

// The single most important GTM challenge inferred from the read. Synthesis
// picks the best-fit enum; the UI pre-selects it in the chip selector so the
// user can confirm or correct before signing in.
export type ReadChallenge =
  | "awareness"       // product is largely unknown; no brand recognition
  | "search"          // not discoverable in relevant searches or registries
  | "community"       // no active developer community yet
  | "activation"      // stars/downloads exist but conversion to active usage is weak
  | "prioritization"  // many accounts present; unclear which to pursue first
  | "intent"          // accounts visible but no signal on readiness to adopt/buy
  | "competitive";    // losing ground to a named competitor in the same space

export interface ReadRepoIdentity {
  fullName: string;     // "owner/repo"
  displayName: string;  // friendly name ("StreamSync")
  category: string;     // synthesized one-liner category ("Change-data-capture")
  language: string;     // primary language
}

export interface ReadDiagnosis {
  headline: string;     // the verdict — large, answer-first
  oneLiner: string;     // the supporting sentence, muted
  challenge: ReadChallenge; // inferred GTM gap; user can confirm or override in the chip selector
}

export interface ReadStats {
  stars: number;
  forks: number;
  externalContributors: number;
  downloads?: string;        // pre-formatted ("210k/mo npm") — absent if no package
  communitySize?: number;    // absent if unknown
  starsDelta30d?: number;     // absent if we couldn't measure velocity
}

export interface ReadCompany {
  name: string;
  count: number;     // how many sampled stargazers resolved to this company
  domain?: string;
}

export interface ReadStargazers {
  resolved: number;  // sampled stargazers that list a company
  sampled: number;   // how many (most-recent-first) we looked at
  companies: ReadCompany[];
}

export interface ReadMention {
  source: string;            // "Hacker News" | "Reddit" | "Search" | ...
  url: string;
  snippet: string;           // PARAPHRASED synthesis, never verbatim
  date: string;              // ISO-8601 (UI formats it)
  sentiment?: ReadSentiment;
}

export interface ReadAbsence {
  name: string;              // "No 'X vs Y' comparison page"
  type: string;              // "comparison" | "list" | "registry" | "channel"
  url?: string;              // where it should exist, when knowable
}

export interface ReadCommunityLink {
  platform: string;   // "slack" | "discord" | "discourse" | "matrix" | "blog"
  url: string;
  label: string;      // "Slack community" | "Discord server" | ...
}

// "Who runs it" — companies that reference the tool in their own stack, resolved
// from GitHub code search. Deterministic: real repos → real owners → companies.
export interface ReadUsageCompany {
  name: string;
  references: number;   // distinct repos owned by this company that reference the tool
  sampleRepo?: string;  // one example "owner/repo", for an honest, clickable proof point
}

export interface ReadUsage {
  available: boolean;   // false when no token or the tool name is too generic to search
  profile: "run" | "import"; // run = infra/config search; import = dependency-manifest search
  sampled: number;      // distinct repos inspected after the deterministic gate
  resolved: number;     // of those, how many resolved to a company
  companies: ReadUsageCompany[];
}

// "Stars AND hires" — companies behind the stars that are ALSO hiring an
// in-category role. The band IS the cross-relation: every row is a resolved
// stargazer company with a real, dated, linkable open posting from a public ATS.
export interface ReadHiringCompany {
  name: string;
  role: string;          // the matched in-category role title
  url: string;           // working link to the live posting
  postedAt: string;      // ISO date of the posting (or "" if the ATS omits it)
  ats: "greenhouse" | "lever" | "ashby";
  stargazerCount?: number; // how many sampled stargazers resolved to this company
  whyInCategory?: string;  // one-line AI reason the role is genuinely in-category (<=12 words)
}

export interface ReadHiring {
  available: boolean;       // false when no token, no role keywords, or nothing probed
  sampled: number;          // stargazer companies whose ATS boards we probed
  resolved: number;         // of those, how many have a verified in-category open role
  companies: ReadHiringCompany[];
  roleKeywords: string[];   // the specific role phrases we searched (honest coverage line)
}

// Package adoption — the real, aggregate demand signal from the registries: how many
// pull the package weekly, how fast that is growing, and how many other packages depend
// on it. This is honest DIAGNOSIS (adoption is real and growing), NOT a named buyer:
// downloads are not attributable to a company (the attributable adopters live in `usage`).
export interface ReadPackageAdoption {
  ecosystem: "npm" | "pypi";
  packageName: string;
  weeklyDownloads: number;
  wowGrowthPct: number | null;      // week-over-week % from the download time series (npm); null when unknown
  dependentsCount: number | null;   // Libraries.io: packages that depend on this; null without a key/data
  dependentReposCount: number | null;
  sourcerank: number | null;        // Libraries.io sourcerank 0-30
}

export interface ReadResult {
  repo: ReadRepoIdentity;
  diagnosis: ReadDiagnosis;
  stats: ReadStats;
  stargazers: ReadStargazers;
  mentions: ReadMention[];
  mentionInsight: string;    // synthesized pattern across the mentions
  absences: ReadAbsence[];
  firstMove: string;         // the "where I'd start" line
  communityLinks: ReadCommunityLink[];  // detected from README; empty when none found
  usage?: ReadUsage;         // companies that reference the tool in their stack (code search)
  usageOverlap?: string[];   // company names that BOTH star AND run the tool — the premium signal
  hiring?: ReadHiring;       // companies behind the stars that are ALSO hiring in-category
  packageAdoption?: ReadPackageAdoption; // aggregate registry demand (downloads + growth + dependents)
}

// Flow-state for progressive enrichment. Lives in RepoReadFlow alongside
// selectedChallenges. Persisted to the account on sign-in once wired.
export interface ReadEnrichment {
  competitors: string[];        // competitor NAMES, up to 3; drives co-mention re-fetch in TheRead
  icp: string;                  // free-text; acknowledged inline, used to rank accounts on sign-in
  deckUrl: string;              // URL or filename; captured only — processing is a later task
  roles?: string[];             // target hiring roles from intake; drive the hiring match (hn + ATS)
  competitorRepos?: string[];   // competitor repo links (owner/repo); unlock the competitor GitHub scan
  productLine?: string;         // one-line product description from intake (feeds the ICP description)
  website?: string;             // the company/product website — the required anchor (read via Jina)
  competitorWebsites?: string[];// competitor website URLs; read for positioning + co-mentions
  deckText?: string;            // text extracted from the deck (PDF in-browser, or a read URL)
  // "Sharpen your read" — optional qualitative input the founder types upfront. Weighted
  // heavily in the read, then seeded into the GTM playbook on sign-in.
  challenges?: ReadChallenge[]; // the challenge(s) the founder says they're facing
  worked?: string;              // what has worked for them so far
  notWorked?: string;           // what they tried that flopped
  goal?: string;                // their goal this quarter
}

// ─── SSE streaming contract (scan screen ↔ /api/read pipeline) ────────────────

// Stages map to REAL pipeline work and tick on actual completion, never timed
// fakery. Ordered so the impressive stages (repo read, stargazer companies)
// land early.
export type ReadStage =
  | "repo"
  | "stargazers"
  | "usage"       // GitHub code search — who references the tool in their stack
  | "hiring"      // public ATS boards — which stargazer companies hire in-category
  | "mentions"    // HN + Reddit + dev.to + Lobsters + Stack Overflow
  | "content"     // YouTube + GitHub Discussions + community surface
  | "registries"
  | "synthesis";

export interface ReadStageDef {
  id: ReadStage;
  label: string;
}

export const READ_STAGES: ReadStageDef[] = [
  { id: "repo",       label: "Reading repository" },
  { id: "stargazers", label: "Resolving stargazer companies" },
  { id: "usage",      label: "Resolving who runs it" },
  { id: "hiring",     label: "Checking who's hiring" },
  { id: "mentions",   label: "Scanning communities" },
  { id: "content",    label: "Checking content and community surface" },
  { id: "registries", label: "Checking registries" },
  { id: "synthesis",  label: "Synthesising the read" },
];

export type ReadStageStatus = "active" | "complete";

// One JSON payload per SSE message. `fragment` is the faint right-aligned result
// dropped onto a line when it completes (empty results still complete, with a
// muted fragment like "no recent mentions" — the scan never hangs).
export type ReadEvent =
  | { kind: "stage"; id: ReadStage; status: ReadStageStatus; fragment?: string }
  | { kind: "result"; result: ReadResult }
  | { kind: "error"; message: string };
