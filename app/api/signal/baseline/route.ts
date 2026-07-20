// POST /api/signal/baseline — write the frontdoor read to the user's memory.
// Called from SignalApp's boot-read effect immediately after OAuth sign-in,
// before the /api/signal/home fetch, so home already sees the baseline.
//
// GET /api/signal/baseline — read it back (used by /signal/read to render the
// saved read without re-running the pipeline).
//
// Retry-safe: POST is an upsert (last write wins). If the POST fails the client
// leaves "ds:pending_read" in sessionStorage and retries on the next boot.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory, mutateMemory, applyICP, addNewAccounts } from "@/lib/signal/memory";
import { scoreAll } from "@/lib/signal/scoring";
import { companyId } from "@/lib/signal/util";
import { deriveBaselineKeywords, deriveDescription } from "@/lib/signal/icp-derive";
import { parseRepo } from "@/lib/signal/sources/github-engagement";
import type { DiscoveredAccount, Evidence } from "@/lib/signal/types";
import { resolveCompanyFunding } from "@/lib/companion/funding";
import { extractSiteIntel } from "@/lib/read/site-intel";
import { deriveIcpProfile } from "@/lib/companion/icp-profile";
import { readUrl } from "@/lib/providers/jina";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import type { ReadResult, ReadChallenge, ReadEnrichment } from "@/lib/read/types";

