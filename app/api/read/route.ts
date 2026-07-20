// POST /api/read — the read pipeline (spec §7 Stage 0), streamed over SSE.
//
// Six stages, each ticking on REAL completion (never timed fakery), ordered so
// the impressive work (repo read, stargazer companies) lands early. The scan
// screen renders these as a live checklist; the terminal `result` event carries
// the assembled ReadResult. Every stage degrades gracefully — an empty result
// checks off with a muted fragment, the scan never hangs. GitHub is the one hard
// dependency: a 404 / private repo surfaces as an `error` event.

import { NextRequest } from "next/server";
import { parseRepoUrl, fetchRepoMetadata, fetchReadme, fetchContributors } from "@/lib/github";
import { inferEcosystem, extractNpmPackageName, extractPyPIPackageName } from "@/lib/auto-detect";
import { fetchNpmData, npmWowGrowthPct } from "@/lib/npm";
import { fetchPyPIData } from "@/lib/pypi";
import { fetchLibrariesIoData } from "@/lib/libraries";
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
import { discoverRepo } from "@/lib/read/discover-repo";
import { detectCategory, getSourceTargets } from "@/lib/read/sources";
import { synthesizeRead } from "@/lib/read/synthesis";
import { judgeCompanies } from "@/lib/companion/validate";
import { searchCompetitorMentions } from "@/lib/read/enrich";
import { readUrl } from "@/lib/providers/jina";
import { retrieveCaseStudies, formatCaseStudies } from "@/lib/knowledge/retrieve";
import type { ReadEvent, ReadResult } from "@/lib/read/types";
import { publicSseLimiter, checkLimit } from "@/lib/ratelimit";
import { validateRepo, validateWebsite } from "@/lib/validation";

export const maxDuration = 60;

