// Signal source registry + the unified discovery that merges them. Engagement
// (your repo's stars/forks) is the PRIMARY feed; HN-hiring is SECONDARY. Add a
// source here and to discoverAll(); new sources slot in the same way later.

import type { ICP, IcpProfile, IcpRubric, DiscoveredAccount, SignalSource, SignalFamily } from "../types";
import { hnHiringSource } from "./hn-hiring";
import { githubEngagementSource, createGitHubEngagementSource, parseRepo } from "./github-engagement";
import { discoverOutboundFit } from "./outbound-fit";

export const SOURCES: SignalSource[] = [githubEngagementSource, hnHiringSource];

export function getSource(id?: string | null): SignalSource {
  return SOURCES.find((s) => s.id === id) ?? hnHiringSource;
}

// Run every applicable source and merge into one list. Engagement runs first so
// it wins provenance when a company surfaces from both sources (dedupe by id).
export async function discoverAll(
  icp: ICP,
  opts: { customers?: { name: string; note?: string }[]; existingIds?: Set<string>; profile?: IcpProfile | null; rubric?: IcpRubric | null } = {},
): Promise<{ accounts: DiscoveredAccount[]; sourceLabel: string; sourceId: string; lookalikeIds: Record<string, string> }> {
  const sources: SignalSource[] = [];
  if (parseRepo(icp.repo)) sources.push(githubEngagementSource); // primary, only when a repo is set
  sources.push(hnHiringSource);                                  // secondary, always
  // Competitor-audience scans: each named competitor repo is scanned alongside the
  // user's, surfacing companies in-market on the rival (tagged competitor-provenance).
  for (const cr of icp.competitorRepos ?? []) {
    if (parseRepo(cr)) sources.push(createGitHubEngagementSource(cr, "competitor"));
  }

  const results = await Promise.all(
    sources.map((s) => s.discover(icp).catch(() => ({ accounts: [] as DiscoveredAccount[], sourceLabel: "", sourceId: "error" }))),
  );

  // Outbound ICP fit (the OUTBOUND pillar) — customer-sector lookalikes + product-ICP
  // fits, no public signal. Works with ZERO customers (the product lens still runs).
  // lookalikeIds tags companies that match a served-customer sector (the cross-ref).
  let lookalikeIds: Record<string, string> = {};
  if (opts.profile || opts.customers?.length) {
    const fit = await discoverOutboundFit(icp, { profile: opts.profile, rubric: opts.rubric, customers: opts.customers, existingIds: opts.existingIds })
      .catch(() => ({ accounts: [] as DiscoveredAccount[], sourceLabel: "", sourceId: "outbound-fit", lookalikeIds: {} }));
    results.push(fit);
    lookalikeIds = fit.lookalikeIds ?? {};
  }

  // Bind sources around the account (spec §2): the same company seen from
  // multiple sources becomes ONE account that accumulates labeled evidence — we
  // merge, never discard. Engagement runs first, so it owns name/role provenance.
  const byId = new Map<string, DiscoveredAccount>();
  for (const r of results) {
    for (const a of r.accounts) {
      const existing = byId.get(a.id);
      if (!existing) {
        byId.set(a.id, { ...a, evidence: [...a.evidence] });
        continue;
      }
      existing.evidence.push(...a.evidence);
      existing.matchedKeywords = Array.from(new Set([...existing.matchedKeywords, ...a.matchedKeywords]));
      existing.families = Array.from(new Set([...existing.families, ...a.families])) as SignalFamily[];
      existing.signals = Array.from(new Set([...existing.signals, ...a.signals]));
      existing.remote = existing.remote || a.remote;
      existing.text = `${existing.text}\n${a.text}`.slice(0, 4000);
      if (!a.families.includes("engagement")) existing.url = existing.url ?? a.url; // engagement keeps provenance
    }
  }

  // Tier each merged account and cap the trail. Warm = engagement with YOUR repo
  // (not the competitor's): a company that only engaged a competitor is an in-market
  // prospect to win (tier "new"). One that engaged both keeps the warm tier AND
  // carries the competitor evidence as extra context.
  const accounts: DiscoveredAccount[] = [];
  for (const a of byId.values()) {
    a.tier = a.evidence.some((e) => e.kind === "engagement" && !e.source.endsWith(":competitor")) ? "warm" : "new";
    a.evidence = a.evidence.slice(0, 8);
    accounts.push(a);
  }

  const merged = sources.length > 1;
  const ids = results.map((r) => r.sourceId).filter((x) => x && x !== "none" && x !== "error");
  return {
    accounts,
    sourceLabel: merged ? "Repo engagement + HN hiring" : (results[0]?.sourceLabel || "Hacker News — Who is hiring"),
    sourceId: ids.join("|") || "hn",
    lookalikeIds,
  };
}
