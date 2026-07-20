// POST /api/signal/scan
// Run a signal scan for a user: discover accounts from the chosen public source,
// score them (with adaptive weights), reconcile against the user's memory
// (dedup actioned accounts, build the continuity digest), persist, and return.

import { NextRequest, NextResponse } from "next/server";
import { discoverAll } from "@/lib/signal/sources";
import { loadMemory, mutateMemory, applyICP, recordScan, applyLookalikeLabels } from "@/lib/signal/memory";
import { deriveIcpProfile, isProfileStale } from "@/lib/companion/icp-profile";
import { deriveIcpRubric, isRubricStale } from "@/lib/companion/icp-rubric";
import { qualifyAccounts, applyFitToMemory, type FitVerdict } from "@/lib/companion/fit";
import { HIDDEN_STATUSES, type Evidence } from "@/lib/signal/types";
import { adaptiveBoost, scoreAll } from "@/lib/signal/scoring";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { validateRepo } from "@/lib/validation";

export const maxDuration = 120;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in to run a scan." }, { status: 401 });

  let body: { icp?: { description?: string; keywords?: string[]; repo?: string; role?: string[]; competitorRepos?: string[] } };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const keywords = (body.icp?.keywords ?? []).map(String).filter(Boolean);
  const description = String(body.icp?.description ?? "").trim();
  const { repo, error: repoErr } = validateRepo(String(body.icp?.repo ?? "").trim());
  if (repoErr) return NextResponse.json({ error: repoErr }, { status: 400 });
  if (keywords.length === 0) {
    return NextResponse.json({ error: "Add at least one ICP keyword so the scan knows what to look for." }, { status: 400 });
  }
  const roleIn = Array.isArray(body.icp?.role) ? body.icp.role.map((r) => String(r).trim()).filter(Boolean) : undefined;
  const competitorReposIn = Array.isArray(body.icp?.competitorRepos) ? body.icp.competitorRepos.map((r) => String(r).trim()).filter(Boolean) : undefined;

  try {
    // Build the ICP + run discovery OUTSIDE the lock (discovery is async + slow and
    // must not be re-run on a retry). adaptiveBoost reads a snapshot of past wins.
    const snap = await loadMemory(userId);
    // Persona roles + competitor repos are seeded into the ICP at intake (baseline
    // save) and the scan clients don't resend them, so inherit from saved memory
    // unless the request overrides. Without this, a scan would wipe them.
    const icpInput = {
      description, keywords, repo,
      role: roleIn ?? snap.icp?.role,
      competitorRepos: competitorReposIn ?? snap.icp?.competitorRepos,
    };
    applyICP(snap, icpInput);
    const { boost, note: adaptiveNote } = adaptiveBoost(snap);

    // The ICP profile (the fit DEFINITION) powers outbound + fit grading. Re-derive when
    // missing OR built by an older prompt (a stale category-based profile mis-defines fit).
    const profile = isProfileStale(snap.icpProfile)
      ? ((await deriveIcpProfile(snap).catch(() => null)) ?? snap.icpProfile ?? null)
      : snap.icpProfile;

    // The weighted fit RUBRIC (the scoreable fit definition) is derived from the profile,
    // so derive it after the profile is settled onto the snapshot. Re-derive when stale.
    if (profile) snap.icpProfile = profile;
    const rubric = isRubricStale(snap.icpRubric)
      ? ((await deriveIcpRubric(snap).catch(() => null)) ?? snap.icpRubric ?? null)
      : snap.icpRubric;

    // Unified discovery: repo engagement (primary) + HN hiring (secondary) + outbound
    // (customer-sector lookalikes + product-ICP fits), skipping ones we track.
    const { accounts, sourceLabel, sourceId, lookalikeIds } = await discoverAll(snap.icp!, {
      customers: snap.customers,
      existingIds: new Set(Object.keys(snap.accounts ?? {})),
      profile: profile ?? undefined,
      rubric: rubric ?? undefined,
    });
    const scored = scoreAll(accounts, boost);

    // FIT GATE: grade the real NEED for the product across EVERY open account (freshly
    // discovered + already tracked), so a no-fit engager (a testing tool that forked us)
    // drops out of the Act-now band and real data-intensive buyers rise. Best-effort:
    // verdicts are cached per company, so repeat scans are cheap; a failure leaves scores.
    let fitVerdicts: Record<string, FitVerdict> = {};
    try {
      const evidenceText = (ev?: Evidence[]) => (ev ?? []).map((e) => `${e.label}: ${e.detail}`).join("; ").slice(0, 600);
      const freshIds = new Set(scored.map((s) => s.id));
      const candidates = [
        // Fresh discoveries first, then existing OPEN accounts by score desc so the ones
        // actually shown (highest score) are always graded before the cap bites.
        ...scored.map((s) => ({ id: s.id, name: s.name, evidenceText: evidenceText(s.evidence) })),
        ...Object.values(snap.accounts ?? {})
          .filter((a) => !freshIds.has(a.id) && !HIDDEN_STATUSES.includes(a.status) && !a.invalid)
          .sort((a, b) => (b.signalScore ?? b.score) - (a.signalScore ?? a.score))
          .map((a) => ({ id: a.id, name: a.name, evidenceText: evidenceText(a.evidence) })),
      ];
      fitVerdicts = await qualifyAccounts(candidates, profile, process.env.SERPER_API_KEY, 120, rubric);
    } catch (err) {
      console.warn("[signal/scan] fit qualification:", err instanceof Error ? err.message : err);
    }

    // Apply the ICP + reconcile the scan onto FRESH memory under the optimistic lock.
    const result = await mutateMemory(userId, (mem) => {
      applyICP(mem, icpInput);
      if (profile && isProfileStale(mem.icpProfile)) mem.icpProfile = profile;
      if (rubric && isRubricStale(mem.icpRubric)) mem.icpRubric = rubric;
      const r = recordScan(mem, scored, sourceLabel, sourceId, adaptiveNote);
      // Cross-reference (mode a): accumulate this scan's lookalike labels into the
      // DURABLE map (never wiped - a rate-limited scan's empty {} clears nothing), then
      // re-apply the whole map so any account that has BOTH a signal AND a sector match
      // keeps its "Like {customer}" label even when this scan re-found it as a plain fit.
      mem.lookalikeMap = { ...(mem.lookalikeMap ?? {}), ...lookalikeIds };
      applyLookalikeLabels(mem);
      // Re-multiply every graded account's score by its fit band (fresh + existing).
      applyFitToMemory(mem, fitVerdicts);
      return r;
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "The scan failed.";
    console.error("[signal/scan]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
