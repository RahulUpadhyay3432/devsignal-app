// Server-side reader for the Community Pulse UI. Reads ONLY from Supabase (the latest
// scan for a repo) via the service-role client. No live GitHub / Groq at request time.
// server-only: this is imported by the /community RSC, never a client component.

import "server-only";
import { getServiceClient } from "@/lib/supabase";
import type { MovesResult, AnalyzedTheme } from "./analyze";

export interface CommunityAnalysis {
  generatedAt?: string;
  model?: string;
  themes?: AnalyzedTheme[];
  moves?: MovesResult;
  playsUsed?: string[];
}

export interface PulseScan {
  repo: string;
  scannedAt: string | null;
  scanDay: string | null;
  starsTotal: number | null;
  forks: number | null;
  openIssues: number | null;
  starVelocity90d: number | null;
  medianFirstResponseHours: number | null;
  pctAnsweredByCommunity: number | null;
  maintainerSource: "api" | "api+manual" | null; // 'api+manual' = a human vouched for the maintainer list
  analysis: CommunityAnalysis | null;
}

export interface PulsePerson {
  login: string;
  name: string | null;
  companyResolved: string | null;
  ladderTier: "observer" | "participant" | "contributor";
  eventsCount: number;
  lastActiveAt: string | null;
}

export interface PulseTheme { theme: string; count: number; exampleUrls: string[]; }

export interface CommunityPulse {
  scan: PulseScan;
  tiers: { observer: number; participant: number; contributor: number };
  people: PulsePerson[];   // top 15 by events_count
  themes: PulseTheme[];
}

// Case-insensitive exact match on the "owner/repo" key. The repo column stores GitHub's
// canonical casing; escape ilike's % and _ so a repo name with an underscore stays exact.
function ilikeExact(s: string): string {
  return s.replace(/([%_\\])/g, "\\$1");
}

export async function getCommunityPulse(owner: string, repo: string): Promise<CommunityPulse | null> {
  const supa = getServiceClient();
  if (!supa) return null;
  const full = `${owner}/${repo}`;

  const { data: row } = await supa
    .from("devsignal_community_scans")
    .select("*")
    .ilike("repo", ilikeExact(full))
    .order("scan_day", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!row) return null;
  const scanId = row.id as string;

  const [{ data: tierRows }, { data: peopleRows }, { data: themeRows }] = await Promise.all([
    supa.from("devsignal_community_people").select("ladder_tier").eq("scan_id", scanId),
    supa.from("devsignal_community_people")
      .select("login,name,company_resolved,ladder_tier,events_count,last_active_at")
      .eq("scan_id", scanId).not("login", "ilike", "%[bot]%") // bots are not community members
      .order("events_count", { ascending: false }).limit(15),
    supa.from("devsignal_community_themes").select("theme,count,example_urls").eq("scan_id", scanId).order("count", { ascending: false }),
  ]);

  const tiers = { observer: 0, participant: 0, contributor: 0 };
  for (const t of (tierRows ?? []) as Array<{ ladder_tier?: string }>) {
    if (t.ladder_tier && t.ladder_tier in tiers) (tiers as Record<string, number>)[t.ladder_tier]++;
  }

  return {
    scan: {
      repo: String(row.repo ?? full),
      scannedAt: row.scanned_at ?? null,
      scanDay: row.scan_day ?? null,
      starsTotal: row.stars_total ?? null,
      forks: row.forks ?? null,
      openIssues: row.open_issues ?? null,
      starVelocity90d: row.star_velocity_90d ?? null,
      medianFirstResponseHours: row.median_first_response_hours ?? null,
      pctAnsweredByCommunity: row.pct_answered_by_community ?? null,
      maintainerSource: ((row.raw as { maintainerSource?: string } | null)?.maintainerSource as PulseScan["maintainerSource"]) ?? null,
      analysis: (row.analysis ?? null) as CommunityAnalysis | null,
    },
    tiers,
    people: ((peopleRows ?? []) as Array<Record<string, unknown>>).map((p) => ({
      login: String(p.login ?? ""),
      name: (p.name as string) ?? null,
      companyResolved: (p.company_resolved as string) ?? null,
      ladderTier: (p.ladder_tier as PulsePerson["ladderTier"]) ?? "observer",
      eventsCount: Number(p.events_count ?? 0),
      lastActiveAt: (p.last_active_at as string) ?? null,
    })),
    themes: ((themeRows ?? []) as Array<Record<string, unknown>>).map((t) => ({
      theme: String(t.theme ?? ""),
      count: Number(t.count ?? 0),
      exampleUrls: Array.isArray(t.example_urls) ? (t.example_urls as string[]) : [],
    })),
  };
}