export const maxDuration = 45;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const body = await req.json().catch(() => ({})) as {
    readResult?: unknown;
    challenges?: unknown;
    enrichment?: unknown;
  };

  const readResult = body.readResult as ReadResult | undefined;
  if (!readResult?.repo?.fullName) {
    return NextResponse.json({ error: "Invalid baseline: missing readResult.repo." }, { status: 400 });
  }

  const challenges = (Array.isArray(body.challenges) ? body.challenges : []) as ReadChallenge[];
  const enrichment = (body.enrichment ?? { competitors: [], icp: "", deckUrl: "" }) as ReadEnrichment;

  try {
    const setAt = new Date().toISOString();
    // Best-effort: resolve the user's OWN funding stage so advice fits their stage.
    // Right-or-absent; runs outside the lock; cached, so repeat saves are cheap.
    const companyName = readResult.repo.displayName?.trim() || readResult.repo.fullName.split("/").pop() || "";
    const funding: { series?: string; when?: string } = companyName
      ? await resolveCompanyFunding(companyName).catch(() => ({}))
      : {};
    await mutateMemory(userId, (mem) => {
      mem.baseline = { readResult, challenges, enrichment, setAt };
      // Seed the scan ICP from the intake so the first scan targets the user's space,
      // persona roles, and competitors with no extra step. Only when no ICP exists
      // yet, so a user-tuned ICP (saved in Signals) always wins over re-derivation.
      if (!mem.icp) {
        const competitorRepos = (enrichment.competitorRepos ?? [])
          .map((r) => parseRepo(r))
          .filter((p): p is { owner: string; repo: string } => !!p)
          .map((p) => `${p.owner}/${p.repo}`);
        applyICP(mem, {
          description: deriveDescription(readResult, enrichment),
          keywords: deriveBaselineKeywords(readResult, enrichment),
          // Only a real owner/repo drives the GitHub engagement source; a website
          // read's fullName is a bare domain, so leave repo unset there.
          repo: readResult.repo.fullName.includes("/") ? readResult.repo.fullName : undefined,
          role: enrichment.roles,
          competitorRepos,
        });
      }
      // Seed the GTM playbook from the intake's "sharpen your read" so the chat +
      // Settings reflect what the founder told us. Only when none exists yet.
      if (!mem.playbook && (enrichment.worked || enrichment.notWorked || enrichment.goal || enrichment.challenges?.length)) {
        mem.playbook = {
          worked: (enrichment.worked ?? "").trim(),
          notWorked: (enrichment.notWorked ?? "").trim(),
          motion: "",
          goal: (enrichment.goal ?? "").trim() || undefined,
          challenges: enrichment.challenges?.length ? [...enrichment.challenges] : undefined,
          updatedAt: setAt,
        };
      }
      // Seed the user's own funding stage (auto). Only when none exists yet, so a
      // user correction (source "user") always wins.
      if (!mem.funding && (funding.series || funding.when)) {
        mem.funding = { ...funding, source: "auto", updatedAt: setAt };
      }
    });

    // Seed the "who runs it" adopters (usage.ts, attributable) as warm cockpit accounts.
    // A company whose repos RUN or BUILD ON the tool is a real, named, high-intent
    // prospect, so it becomes pursuable, not just a read band. Only new ones (a scan
    // enriches + fit-grades them later). Best-effort, never blocks the baseline.
    try {
      const usage = readResult.usage;
      if (usage?.available && usage.companies.length) {
        const tool = readResult.repo.displayName || companyName || "your tool";
        const runs = usage.profile === "import" ? "Builds on" : "Runs";
        const discovered: DiscoveredAccount[] = usage.companies.map((c) => {
          const id = companyId(c.name);
          const url = c.sampleRepo ? `https://github.com/${c.sampleRepo}` : undefined;
          const ev: Evidence = {
            source: "github-usage", kind: "engagement",
            label: usage.profile === "import" ? "builds on it" : "runs it",
            detail: `${c.references} repo${c.references === 1 ? "" : "s"} reference ${tool}${c.sampleRepo ? ` (e.g. ${c.sampleRepo})` : ""}`,
            url, postingId: `usage:${id}`, matchedKeywords: [], at: setAt,
          };
          return {
            id, name: c.name, remote: false, url,
            source: "github-usage", tier: "warm" as const, evidence: [ev], postingId: ev.postingId,
            summary: `${runs} ${tool} in their stack`,
            role: `${runs} ${tool} · ${c.references} repo${c.references === 1 ? "" : "s"}`,
            text: `${c.name} ${runs.toLowerCase()} ${tool}`,
            signals: ["engagement", "usage"], families: ["engagement"], matchedKeywords: [],
          };
        });
        const scored = scoreAll(discovered, {});
        if (scored.length) await mutateMemory(userId, (mem) => { addNewAccounts(mem, scored); });
      }
    } catch (err) {
      console.warn("[signal/baseline] usage-accounts:", err instanceof Error ? err.message : err);
    }

    // Mine the user's OWN website for customers + positioning + competitors, AFTER the
    // baseline write so this never blocks it. Validated (no fake/academic customer is
    // stored). Only when we have a website + have not captured customers yet.
    try {
      const website = (enrichment.website ?? "").trim();
      const mem0 = await loadMemory(userId);
      if (website && !(mem0.customers?.length)) {
        const home = await readUrl(website, process.env.JINA_API_KEY).catch(() => null);
        if (home?.content) {
          const userTool = mem0.icp?.description?.trim() || readResult.repo.displayName || website;
          const intel = await extractSiteIntel({
            website, displayName: readResult.repo.displayName || website, websiteText: home.content,
            jinaKey: process.env.JINA_API_KEY, userTool, icp: userTool,
          });
          if (intel.customers.length || intel.positioning || intel.competitors.length) {
            await mutateMemory(userId, (mem) => {
              if (intel.customers.length) mem.customers = intel.customers;
              if (intel.positioning) mem.sitePositioning = intel.positioning;
              // Merge extracted competitor repos into the ICP (the competitor tab + adopter scan use them).
              const repos = intel.competitors.map((c) => c.repo).filter((r): r is string => !!r && r.includes("/"));
              if (repos.length && mem.icp) {
                mem.icp.competitorRepos = [...new Set([...(mem.icp.competitorRepos ?? []), ...repos])].slice(0, 8);
              }
            });
          }
        }
      }
    } catch (err) {
      console.warn("[signal/baseline] site-intel:", err instanceof Error ? err.message : err);
    }

    // Derive the ICP profile from the product (after site-intel, so it sees the mined
    // positioning + competitors). Powers product-derived outbound. Best-effort.
    try {
      const mem1 = await loadMemory(userId);
      const profile = await deriveIcpProfile(mem1);
      if (profile) await mutateMemory(userId, (mem) => { mem.icpProfile = profile; });
    } catch (err) {
      console.warn("[signal/baseline] icp-profile:", err instanceof Error ? err.message : err);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not save baseline.";
    console.error("[signal/baseline POST]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  try {
    const mem = await loadMemory(userId);
    return NextResponse.json({ baseline: mem.baseline ?? null });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load baseline.";
    console.error("[signal/baseline GET]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
