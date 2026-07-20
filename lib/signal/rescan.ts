// Rescan orchestrator — re-runs the read pipeline server-side (non-SSE), diffs
// against the previous snapshot, and produces the "Since last time" digest.
//
// runReadPipeline() mirrors app/api/read/route.ts exactly but returns ReadResult
// directly. Keep the two in sync when the pipeline stages change.

import { parseRepoUrl, fetchRepoMetadata, fetchReadme, fetchContributors } from "@/lib/github";
import { inferEcosystem, extractNpmPackageName, extractPyPIPackageName } from "@/lib/auto-detect";
import { fetchNpmData } from "@/lib/npm";
import { fetchPyPIData } from "@/lib/pypi";
import { resolveStargazerCompanies } from "@/lib/read/stargazers";
import { resolveUsage, crossRelate } from "@/lib/read/usage";
import { resolveHiring } from "@/lib/read/hiring";
import { gatherHackerNews, gatherViaSerper, type RawMention } from "@/lib/read/mentions";
import { fetchDevTo } from "@/lib/read/devto";
import { fetchLobsters } from "@/lib/read/lobsters";
import { fetchYouTube } from "@/lib/read/youtube";
import { fetchStackOverflow } from "@/lib/read/stackoverflow";
import { fetchGitHubDiscussions } from "@/lib/read/github-discussions";
import { detectCommunityLinks } from "@/lib/read/community-links";
import { detectCategory, getSourceTargets } from "@/lib/read/sources";
import { synthesizeRead } from "@/lib/read/synthesis";
import type { ReadResult } from "@/lib/read/types";
import { route } from "@/lib/llm-router";
import { loadMemory, mutateMemory, addNewAccounts, applyLookalikeLabels } from "./memory";
import { discoverOutboundFit } from "./sources/outbound-fit";
import { qualifyAccounts, applyFitToMemory, type FitVerdict } from "@/lib/companion/fit";
import { scoreAll, adaptiveBoost } from "./scoring";
import { deriveIcpProfile, isProfileStale } from "@/lib/companion/icp-profile";
import { deriveIcpRubric, isRubricStale } from "@/lib/companion/icp-rubric";
import { formatReadContext } from "./context-format";
import { retrieveCaseStudies, formatCaseStudies } from "@/lib/knowledge/retrieve";
import { saveSnapshot, getLatestSnapshot } from "./snapshots";
import { computeDelta, type ReadDelta } from "./delta";
import { discoverTriggersForTop, setTriggerEvidence, existingTriggerTypes } from "./triggers";
import { judgeCompanies } from "@/lib/companion/validate";
import { companyId, looksLikeJunkCompany } from "./util";
import { HIDDEN_STATUSES } from "./types";
import { postSlack, buildRescanText } from "./slack";
import { syncOutcomes } from "./outcomes";
import type { PersistedDelta, Trigger, ScoredAccount, IcpProfile, IcpRubric, Evidence } from "./types";

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

