// GET /api/signal/pipeline-intel — the honest "Pipeline Intelligence" aggregate.
// Authed, NO LLM, no network. Deterministic distributions over the REAL data we have
// (fit band, signal/evidence types, intent tier, pipeline status, themes, hiring,
// contact reachability). We deliberately do NOT compute industry / revenue / headcount
// / geography / persona (we read verified public signal, not scraped firmographics),
// so those charts are absent by design, not faked.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { pickWarmestHuman } from "@/lib/companion/deepdive";
import type { StoredAccount } from "@/lib/signal/types";

export const maxDuration = 15;

const WEEK = 7 * 24 * 60 * 60 * 1000;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  try {
    const mem = await loadMemory(userId);
    const all = Object.values(mem.accounts).filter((a) => !a.invalid);
    const now = Date.now();

    const fitMix = { strong: 0, weak: 0, none: 0, ungraded: 0 };
    const dataIntensity = { high: 0, medium: 0, low: 0 };
    let dataGraded = 0;
    const intent = { act: 0, heating: 0, watch: 0 };
    const signalTypes = { engagement: 0, hiring: 0, competitor: 0, trigger: 0 };
    const funnel = { new: 0, pursued: 0, contacted: 0, won: 0, dismissed: 0 };
    const themeCounts = new Map<string, number>();
    const hiringRoles: string[] = [];
    let newThisWeek = 0;
    let peopleNamed = 0;

    for (const a of all as StoredAccount[]) {
      // Fit mix
      if (a.fitBand === "strong") fitMix.strong++;
      else if (a.fitBand === "weak") fitMix.weak++;
      else if (a.fitBand === "none") fitMix.none++;
      else fitMix.ungraded++;

      // Data intensity (persisted from fit grading; unknown/ungraded excluded)
      if (a.dataIntensity === "high") { dataIntensity.high++; dataGraded++; }
      else if (a.dataIntensity === "medium") { dataIntensity.medium++; dataGraded++; }
      else if (a.dataIntensity === "low") { dataIntensity.low++; dataGraded++; }

      // Intent tier from the why-now score
      if (a.score >= 70) intent.act++;
      else if (a.score >= 40) intent.heating++;
      else intent.watch++;

      // Signal types (count accounts that carry each)
      const ev = a.evidence ?? [];
      const hasEng = ev.some((e) => e.kind === "engagement" && !e.source.endsWith(":competitor"));
      const hasComp = ev.some((e) => e.source.endsWith(":competitor"));
      const hasHiring = ev.some((e) => e.kind === "hiring");
      const hasTrigger = ev.some((e) => e.kind === "trigger");
      if (hasEng) signalTypes.engagement++;
      if (hasComp) signalTypes.competitor++;
      if (hasHiring) { signalTypes.hiring++; const r = ev.find((e) => e.kind === "hiring")?.detail; if (r && hiringRoles.length < 8) hiringRoles.push(r.slice(0, 60)); }
      if (hasTrigger) signalTypes.trigger++;

      // Pipeline funnel by status
      const s = a.status;
      if (s === "won") funnel.won++;
      else if (s === "dismissed") funnel.dismissed++;
      else if (s === "contacted") funnel.contacted++;
      else if (s === "pursued") funnel.pursued++;
      else funnel.new++;

      // New this week
      const seen = Date.parse(a.firstSeenAt || "");
      if (!Number.isNaN(seen) && now - seen < WEEK) newThisWeek++;

      // Themes from matched keywords
      for (const k of a.matchedKeywords ?? []) {
        const key = k.trim().toLowerCase();
        if (key.length < 3) continue;
        themeCounts.set(key, (themeCounts.get(key) ?? 0) + 1);
      }

      // Reachability: a nameable person (confirmed buyer or warmest public human)
      if (mem.contacts?.[a.id]?.name || pickWarmestHuman(ev)?.name) peopleNamed++;
    }

    const themes = [...themeCounts.entries()]
      .filter(([, n]) => n >= 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([label, count]) => ({ label, count }));

    const confirmedContacts = mem.contacts ? Object.keys(mem.contacts).length : 0;

    return NextResponse.json({
      total: all.length,
      actNow: intent.act,
      strongFit: fitMix.strong,
      newThisWeek,
      peopleNamed,
      confirmedContacts,
      fitMix,
      dataIntensity,
      dataGraded,
      intent,
      signalTypes,
      funnel,
      themes,
      hiringRoles,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load your pipeline overview.";
    console.error("[signal/pipeline-intel GET]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