const enc = new TextEncoder();
function emit(ctrl: ReadableStreamDefaultController<Uint8Array>, ev: ReadEvent): void {
  try { ctrl.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`)); } catch { /* stream closed */ }
}

const fmt = (n: number) => n.toLocaleString("en-US");
function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

// Identity helpers for the website-anchored (no-repo) path.
function hostOf(url: string): string {
  try { return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, ""); }
  catch { return url.trim(); }
}
function nameFromSite(title: string | undefined, website: string): string {
  const t = (title || "").split(/[|–—\-·:]/)[0].trim();
  if (t.length >= 2 && t.length <= 40) return t;
  const root = hostOf(website).split(".")[0];
  return root ? root.charAt(0).toUpperCase() + root.slice(1) : "Your product";
}
function categoryWords(s: string): string[] {
  return (s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3).slice(0, 4);
}

// A cookie-consent block (CookieYes, OneTrust, Cookiebot, Osano) is often injected at the TOP
// of a Jina read and can fill the whole slice, hiding the real page. Diagnosing from it gives a
// confident-wrong read ("your site is a cookie banner"). Two guards: strip the leading consent
// block so the real hero content reaches the diagnosis, and if the read is ALL consent, blank it
// so we fall back to the repo + mentions (accurate) instead of trusting the banner.
const CONSENT_TERMS = /\b(cookies?|consent|gdpr|ccpa|accept all|reject all|manage (your )?preferences|we value your privacy|privacy preferences|necessary cookies|allow all|always active|cookieyes|onetrust|cookiebot)\b/gi;
function consentDensity(s: string): number {
  const len = s.length || 1;
  return ((s.toLowerCase().match(CONSENT_TERMS) || []).length / len) * 1000; // hits per 1000 chars
}
// Remove a leading consent-dense run so the real content that follows survives the 6000-char slice.
// Only acts when the read OPENS with a consent wall (a real page never does), and only trims the
// leading dense region, never mid-page content.
function stripConsentBanner(text: string): string {
  const t = text || "";
  if (t.length < 1200) return t;                       // too short to safely strip
  if (consentDensity(t.slice(0, 1000)) < 6) return t;  // doesn't open with a consent wall, leave it
  const WIN = 1000;
  for (let i = WIN; i < t.length - WIN; i += WIN) {
    // First window where consent chatter drops to ~0 is where the real page begins.
    if (consentDensity(t.slice(i, i + WIN)) <= 1) {
      const rest = t.slice(i).replace(/^[\s\S]{0,120}?\n/, "").trimStart();
      return rest.length > 200 ? rest : t;
    }
  }
  return t;                                            // all consent, no real content: looksLikeConsentBanner blanks it
}
// After stripping, a read that is STILL consent-dominated is an all-banner page (no real content).
function looksLikeConsentBanner(text: string): boolean {
  const t = (text || "").trim();
  if (!t) return false; // empty read is handled separately (no website block at all)
  const cookieHits = (t.toLowerCase().match(CONSENT_TERMS) || []).length;
  if (cookieHits === 0) return false;
  if (t.length < 600 && cookieHits >= 2) return true;  // short read, dominated by consent
  if (consentDensity(t) >= 5) return true;             // consent chatter throughout, little real content
  return false;
}

export async function POST(req: NextRequest): Promise<Response> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous";
  const limited = await checkLimit(publicSseLimiter, ip);
  if (limited) return limited;

  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const repoInput = String((body as { repo?: unknown }).repo ?? "").trim();
  const websiteInput = String((body as { website?: unknown }).website ?? "").trim();
  // Intake persona roles — when present, drive the hiring search instead of the LLM proposal.
  const rolesInput = Array.isArray((body as { roles?: unknown }).roles)
    ? ((body as { roles?: unknown[] }).roles as unknown[]).map((r) => String(r).trim()).filter(Boolean).slice(0, 12)
    : [];
  // Intake competitors — objects { name, website, repo }. Names drive co-mentions,
  // websites are read for positioning, repos unlock the cockpit competitor scan.
  const competitorsInput = (Array.isArray((body as { competitors?: unknown }).competitors)
    ? ((body as { competitors?: unknown[] }).competitors as unknown[])
    : []).map((c) => {
      const o = c && typeof c === "object" ? (c as Record<string, unknown>) : {};
      return { name: String(o.name ?? "").trim(), website: String(o.website ?? "").trim(), repo: String(o.repo ?? "").trim() };
    }).filter((c) => c.name || c.website).slice(0, 3);
  const competitorNames = competitorsInput.map((c) => c.name).filter(Boolean);
  const competitorSites = competitorsInput.map((c) => c.website).filter(Boolean);
  const productLine = String((body as { productLine?: unknown }).productLine ?? "").trim();
  const deckUrlInput = String((body as { deckUrl?: unknown }).deckUrl ?? "").trim();
  const deckTextInput = String((body as { deckText?: unknown }).deckText ?? "").trim().slice(0, 24000);
  // Founder's self-reported playbook + metrics, pre-formatted by the caller (the
  // authed rescan path passes it from memory; the public first-run usually has none).
  const readContext = String((body as { readContext?: unknown }).readContext ?? "").trim().slice(0, 4000);
  // "Sharpen your read" — the qualitative input the founder typed in the intake.
  const challengesInput = Array.isArray((body as { challenges?: unknown }).challenges)
    ? ((body as { challenges?: unknown[] }).challenges as unknown[]).map((c) => String(c).trim()).filter(Boolean).slice(0, 7)
    : [];
  const workedInput = String((body as { worked?: unknown }).worked ?? "").trim().slice(0, 1500);
  const notWorkedInput = String((body as { notWorked?: unknown }).notWorked ?? "").trim().slice(0, 1500);
  const goalInput = String((body as { goal?: unknown }).goal ?? "").trim().slice(0, 500);
  const founderInput = [
    challengesInput.length ? `The founder says their challenge is: ${challengesInput.join(", ")}` : "",
    workedInput ? `What has worked for them: ${workedInput}` : "",
    notWorkedInput ? `What has NOT worked (do not re-recommend these): ${notWorkedInput}` : "",
    goalInput ? `Their goal: ${goalInput}` : "",
  ].filter(Boolean).join("\n");
  const fullContext = [founderInput, readContext].filter(Boolean).join("\n\n");

  const { repo: repoClean, error: repoErr } = validateRepo(repoInput);
  const { website, error: webErr } = validateWebsite(websiteInput);
  if (repoErr || webErr) {
    return new Response(JSON.stringify({ error: repoErr || webErr }), {
      status: 400, headers: { "Content-Type": "application/json" },
    });
  }
  if (!repoClean && !website) {
    return new Response(JSON.stringify({ error: "Add your website (or a GitHub repo) to run a read." }), {
      status: 400, headers: { "Content-Type": "application/json" },
    });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      try {
        const pat = process.env.GITHUB_PAT || undefined;
        const serperKey = process.env.SERPER_API_KEY || undefined;
        const jinaKey = process.env.JINA_API_KEY || undefined;

        // ── Stage 1: identity — read the website (the anchor) and, if given, the repo ──
        emit(ctrl, { kind: "stage", id: "repo", status: "active" });
        // Read the website + a deck URL up front (both optional, parallel).
        const siteP = website ? readUrl(website, jinaKey).catch(() => null) : Promise.resolve(null);
        const deckUrlP = (!deckTextInput && deckUrlInput) ? readUrl(deckUrlInput, jinaKey).catch(() => null) : Promise.resolve(null);

        let owner = "", repo = "", fullName = "";
        let hasRepo = false;
        let displayName = "", language = "", topics: string[] = [], description = "";
        let readme: string | null = null;
        const stats: ReadResult["stats"] = { stars: 0, forks: 0, externalContributors: 0 };

        if (repoClean) {
          try {
            const parsed = parseRepoUrl(repoClean);
            owner = parsed.owner; repo = parsed.repo; fullName = parsed.fullName;
            const meta = await fetchRepoMetadata(owner, repo, pat);
            const [rm, contributors] = await Promise.all([
              fetchReadme(owner, repo, pat).catch(() => null),
              fetchContributors(owner, repo, pat).catch(() => []),
            ]);
            readme = rm;
            displayName = meta.name;
            language = meta.language ?? "";
            topics = meta.topics ?? [];
            description = meta.description ?? "";
            stats.stars = meta.stars; stats.forks = meta.forks;
            stats.externalContributors = contributors.filter((c) => c.login.toLowerCase() !== owner.toLowerCase()).length;
            hasRepo = true;
          } catch (e) {
            // A bad/private repo only aborts when there is no website to fall back on.
            if (!website) throw e;
            hasRepo = false; owner = ""; repo = ""; fullName = "";
          }
        }

        const site = await siteP;
        // Strip any leading cookie-consent block FIRST (recovers the real hero content that would
        // otherwise sit past the 6000-char slice), then slice. If what remains is still all-consent,
        // blank it so the diagnosis falls back to the repo + mentions (accurate) instead of the banner.
        let websiteText = site?.content ? stripConsentBanner(site.content).slice(0, 6000) : "";
        const bannerOnly = looksLikeConsentBanner(websiteText);
        if (bannerOnly) websiteText = "";

        // Website but no repo: try to find their GitHub. The repo is the key to the
        // whole wedge, so recovering it turns a thin website-only read into a full one.
        // Real-or-absent: a confident hit only, else we stay website-only.
        let discoveredRepo: string | null = null;
        if (!hasRepo && website) {
          try {
            const disc = await discoverRepo({
              website,
              displayName: nameFromSite(site?.title, website),
              websiteText,
              pat,
              serperKey,
            });
            if (disc.repo) {
              const parsed = parseRepoUrl(disc.repo);
              const meta = await fetchRepoMetadata(parsed.owner, parsed.repo, pat);
              const [rm, contributors] = await Promise.all([
                fetchReadme(parsed.owner, parsed.repo, pat).catch(() => null),
                fetchContributors(parsed.owner, parsed.repo, pat).catch(() => []),
              ]);
              owner = parsed.owner; repo = parsed.repo; fullName = parsed.fullName;
              readme = rm;
              displayName = meta.name;
              language = meta.language ?? "";
              topics = meta.topics ?? [];
              description = meta.description ?? "";
              stats.stars = meta.stars; stats.forks = meta.forks;
              stats.externalContributors = contributors.filter((c) => c.login.toLowerCase() !== parsed.owner.toLowerCase()).length;
              hasRepo = true;
              discoveredRepo = parsed.fullName;
            }
          } catch { /* discovery is best-effort; stay website-only */ }
        }

        // Without a repo, the website IS the identity.
        if (!hasRepo) {
          displayName = nameFromSite(site?.title, website);
          description = productLine || site?.description || websiteText.slice(0, 240);
          fullName = website ? hostOf(website) : displayName;
        }

        const repoFrag = hasRepo
          ? discoveredRepo
            ? `found ${discoveredRepo} · ${fmt(stats.stars)} stars`
            : `${fmt(stats.stars)} stars · ${fmt(stats.forks)} forks`
          : site && !bannerOnly ? `read ${hostOf(website)}` : "couldn't read your site's content";
        emit(ctrl, { kind: "stage", id: "repo", status: "complete", fragment: repoFrag });

        // Disambiguating context for mention search — repo language/topics, or
        // (no repo) the product line + significant words from the website read.
        const lc = (s: string) => s.toLowerCase();
        const contextTerms = hasRepo
          ? [language, ...topics.filter((t) => lc(t) !== lc(repo) && lc(t) !== lc(displayName))].filter(Boolean).slice(0, 3).join(" ")
          : [...categoryWords(productLine), ...categoryWords(description)].filter(Boolean).slice(0, 4).join(" ");

        const ecosystem = inferEcosystem(language);
        const packageName = hasRepo && readme
          ? ecosystem === "npm" ? extractNpmPackageName(readme, repo)
          : ecosystem === "pypi" ? extractPyPIPackageName(readme, repo)
          : null
          : null;

        // ── Stage 2: stargazer companies (repo only) ─────────────────────────
        emit(ctrl, { kind: "stage", id: "stargazers", status: "active" });
        const sg = hasRepo
          ? await resolveStargazerCompanies(owner, repo, pat).catch(() => ({ resolved: 0, sampled: 0, companies: [], starsLast30d: 0, available: false }))
          : { resolved: 0, sampled: 0, companies: [] as { name: string; count: number }[], starsLast30d: 0, available: false };
        if (sg.starsLast30d > 0) stats.starsDelta30d = sg.starsLast30d;
        const sgFrag = !hasRepo ? "no repo, skipped"
          : !sg.available ? "needs a GitHub token"
          : sg.companies.length ? `${sg.resolved}/${sg.sampled} list a company`
          : sg.sampled ? `${sg.sampled} sampled, none list a company`
          : "no stargazers yet";
        emit(ctrl, { kind: "stage", id: "stargazers", status: "complete", fragment: sgFrag });

        // Category + source targets (from repo metadata or the website-derived description)
        const category = detectCategory(language, topics, description);
        const targets = getSourceTargets(displayName, category);

        // Fit-gate the resolved stargazer companies: verify each is a REAL company and
        // drop the junk/persons/academic the deterministic guard missed (e.g. "Lazy IITian",
        // a joke "carcinize corp"). ONE cheap batched LLM call, no Serper. Best-effort:
        // keep the guarded list on failure. This flows into hiring, synthesis, and the result.
        if (sg.companies.length) {
          try {
            const verdicts = await judgeCompanies(
              sg.companies.slice(0, 40).map((c) => ({ name: c.name })),
              { userTool: displayName, icp: category || description, requireFit: false },
            );
            const invalid = new Set(verdicts.filter((v) => v.status === "invalid").map((v) => v.name));
            if (invalid.size) {
              sg.companies = sg.companies.filter((c) => !invalid.has(c.name));
              sg.resolved = Math.max(0, sg.resolved - invalid.size);
            }
          } catch { /* keep the deterministic-guarded list on failure */ }
        }

        // ── Stage 3: usage — who references the tool in their own stack (repo only) ──
        emit(ctrl, { kind: "stage", id: "usage", status: "active" });
        const usage = hasRepo
          ? await resolveUsage(owner, repo, displayName, category, readme, pat).catch(() => null)
          : null;
        const usageFrag = !hasRepo ? "no repo, skipped"
          : !usage || !usage.available ? "couldn't check usage"
          : usage.companies.length ? `${usage.resolved}/${usage.sampled} repos resolve to a company`
          : usage.sampled ? `${usage.sampled} repos, none resolved`
          : "no usage references found";
        emit(ctrl, { kind: "stage", id: "usage", status: "complete", fragment: usageFrag });

        // ── Stage 4: hiring — which stargazer companies hire in-category (repo only) ──
        emit(ctrl, { kind: "stage", id: "hiring", status: "active" });
        const hiring = hasRepo
          ? await resolveHiring(sg.companies, displayName, category, topics, description, rolesInput.length ? rolesInput : undefined).catch(() => null)
          : null;
        const hiringFrag = !hasRepo ? "no repo, skipped"
          : !hiring || !hiring.available ? "couldn't check hiring"
          : hiring.companies.length ? `${hiring.resolved} hiring in-category`
          : `checked ${hiring.sampled} boards, none hiring in-category`;
        emit(ctrl, { kind: "stage", id: "hiring", status: "complete", fragment: hiringFrag });

        // ── Stage 5: Communities + competitor signals ────────────────────────
        emit(ctrl, { kind: "stage", id: "mentions", status: "active" });
        // Competitor co-mentions (by name) + competitor site reads (by website) — both
        // run in parallel and fold into the FIRST read so it weighs the rivals.
        const competitorMentionsP = competitorNames.length && serperKey
          ? searchCompetitorMentions(displayName, competitorNames, serperKey).catch(() => null)
          : Promise.resolve(null);
        const competitorSitesP = Promise.all(
          competitorSites.slice(0, 3).map(async (url) => {
            const r = await readUrl(url, jinaKey).catch(() => null);
            const name = competitorsInput.find((c) => c.website === url)?.name || hostOf(url);
            return r?.content ? { name, positioning: r.content.slice(0, 1200) } : null;
          }),
        );
        const [serperR, hnR, devtoR, lobstersR, soR] = await Promise.allSettled([
          gatherViaSerper(displayName, contextTerms, serperKey),
          gatherHackerNews(displayName, hasRepo ? topics.slice(0, 3) : contextTerms.split(/\s+/).filter(Boolean).slice(0, 3)),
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
        const hn = hnR.status === "fulfilled" ? hnR.value : [];
        addMentions(hn);
        const devto = devtoR.status === "fulfilled" ? devtoR.value : [];
        addMentions(devto);
        const lobsters = lobstersR.status === "fulfilled" ? lobstersR.value : [];
        addMentions(lobsters);
        const so = soR.status === "fulfilled" ? soR.value : { questionCount: 0, topQuestions: [] };

        {
          const parts = [
            serper.reddit.length ? `${serper.reddit.length} Reddit` : null,
            hn.length ? `${hn.length} HN` : null,
            devto.length ? `${devto.length} dev.to` : null,
            lobsters.length ? `${lobsters.length} Lobsters` : null,
            so.questionCount ? `${so.questionCount} SO` : null,
          ].filter(Boolean);
          emit(ctrl, { kind: "stage", id: "mentions", status: "complete", fragment: parts.length ? parts.join(" · ") : serperKey ? "no recent mentions" : "no search key" });
        }

        // ── Stage 6: Content + community surface ─────────────────────────────
        emit(ctrl, { kind: "stage", id: "content", status: "active" });
        const [ytR, discR] = await Promise.allSettled([
          fetchYouTube(targets.youtubeQuery, serperKey, process.env.YOUTUBE_API_KEY || undefined),
          hasRepo ? fetchGitHubDiscussions(owner, repo, pat) : Promise.resolve({ totalCount: 0, topTitles: [] as string[], hasDiscussions: false }),
        ]);

        const youtube = ytR.status === "fulfilled" ? ytR.value : [];
        addMentions(youtube); // YouTube titles go into the mention pool for synthesis
        const disc = discR.status === "fulfilled" ? discR.value : { totalCount: 0, topTitles: [], hasDiscussions: false };

        // Community links: synchronous parse of the already-fetched README
        const communityLinks = detectCommunityLinks(readme);

        {
          const parts = [
            youtube.length ? `${youtube.length} YouTube` : null,
            disc.hasDiscussions ? `${disc.totalCount} discussions` : null,
            communityLinks.length ? communityLinks.map((l) => l.label).join(", ") : null,
          ].filter(Boolean);
          emit(ctrl, { kind: "stage", id: "content", status: "complete", fragment: parts.length ? parts.join(" · ") : "no content found" });
        }

        // ── Stage 7: registries ──────────────────────────────────────────────
        emit(ctrl, { kind: "stage", id: "registries", status: "active" });
        let registryFrag = "no package registry";
        let hasPackage = false;
        let packageAdoption: ReadResult["packageAdoption"];
        // Libraries.io (dependents + sourcerank) needs a free key; without it the band
        // honestly shows downloads + growth only, never a guessed dependents number.
        const libKey = process.env.LIBRARIES_IO_API_KEY;
        if (packageName && ecosystem === "npm") {
          const npm = await fetchNpmData(packageName).catch(() => null);
          if (npm?.enabled && npm.weeklyDownloads > 0) {
            stats.downloads = `${compact(npm.weeklyDownloads)}/wk · npm`;
            hasPackage = true;
            registryFrag = stats.downloads;
            const lib = libKey ? await fetchLibrariesIoData("npm", packageName, libKey).catch(() => null) : null;
            packageAdoption = {
              ecosystem: "npm", packageName,
              weeklyDownloads: npm.weeklyDownloads,
              wowGrowthPct: npmWowGrowthPct(npm.downloadTimeSeries),
              dependentsCount: lib?.enabled ? lib.dependentsCount : null,
              dependentReposCount: lib?.enabled ? lib.dependentReposCount : null,
              sourcerank: lib?.enabled ? lib.sourcerank : null,
            };
          } else registryFrag = "no npm package found";
        } else if (packageName && ecosystem === "pypi") {
          const pypi = await fetchPyPIData(packageName).catch(() => null);
          if (pypi?.enabled && pypi.lastWeek > 0) {
            stats.downloads = `${compact(pypi.lastWeek)}/wk · PyPI`;
            hasPackage = true;
            registryFrag = stats.downloads;
            const lib = libKey ? await fetchLibrariesIoData("pypi", packageName, libKey).catch(() => null) : null;
            packageAdoption = {
              ecosystem: "pypi", packageName,
              weeklyDownloads: pypi.lastWeek,
              wowGrowthPct: null, // PyPI path has no weekly series here; honest unknown
              dependentsCount: lib?.enabled ? lib.dependentsCount : null,
              dependentReposCount: lib?.enabled ? lib.dependentReposCount : null,
              sourcerank: lib?.enabled ? lib.sourcerank : null,
            };
          } else registryFrag = "no PyPI package found";
        }
        emit(ctrl, { kind: "stage", id: "registries", status: "complete", fragment: registryFrag });

        // ── Stage 8: synthesis ───────────────────────────────────────────────
        emit(ctrl, { kind: "stage", id: "synthesis", status: "active" });
        // The user's own framing (product line) leads the description so the diagnosis
        // reflects what they actually sell, not just the repo blurb.
        const synthDescription = productLine ? `${productLine}${description ? `. ${description}` : ""}` : description;
        // Deck text: extracted in-browser, else read from a deck URL via Jina.
        const deckRead = await deckUrlP;
        const deckText = deckTextInput || (deckRead?.content ? deckRead.content.slice(0, 12000) : "");
        const competitorProfiles = (await competitorSitesP).filter((c): c is { name: string; positioning: string } => !!c);
        // Pull the most relevant real GTM case studies (semantic when a key is set,
        // else tag-match) so the diagnosis + move can ground in what actually worked.
        const cases = await retrieveCaseStudies(`${displayName} ${category} ${productLine} ${websiteText.slice(0, 500)}`, { k: 3 }).catch(() => []);
        const syn = await synthesizeRead({
          fullName, displayName, language, topics, description: synthDescription,
          stats, companies: sg.companies, rawMentions,
          hasPackage, packageEcosystem: ecosystem === "npm" || ecosystem === "pypi" ? ecosystem : null,
          communityLinks: communityLinks.map((l) => ({ platform: l.platform, label: l.label })),
          githubDiscussions: { totalCount: disc.totalCount, topTitles: disc.topTitles },
          stackoverflow: so,
          websiteText, deckText, competitorProfiles,
          readContext: fullContext || undefined,
          caseStudies: formatCaseStudies(cases) || undefined,
        });

        // Merge competitor co-mentions (deduped by URL) and blend their insight in.
        const competitorEnrich = await competitorMentionsP;
        const mentions = competitorEnrich?.mentions?.length
          ? [...syn.mentions, ...competitorEnrich.mentions.filter((m) => !syn.mentions.some((x) => x.url === m.url))]
          : syn.mentions;
        const mentionInsight = competitorEnrich?.mentionInsight
          ? `${syn.mentionInsight} ${competitorEnrich.mentionInsight}`.trim()
          : syn.mentionInsight;
        emit(ctrl, { kind: "stage", id: "synthesis", status: "complete", fragment: "read ready" });

        const result: ReadResult = {
          repo: { fullName, displayName, category: syn.category, language },
          diagnosis: syn.diagnosis,
          stats,
          stargazers: { resolved: sg.resolved, sampled: sg.sampled, companies: sg.companies.slice(0, 24) },
          mentions,
          mentionInsight,
          absences: syn.absences,
          firstMove: syn.firstMove,
          communityLinks,
          usage: usage ?? undefined,
          // Cross-relate deterministically: companies that BOTH star and run the tool.
          usageOverlap: usage ? crossRelate(usage.companies, sg.companies) : [],
          hiring: hiring ?? undefined,
          packageAdoption,
        };
        emit(ctrl, { kind: "result", result });
      } catch (err) {
        const message = err instanceof Error ? err.message : "The read stopped partway through.";
        console.error("[read]", message);
        emit(ctrl, { kind: "error", message: cleanError(message) });
      } finally {
        ctrl.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

// Strip the "Invalid URL:" / context prefixes the GitHub client adds, so the
// scan surfaces a clean sentence.
function cleanError(message: string): string {
  return message.replace(/^Invalid URL:\s*/i, "").replace(/\s+For a private repo.*$/i, "").trim();
}