// Runs the full read pipeline and returns ReadResult directly (no streaming).
// GitHub is still the one hard dependency — throws on 404 / private repo.
export async function runReadPipeline(repoInput: string, readContext?: string): Promise<ReadResult> {
  const { owner, repo, fullName } = parseRepoUrl(repoInput);
  const pat = process.env.GITHUB_PAT || undefined;
  const serperKey = process.env.SERPER_API_KEY || undefined;

  const meta = await fetchRepoMetadata(owner, repo, pat);
  const [readme, contributors] = await Promise.all([
    fetchReadme(owner, repo, pat).catch(() => null),
    fetchContributors(owner, repo, pat).catch(() => []),
  ]);

  const displayName = meta.name;
  const language = meta.language ?? "";
  const topics = meta.topics ?? [];
  const description = meta.description ?? "";
  const externalContributors = contributors
    .filter((c) => c.login.toLowerCase() !== owner.toLowerCase()).length;

  const lc = (s: string) => s.toLowerCase();
  const contextTerms = [
    language,
    ...topics.filter((t) => lc(t) !== lc(repo) && lc(t) !== lc(displayName)),
  ].filter(Boolean).slice(0, 3).join(" ");

  const ecosystem = inferEcosystem(language);
  const packageName = readme
    ? ecosystem === "npm" ? extractNpmPackageName(readme, repo)
    : ecosystem === "pypi" ? extractPyPIPackageName(readme, repo)
    : null
    : null;

  const stats: ReadResult["stats"] = { stars: meta.stars, forks: meta.forks, externalContributors };

  const sg = await resolveStargazerCompanies(owner, repo, pat).catch(() => ({
    resolved: 0, sampled: 0, companies: [], starsLast30d: 0, available: false,
  }));
  if (sg.starsLast30d > 0) stats.starsDelta30d = sg.starsLast30d;

  const category = detectCategory(language, topics, description);
  const targets = getSourceTargets(displayName, category);

  // Usage (who runs it) + hiring (who hires) — parity with the SSE read route.
  const usage = await resolveUsage(owner, repo, displayName, category, readme, pat).catch(() => null);
  const hiring = await resolveHiring(sg.companies, displayName, category, topics, description).catch(() => null);

  const [serperR, hnR, devtoR, lobstersR, soR] = await Promise.allSettled([
    gatherViaSerper(displayName, contextTerms, serperKey),
    gatherHackerNews(displayName, topics.slice(0, 3)),
    fetchDevTo(targets.devtoQuery, serperKey),
    fetchLobsters(displayName, serperKey),
    fetchStackOverflow(displayName, process.env.STACK_EXCHANGE_API_KEY),
  ]);

  const rawMentions: RawMention[] = [];
  const seenMentionUrls = new Set<string>();
  function addMentions(ms: RawMention[]) {
    for (const m of ms) {
      if (!seenMentionUrls.has(m.url)) { seenMentionUrls.add(m.url); rawMentions.push(m); }
    }
  }

  const serper = serperR.status === "fulfilled" ? serperR.value : { reddit: [], web: [] };
  addMentions([...serper.reddit, ...serper.web]);
  addMentions(hnR.status === "fulfilled" ? hnR.value : []);
  addMentions(devtoR.status === "fulfilled" ? devtoR.value : []);
  addMentions(lobstersR.status === "fulfilled" ? lobstersR.value : []);
  const so = soR.status === "fulfilled" ? soR.value : { questionCount: 0, topQuestions: [] };

  const [ytR, discR] = await Promise.allSettled([
    fetchYouTube(targets.youtubeQuery, serperKey, process.env.YOUTUBE_API_KEY || undefined),
    fetchGitHubDiscussions(owner, repo, pat),
  ]);

  addMentions(ytR.status === "fulfilled" ? ytR.value : []);
  const disc = discR.status === "fulfilled"
    ? discR.value
    : { totalCount: 0, topTitles: [], hasDiscussions: false };

  const communityLinks = detectCommunityLinks(readme);

  let hasPackage = false;
  if (packageName && ecosystem === "npm") {
    const npm = await fetchNpmData(packageName).catch(() => null);
    if (npm?.enabled && npm.weeklyDownloads > 0) {
      stats.downloads = `${compact(npm.weeklyDownloads)}/wk · npm`;
      hasPackage = true;
    }
  } else if (packageName && ecosystem === "pypi") {
    const pypi = await fetchPyPIData(packageName).catch(() => null);
    if (pypi?.enabled && pypi.lastWeek > 0) {
      stats.downloads = `${compact(pypi.lastWeek)}/wk · PyPI`;
      hasPackage = true;
    }
  }

  const cases = await retrieveCaseStudies(`${displayName} ${description}`, { k: 3 }).catch(() => []);
  const syn = await synthesizeRead({
    fullName, displayName, language, topics, description,
    stats, companies: sg.companies, rawMentions,
    hasPackage,
    packageEcosystem: ecosystem === "npm" || ecosystem === "pypi" ? ecosystem : null,
    communityLinks: communityLinks.map((l) => ({ platform: l.platform, label: l.label })),
    githubDiscussions: { totalCount: disc.totalCount, topTitles: disc.topTitles },
    stackoverflow: so,
    readContext: readContext || undefined,
    caseStudies: formatCaseStudies(cases) || undefined,
  });

  return {
    repo: { fullName, displayName, category: syn.category, language },
    diagnosis: syn.diagnosis,
    stats,
    stargazers: { resolved: sg.resolved, sampled: sg.sampled, companies: sg.companies.slice(0, 24) },
    mentions: syn.mentions,
    mentionInsight: syn.mentionInsight,
    absences: syn.absences,
    firstMove: syn.firstMove,
    communityLinks,
    usage: usage ?? undefined,
    usageOverlap: usage ? crossRelate(usage.companies, sg.companies) : [],
    hiring: hiring ?? undefined,
  };
}

