// Signals feed — an account-CENTRIC view over the signals already in the store.
// NO new collection here: it groups mem.accounts[].evidence into ONE compound row
// per account (engagement + hiring + competitor-OSS + public trigger), ranked by
// conviction, and keeps community mentions (mem.baseline.readResult.mentions) as
// their own chronological rows. Standalone hiring (the noise) is split out and
// demoted. Pure + deterministic (no LLM, no Date.now), so it is unit-testable.
// No em-dashes.

import type { SignalMemory, FitBand } from "@/lib/signal/types";
import { buildSignalStack, stackSort, type Facet } from "@/lib/signal/compound";
import { isAcademicOrInstitution, looksLikeJunkCompany } from "@/lib/signal/util";

const HIGH_VALUE = 70; // conviction at/above this is "high conviction" (mirrors the Act-now tier)

// One account, stacked. The primary unit of the feed.
export interface CompoundRow {
  accountId: string;
  accountName: string;
  url?: string;
  conviction: number;
  facets: Facet[];
  whyNow: string;
  hasCompetitor: boolean;
  hasTrigger: boolean;
  lastAt: string | null;
  fitScore?: number | null;   // fit axis, so the feed tier agrees with Accounts
  fitBand?: FitBand | null;
}

// A community mention (not account-bound) — kept chronological.
export interface CommunityItem {
  id: string;
  title: string;       // the paraphrased snippet
  source: string;      // "Hacker News" | "Reddit" | ...
  url?: string;
  at: string | null;
}

export interface CompoundFeedCounts { all: number; highValue: number; competitor: number; hiringOnly: number; community: number }

export interface CompoundFeedResult {
  rows: CompoundRow[];          // stacked accounts, ranked by conviction (hiring-only excluded)
  hiringOnly: CompoundRow[];    // demoted noise: hiring with nothing else
  community: CommunityItem[];   // mentions, newest first
  counts: CompoundFeedCounts;
  competitorCount: number;      // accounts adopting a competitor's OSS (Part C surfacing)
  repoName: string;
}

export function buildCompoundFeed(mem: SignalMemory): CompoundFeedResult {
  const repoName = mem.baseline?.readResult?.repo?.displayName?.trim() || "your repo";

  const rows: CompoundRow[] = [];
  const hiringOnly: CompoundRow[] = [];

  for (const a of Object.values(mem.accounts ?? {})) {
    if (a.invalid || isAcademicOrInstitution(a.name) || looksLikeJunkCompany(a.name)) continue; // not a prospect (academic, junk name, or swept-invalid)
    const stack = buildSignalStack(a);
    if (!stack.facets.length) continue; // nothing real to show
    const row: CompoundRow = {
      accountId: a.id,
      accountName: a.name,
      url: a.url,
      conviction: stack.conviction,
      facets: stack.facets,
      whyNow: stack.whyNow,
      hasCompetitor: stack.hasCompetitor,
      hasTrigger: stack.hasTrigger,
      lastAt: stack.lastAt,
      fitScore: a.fitScore ?? null,
      fitBand: a.fitBand ?? null,
    };
    if (stack.isHiringOnly) hiringOnly.push(row);
    else rows.push(row);
  }

  rows.sort(stackSort);
  hiringOnly.sort(stackSort);

  // Community mentions from the baseline read (already paraphrased), newest first.
  const community: CommunityItem[] = [];
  const mentions = mem.baseline?.readResult?.mentions ?? [];
  for (let i = 0; i < mentions.length; i++) {
    const m = mentions[i];
    if (!m?.snippet?.trim()) continue;
    community.push({
      id: `mention:${i}:${m.url || m.snippet.slice(0, 24)}`,
      title: m.snippet.trim(),
      source: m.source || "Community",
      url: m.url || undefined,
      at: m.date ?? null,
    });
  }
  community.sort((x, y) => (y.at ? Date.parse(y.at) || 0 : 0) - (x.at ? Date.parse(x.at) || 0 : 0));

  const competitorCount = rows.filter((r) => r.hasCompetitor).length;
  const counts: CompoundFeedCounts = {
    all: rows.length + hiringOnly.length + community.length,
    highValue: rows.filter((r) => r.conviction >= HIGH_VALUE).length,
    competitor: competitorCount,
    hiringOnly: hiringOnly.length,
    community: community.length,
  };

  return { rows, hiringOnly, community, counts, competitorCount, repoName };
}
