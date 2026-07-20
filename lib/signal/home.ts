// Home (the Cockpit) summary — what the primary surface needs in one read, built
// over EXISTING memory only. No scan is triggered: Home shows the last known
// state (warm accounts, the real continuity digest, GTM health) so a return
// session lands instantly. Honest empty states; nothing is invented.

import type { SignalMemory, StoredAccount, ScorecardSummary, ReadBaseline, PersistedDelta } from "./types";
import { HIDDEN_STATUSES } from "./types";

// A trimmed account for the warm strip — enough for a card + the drill-down.
export interface HomeAccount {
  id: string;
  name: string;
  url?: string;
  score: number;
  tier: StoredAccount["tier"];
  status: StoredAccount["status"];
  matchedKeywords: string[];
  evidence: StoredAccount["evidence"];
}

// The honest "connected sources" list. `live` reflects what the pipeline ACTUALLY
// queries for this user right now, never an aspirational label. GitHub is live only
// with a repo; HN + public job boards are keyless so always live; funding/launch
// scrapes need Serper; social (Twitter/Reddit) is live only when the agent-reach
// worker has fed recent mentions (mem.social). Nothing is marked live that we do not
// genuinely watch.
export interface SourceStatus {
  key: "github" | "forums" | "hiring" | "funding" | "social";
  label: string;
  live: boolean;
  hint?: string;              // shown on a not-live row ("needs the worker", etc.)
  mode?: string;              // shown on a LIVE row to say HOW ("via search", "worker") — honest about the method
}

export interface HomeSummary {
  firstRun: boolean;          // scanCount === 0 — show the baseline framing
  digest: string;             // "Since last time" — real delta or honest baseline
  warm: HomeAccount[];        // top engaging accounts (or top open if none warm)
  warmLabel: string;          // "Warm" vs "Top open" — honest about what's shown
  counts: { open: number; warm: number; inProgress: number; won: number; total: number };
  lastScanAt: string | null;
  scanCount: number;
  scorecard: ScorecardSummary | null;
  baseline?: ReadBaseline;    // frontdoor read baseline, if set; drives day-zero cockpit
  lastDelta?: PersistedDelta; // latest rescan delta; feeds the "Since last time" slot in BaselineComposition
  sources: SourceStatus[];    // honest connected-sources status (real-or-not, never aspirational)
}

// Real-or-not source status, computed from what the pipeline can actually reach for
// this user. Social is live only when the optional agent-reach worker has fed a mention
// in the last ~30 days; otherwise it is honestly "not connected".
function buildSources(mem: SignalMemory): SourceStatus[] {
  const repo = mem.baseline?.readResult?.repo?.fullName || mem.icp?.repo || "";
  const hasRepo = /\S+\/\S+/.test(repo);
  const hasSerper = !!process.env.SERPER_API_KEY;
  const now = Date.now();
  const RECENT_MS = 30 * 24 * 60 * 60 * 1000;
  const socialWorker = (mem.social ?? []).some((s) => {
    const t = Date.parse(s.at);
    return !Number.isNaN(t) && now - t <= RECENT_MS;
  });
  // Twitter + Reddit are genuinely watched via SEARCH (Serper site: queries in the
  // community-listening layer), so they are live when a Serper key is present. The
  // optional agent-reach worker adds richer direct mentions on top (mode "worker").
  // Honest about the METHOD: "via search" is a real, if lighter, connection, not "off".
  const socialLive = socialWorker || hasSerper;
  return [
    { key: "github", label: hasRepo ? repo : "GitHub repo", live: hasRepo, hint: hasRepo ? undefined : "add your repo" },
    { key: "forums", label: "HN + forums", live: true },
    { key: "hiring", label: "Hiring boards", live: true },
    { key: "funding", label: "Funding + launches", live: hasSerper, hint: hasSerper ? undefined : "needs search", mode: hasSerper ? "via search" : undefined },
    { key: "social", label: "Twitter + Reddit", live: socialLive, hint: socialLive ? undefined : "connect", mode: socialWorker ? "worker + search" : hasSerper ? "via search" : undefined },
  ];
}

const isOpen = (a: StoredAccount) => !HIDDEN_STATUSES.includes(a.status);
const isInProgress = (a: StoredAccount) => a.status === "pursued" || a.status === "contacted";

function trim(a: StoredAccount): HomeAccount {
  return {
    id: a.id,
    name: a.name,
    url: a.url,
    score: a.score,
    tier: a.tier,
    status: a.status,
    matchedKeywords: a.matchedKeywords ?? [],
    evidence: (a.evidence ?? []).slice(0, 6),
  };
}

// Build an honest "Since last time" line. The real continuity digest (stored on
// the last scan) leads when present; otherwise a grounded standing summary; on a
// truly fresh account, the baseline framing.
function buildDigest(mem: SignalMemory, counts: HomeSummary["counts"]): string {
  if (mem.scanCount === 0) {
    return "This is your baseline — run your first scan to surface the accounts worth your time.";
  }
  if (mem.lastDigest && mem.lastDigest.trim()) return mem.lastDigest.trim();

  // No stored delta (e.g. a single first scan). State where things stand, plainly.
  if (counts.warm > 0) {
    const w = `${counts.warm} warm account${counts.warm === 1 ? "" : "s"} engaging with you`;
    const p = counts.inProgress > 0 ? `, ${counts.inProgress} in progress` : "";
    return `${w}${p}. Here's where things stand.`;
  }
  if (counts.open > 0) {
    return `${counts.open} open account${counts.open === 1 ? "" : "s"} in your pipeline, all outbound so far. No repo engagers yet.`;
  }
  return "Nothing open right now — every surfaced account is actioned. Run a fresh scan when you're ready.";
}

export function buildHomeSummary(mem: SignalMemory): HomeSummary {
  const all = Object.values(mem.accounts);
  const open = all.filter(isOpen);

  const counts = {
    open: open.length,
    warm: open.filter((a) => a.tier === "warm").length,
    inProgress: open.filter(isInProgress).length,
    won: all.filter((a) => a.status === "won").length,
    total: all.length,
  };

  // Warm strip: prefer engaging (warm) accounts; if none, fall back to top open
  // outbound so the strip is never empty when there IS a pipeline. Label honestly.
  const warmOnly = open.filter((a) => a.tier === "warm").sort((a, b) => b.score - a.score);
  const topOpen = [...open].sort((a, b) => b.score - a.score);
  const useWarm = warmOnly.length > 0;
  const warm = (useWarm ? warmOnly : topOpen).slice(0, 5).map(trim);

  return {
    firstRun: mem.scanCount === 0,
    digest: buildDigest(mem, counts),
    warm,
    warmLabel: useWarm ? "Warm" : "Top open",
    counts,
    lastScanAt: mem.lastScanAt,
    scanCount: mem.scanCount,
    scorecard: mem.scorecard ?? null,
    baseline: mem.baseline,
    lastDelta: mem.lastDelta,
    sources: buildSources(mem),
  };
}