// A one-sentence "since last time" update grounded only in the delta. DETERMINISTIC
// (no LLM): the parts are already assembled from verified diffs and ordered by
// significance, so we just join them into a clean sentence. This was an LLM synthesize
// call to compress a sentence we already had (and its failure path already returned the
// same deterministic parts). Returns null when there is nothing to report.
function generateDeltaDigest(delta: ReadDelta): string | null {
  const parts: string[] = [];
  if (delta.newCompanies.length > 0) {
    const preview = delta.newCompanies.slice(0, 3).join(", ");
    const more = delta.newCompanies.length > 3 ? "…" : "";
    parts.push(`${delta.newCompanies.length} new compan${delta.newCompanies.length === 1 ? "y" : "ies"} (${preview}${more})`);
  }
  if (delta.starsDelta > 0) parts.push(`+${delta.starsDelta} stars`);
  // Only FRESH mentions (dated after the last snapshot) may be claimed as "new" —
  // URL-novel-only churn from LLM selection must never be announced.
  if (delta.freshMentions.length > 0) parts.push(`${delta.freshMentions.length} new mention${delta.freshMentions.length === 1 ? "" : "s"}`);
  if (delta.resolvedAbsences.length > 0) parts.push(`gap closed: ${delta.resolvedAbsences[0]}`);
  if (delta.newAbsences.length > 0) parts.push(`new gap: ${delta.newAbsences[0]}`);
  if (parts.length === 0) return null;

  const s = parts.join(", ");
  return (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 150);
}

// A deterministic one-liner for a fresh public trigger, used when the repo-level
// diff is quiet but a real funding/launch/migration just landed on an account.
function triggerDigest(newTriggers: { account: string; type: string; detail: string }[]): string | null {
  if (!newTriggers.length) return null;
  const t = newTriggers[0];
  const more = newTriggers.length > 1 ? ` (+${newTriggers.length - 1} more)` : "";
  return `${t.account}: ${t.detail}${more}`.slice(0, 150);
}

export interface RescanResult {
  delta: ReadDelta;
  digest: string | null;
  firstMove: string;
  snapshotAt: string;
}

// Runs the full rescan for one user. Returns null when there's no baseline or
// the pipeline fails (the caller logs and moves on).
export async function runRescan(userId: string): Promise<RescanResult | null> {
  const mem = await loadMemory(userId);
  if (!mem.baseline) return null;

  const repoFullName = mem.baseline.readResult.repo.fullName;

  // Previous state: latest snapshot or the original baseline read. `sinceISO` is
  // when that prev state was captured — a mention only counts as genuinely fresh
  // (and may flip isQuiet) if dated after it.
  const latest = await getLatestSnapshot(userId, repoFullName);
  const prevSnapshot = latest?.result ?? mem.baseline.readResult;
  const sinceISO = latest?.createdAt ?? mem.baseline.setAt;

  let nextResult: ReadResult;
  try {
    // Ground the rescan's diagnosis in the founder's self-reported playbook + metrics.
    nextResult = await runReadPipeline(repoFullName, formatReadContext(mem.playbook, mem.metrics, mem.funding, mem.customers, mem.sitePositioning) || undefined);
  } catch (err) {
    console.error(`[rescan] pipeline failed for ${userId}/${repoFullName}:`, err);
    return null;
  }

  const snapshotAt = new Date().toISOString();
  await saveSnapshot(userId, repoFullName, nextResult);

  const delta = computeDelta(prevSnapshot, nextResult, { sinceISO });

  // Live automation: scrape public triggers (funding/launch) for the top tracked
  // accounts and fold them into the accounts' evidence so they stack into the
  // compound signal. Best-effort + bounded; a scrape failure must never break the rescan.
  let triggersById: Record<string, Trigger[]> = {};
  const newTriggers: { account: string; type: string; detail: string }[] = [];
  try {
    // WATCH THE WATCHLIST: scrape the loud top accounts (by score) UNION the proactive
    // WATCHLIST (fit-qualified companies with no signal yet, esp. customer lookalikes), so
    // a quiet fit company that just raised / launched is caught early - not only the
    // already-loud top 8. Deduped, junk-filtered, capped.
    const openA = Object.values(mem.accounts ?? {}).filter((a) => !HIDDEN_STATUSES.includes(a.status) && !a.invalid && !looksLikeJunkCompany(a.name));
    const byScore = [...openA].sort((a, b) => b.score - a.score).slice(0, 10);
    const watchlist = openA.filter((a) => a.fitBand === "strong" || (a.fitBand === "weak" && a.lookalikeOf));
    const seen = new Set<string>();
    const candidates = [...byScore, ...watchlist]
      .filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)))
      .slice(0, 24)
      .map((a) => ({ id: a.id, name: a.name, score: a.score }));
    triggersById = await discoverTriggersForTop(candidates, { topN: 24 });
    for (const a of Object.values(mem.accounts ?? {})) {
      const tr = triggersById[a.id];
      if (!tr) continue;
      const had = existingTriggerTypes(a.evidence ?? []);
      for (const t of tr) if (!had.has(t.type)) newTriggers.push({ account: a.name, type: t.type, detail: t.detail });
    }
  } catch (err) {
    console.warn("[rescan] trigger enrichment:", err instanceof Error ? err.message : err);
  }

  // Validation sweep (the trust layer): re-verify the existing accounts so any
  // Gatech-type that slipped past the deterministic guards (an OSS project, a person,
  // a generic word surfaced as a company) is hidden. Best-effort + bounded; an
  // "unknown" verdict (verifier unavailable) hides nothing, only a confident "invalid".
  const invalidIds: Record<string, string> = {};
  try {
    const userTool = mem.icp?.description?.trim() || mem.baseline.readResult.repo.displayName || "";
    const open = Object.values(mem.accounts ?? {})
      .filter((a) => !HIDDEN_STATUSES.includes(a.status) && !a.invalid)
      .sort((a, b) => b.score - a.score)
      .slice(0, 24);
    if (open.length) {
      const verdicts = await judgeCompanies(open.map((a) => ({ name: a.name })), { userTool, icp: userTool });
      const byId = new Map(verdicts.map((v) => [companyId(v.name), v]));
      for (const a of open) {
        const v = byId.get(companyId(a.name));
        if (v?.status === "invalid") invalidIds[a.id] = v.reason;
      }
    }
  } catch (err) {
    console.warn("[rescan] validation sweep:", err instanceof Error ? err.message : err);
  }

  // Continuous OUTBOUND refresh: the daily rescan (and a manual "Rescan all") now
  // re-run outbound discovery so the customer-sector lookalikes + ICP fits repopulate
  // without a manual scan. Runs OUTSIDE the lock (discovery is slow), add-new-only, and
  // does NOT bump scanCount or touch the read delta. Best-effort; a failure never breaks
  // the rescan. The now-rotating router (key pool) makes this land reliably on free Groq.
  let freshOutbound: ScoredAccount[] = [];
  let outboundLookalikeIds: Record<string, string> = {};
  let derivedProfile: IcpProfile | null = null;
  let derivedRubric: IcpRubric | null = null;
  try {
    if (mem.icp) {
      derivedProfile = isProfileStale(mem.icpProfile)
        ? ((await deriveIcpProfile(mem).catch(() => null)) ?? mem.icpProfile ?? null)
        : (mem.icpProfile ?? null);
      if (derivedProfile && !mem.icpProfile) mem.icpProfile = derivedProfile; // so the rubric can read it
      derivedRubric = isRubricStale(mem.icpRubric)
        ? ((await deriveIcpRubric(mem).catch(() => null)) ?? mem.icpRubric ?? null)
        : (mem.icpRubric ?? null);
      const { accounts, lookalikeIds } = await discoverOutboundFit(mem.icp, {
        profile: derivedProfile ?? undefined,
        rubric: derivedRubric ?? mem.icpRubric ?? undefined,
        customers: mem.customers,
        existingIds: new Set(Object.keys(mem.accounts ?? {})),
      });
      const { boost } = adaptiveBoost(mem);
      freshOutbound = scoreAll(accounts, boost);
      outboundLookalikeIds = lookalikeIds;
    }
  } catch (err) {
    console.warn("[rescan] outbound refresh:", err instanceof Error ? err.message : err);
  }

  // Keep FIT current on the daily cron: grade the open accounts that lack a fit band
  // (esp. the freshly-discovered outbound) so the watchlist stays fit-graded without a
  // manual scan. Bounded + cached per company; best-effort.
  let fitVerdicts: Record<string, FitVerdict> = {};
  try {
    const evidenceText = (ev?: Evidence[]) => (ev ?? []).map((e) => `${e.label}: ${e.detail}`).join("; ").slice(0, 600);
    const ungraded = Object.values(mem.accounts ?? {})
      .filter((a) => !HIDDEN_STATUSES.includes(a.status) && !a.invalid && !looksLikeJunkCompany(a.name) && !a.fitBand)
      .sort((a, b) => b.score - a.score)
      .slice(0, 40)
      .map((a) => ({ id: a.id, name: a.name, evidenceText: evidenceText(a.evidence) }));
    const fresh = freshOutbound.map((s) => ({ id: s.id, name: s.name, evidenceText: evidenceText(s.evidence) }));
    const cands = [...ungraded, ...fresh];
    if (cands.length) fitVerdicts = await qualifyAccounts(cands, derivedProfile ?? mem.icpProfile, process.env.SERPER_API_KEY, 60, derivedRubric ?? mem.icpRubric);
  } catch (err) {
    console.warn("[rescan] fit sweep:", err instanceof Error ? err.message : err);
  }

  // A genuinely NEW public trigger is a real, high-value event, so the read is not
  // quiet even when the repo-level diff is.
  const isQuiet = delta.isQuiet && newTriggers.length === 0;
  let digest: string | null = null;
  if (!isQuiet) {
    digest = generateDeltaDigest(delta);
    if (!digest) digest = triggerDigest(newTriggers);
  }

  const persistedDelta: PersistedDelta = {
    newCompanies: delta.newCompanies,
    starsDelta: delta.starsDelta,
    forksDelta: delta.forksDelta,
    contributorsDelta: delta.contributorsDelta,
    newMentions: delta.newMentions,
    freshMentions: delta.freshMentions,
    newAbsences: delta.newAbsences,
    resolvedAbsences: delta.resolvedAbsences,
    isQuiet,
    newTriggers,
    snapshotAt,
    digestSentence: digest,
    firstMove: nextResult.firstMove,
  };

  // Update the quiet copy here so Home only needs to read mem.lastDelta. The write
  // goes through the optimistic lock so a concurrent user action is not clobbered;
  // the scraped triggers are merged onto FRESH accounts (idempotent by type).
  const quietCopy = `Quiet week. No new signals on ${nextResult.repo.displayName} yet, still watching.`;
  await mutateMemory(userId, (m) => {
    // Re-validate triggers across the store: any account that had a trigger or got a
    // fresh one is reset to the freshly-confirmed set (empty clears it). Stale or
    // collision triggers never linger.
    for (const a of Object.values(m.accounts ?? {})) {
      const fresh = triggersById[a.id];
      const hadTrigger = (a.evidence ?? []).some((e) => e.kind === "trigger");
      if (fresh || hadTrigger) a.evidence = setTriggerEvidence(a.evidence ?? [], fresh ?? []);
    }
    // Hide accounts the validation sweep rejected (the verifier's call, never deletes).
    for (const [id, reason] of Object.entries(invalidIds)) {
      const a = m.accounts?.[id];
      if (a) { a.invalid = true; a.invalidReason = reason; }
    }
    // Fold in the refreshed outbound (add-new-only) + durable lookalike labels, and
    // persist a freshly-derived ICP profile. No scanCount / lastDigest impact.
    if (derivedProfile && !m.icpProfile) m.icpProfile = derivedProfile;
    if (derivedRubric && isRubricStale(m.icpRubric)) m.icpRubric = derivedRubric;
    if (freshOutbound.length) addNewAccounts(m, freshOutbound);
    if (Object.keys(outboundLookalikeIds).length) m.lookalikeMap = { ...(m.lookalikeMap ?? {}), ...outboundLookalikeIds };
    applyLookalikeLabels(m);
    // Re-grade fit (incl. the just-added outbound) so the watchlist stays fit-clean.
    applyFitToMemory(m, fitVerdicts);
    m.lastDelta = persistedDelta;
    m.lastDigest = isQuiet ? quietCopy : (digest ?? quietCopy);
  });

  // Slack alert (the live integration): if connected and there is something to
  // report, ping the user's webhook. Best-effort and isolated, so a bad webhook
  // never breaks the rescan. Reads config from the outer snapshot (it rarely
  // changes mid-rescan).
  const slack = mem.integrations;
  if (!isQuiet && slack?.slackEnabled && slack.slackWebhookUrl) {
    try {
      const named = new Set(newTriggers.map((t) => t.account));
      const ranked = Object.values(mem.accounts ?? {}).sort((a, b) => b.score - a.score);
      const topAccounts = (named.size ? ranked.filter((a) => named.has(a.name)) : ranked)
        .slice(0, 2)
        .map((a) => ({ name: a.name, score: a.score }));
      await postSlack(slack.slackWebhookUrl, buildRescanText({ repo: nextResult.repo.displayName, newTriggers, digest, topAccounts }));
    } catch (err) {
      console.warn("[rescan] slack notify:", err instanceof Error ? err.message : err);
    }
  }

  // Keep the anonymized outcome pool (Phase 2) current + backfill existing wins, with
  // zero user action. Best-effort: never affects the rescan result.
  await syncOutcomes(userId).catch(() => {});

  return { delta, digest, firstMove: nextResult.firstMove, snapshotAt };
}
