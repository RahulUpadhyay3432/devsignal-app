// The cross-customer OUTCOME LOOP (Phase 2 — the moat).
//
// Captures, pseudonymized and pooled across customers, which signal SHAPES actually
// convert (won) vs go nowhere (dismissed), and turns that into a conversion
// prediction. This is the one thing a stateless agent session can never have:
// proprietary outcome data that compounds per customer.
//
// HONESTY BY CONSTRUCTION:
//  - The store holds only a shape + a coarse segment + the result. No company
//    names, no user id in the clear. dedupe_key is a SALTED one-way hash
//    (sha256(salt+userId+accountId)) used only for idempotency: it is
//    pseudonymized, not anonymized (re-identification is infeasible without the
//    salt, but it is not differential-privacy anonymous), and we say so honestly.
//  - predictConversion ALWAYS returns the sample size + a basis. With thin data it
//    says so and falls back to a labelled heuristic prior. Never a fabricated rate.
//  - Everything safe-degrades: no Supabase / table not migrated yet -> silent no-op
//    on capture, and an honest "heuristic" prediction. The app never breaks.

import "server-only";
import { createHash } from "node:crypto";
import { getServiceClient, OUTCOMES_TABLE } from "@/lib/supabase";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import { loadMemory } from "./memory";
import { buildSignalStack } from "./compound";
import type { SignalMemory, StoredAccount, FitBand } from "./types";

export type Likelihood = "high" | "medium" | "low" | "unknown";
type ConvictionBucket = "low" | "mid" | "high";
const FACET_KINDS = new Set(["engagement", "hiring", "competitor", "trigger", "fit"]);
const PREDICT_THRESHOLD = 8;   // min outcomes in a bucket before we trust its rate
const STATS_TTL = 10 * 60 * 1_000; // 10 min — outcomes change slowly

export interface OutcomeShape {
  fitBand: string;            // strong | weak | none | unknown
  facetKinds: string[];       // sorted unique subset of FACET_KINDS
  convictionBucket: ConvictionBucket;
  shapeKey: string;
}

// ─── Shape derivation (pure, reuses the existing signal stack) ──────────────────

function convictionBucketOf(n: number): ConvictionBucket {
  if (n >= 70) return "high";
  if (n >= 40) return "mid";
  return "low";
}

// A stable, human-readable key for a signal shape. Same inputs -> same key, so a
// captured outcome and a later prediction bucket together. No hash needed.
function shapeKeyOf(fitBand: string, facetKinds: string[], convictionBucket: string): string {
  return `${fitBand}|${[...facetKinds].sort().join(",")}|${convictionBucket}`;
}

/** The anonymized shape of an account: fit band + which signal facets it carries + conviction. */
export function outcomeShape(account: StoredAccount): OutcomeShape {
  const stack = buildSignalStack(account);
  const facetKinds = Array.from(new Set(stack.facets.map((f) => f.kind))).filter((k) => FACET_KINDS.has(k)).sort();
  const fitBand = (account.fitBand as FitBand | undefined) ?? "unknown";
  const convictionBucket = convictionBucketOf(stack.conviction);
  return { fitBand, facetKinds, convictionBucket, shapeKey: shapeKeyOf(fitBand, facetKinds, convictionBucket) };
}

// Coarse, lowercased product segment so predictions are segment-aware without
// identifying the user. From the read's synthesised category, else the ICP description.
function segmentOf(mem: SignalMemory): string {
  const cat = mem.baseline?.readResult?.repo?.category?.trim();
  if (cat) return cat.toLowerCase().slice(0, 80);
  const desc = mem.icp?.description?.trim();
  return desc ? desc.toLowerCase().slice(0, 80) : "";
}

// ─── Capture (idempotent, self-healing, safe-degrading) ─────────────────────────

interface OutcomeRow {
  dedupe_key: string;
  segment: string;
  fit_band: string;
  facet_kinds: string[];
  conviction_bucket: string;
  shape_key: string;
  result: "won" | "lost";
  updated_at: string;
}

// Salted so that knowing a (userId, accountId) pair is not enough to regenerate the key
// and re-identify a row. The salt is a server-only secret; a missing salt degrades to a
// fixed default (still one-way, just weaker) so dev/local keeps working.
const OUTCOMES_SALT = process.env.OUTCOMES_SALT || "devsignal-outcomes";
const dedupeKey = (userId: string, accountId: string) =>
  createHash("sha256").update(`${OUTCOMES_SALT}:${userId}:${accountId}`).digest("hex");

/**
 * Delete a user's outcome rows (used by the account "start over" reset). The rows carry
 * no user id, so we recompute the dedupe keys from the user's account ids (which the
 * caller must pass BEFORE wiping memory). Best-effort: never throws.
 */
export async function clearOutcomesForUser(userId: string, accountIds: string[]): Promise<void> {
  const supa = getServiceClient();
  if (!supa || !userId || !accountIds.length) return;
  try {
    const keys = accountIds.map((id) => dedupeKey(userId, id));
    for (let i = 0; i < keys.length; i += 200) {
      await supa.from(OUTCOMES_TABLE).delete().in("dedupe_key", keys.slice(i, i + 200));
    }
  } catch {
    // best-effort
  }
}

/**
 * Sync a user's account outcomes into the anonymized pool. Upserts a row for every
 * won/dismissed account, and deletes rows for accounts that are no longer won/dismissed,
 * so the pool always reflects current truth and re-runs are safe. The first run for a
 * user backfills their existing wins. Best-effort: any failure (no Supabase, table not
 * migrated) is a silent no-op, so it never blocks a status change or a rescan.
 */
export async function syncOutcomes(userId: string): Promise<void> {
  const supa = getServiceClient();
  if (!supa || !userId) return;
  try {
    const mem = await loadMemory(userId);
    const accounts = Object.values(mem.accounts ?? {});
    if (!accounts.length) return;
    const segment = segmentOf(mem);
    const now = new Date().toISOString();

    const upserts: OutcomeRow[] = [];
    const deletes: string[] = [];
    for (const a of accounts) {
      const key = dedupeKey(userId, a.id);
      if (a.status === "won" || a.status === "dismissed") {
        const s = outcomeShape(a);
        upserts.push({
          dedupe_key: key, segment, fit_band: s.fitBand, facet_kinds: s.facetKinds,
          conviction_bucket: s.convictionBucket, shape_key: s.shapeKey,
          result: a.status === "won" ? "won" : "lost", updated_at: now,
        });
      } else {
        deletes.push(key); // was maybe won/dismissed before -> remove (no-op if absent)
      }
    }

    if (upserts.length) {
      const { error } = await supa.from(OUTCOMES_TABLE).upsert(upserts, { onConflict: "dedupe_key" });
      if (error) return; // table likely not migrated yet -> degrade silently
    }
    if (deletes.length) {
      await supa.from(OUTCOMES_TABLE).delete().in("dedupe_key", deletes.slice(0, 200));
    }
  } catch {
    // best-effort: never throw
  }
}

// ─── Aggregation + prediction ───────────────────────────────────────────────────

interface Tally { won: number; lost: number }
type Buckets = Record<string, Tally>;

function bump(buckets: Buckets, key: string, result: "won" | "lost") {
  const t = (buckets[key] ??= { won: 0, lost: 0 });
  if (result === "won") t.won++; else t.lost++;
}

// Scan the pool and pre-aggregate into nested buckets (most specific to global).
// Cached: the table is small and changes slowly. Empty/degraded -> {} (cold-start).
async function getConversionStats(): Promise<Buckets> {
  const supa = getServiceClient();
  if (!supa) return {};
  return withCache<Buckets>(cacheKey("conv-stats", "v1"), STATS_TTL, async () => {
    const { data, error } = await supa
      .from(OUTCOMES_TABLE)
      .select("segment, fit_band, shape_key, result")
      .limit(20_000);
    if (error || !data) return {};
    const buckets: Buckets = {};
    for (const r of data as { segment: string; fit_band: string; shape_key: string; result: "won" | "lost" }[]) {
      const result = r.result === "won" ? "won" : "lost";
      bump(buckets, `shapeseg:${r.segment}:${r.shape_key}`, result);
      bump(buckets, `shape:${r.shape_key}`, result);
      bump(buckets, `fitseg:${r.segment}:${r.fit_band}`, result);
      bump(buckets, `fit:${r.fit_band}`, result);
      bump(buckets, "global", result);
    }
    return buckets;
  }).catch(() => ({}));
}

export interface ConversionInput {
  segment?: string;
  fitBand?: string;             // strong | weak | none | unknown
  facetKinds?: string[];        // engagement | hiring | competitor | trigger | fit
  convictionBucket?: ConvictionBucket;
  conviction?: number;          // alternative to convictionBucket
}

export interface Prediction {
  likelihood: Likelihood;
  conversionRate: number | null; // smoothed rate from real outcomes, else null (heuristic)
  basedOnN: number;              // sample size behind the verdict
  source: "outcomes" | "heuristic";
  basis: string;                 // one honest sentence with the receipts
}

function bandFromRate(rate: number): Likelihood {
  if (rate >= 0.4) return "high";
  if (rate <= 0.15) return "low";
  return "medium";
}

// The cold-start prior: an honest heuristic from fit + conviction when outcome data is
// too thin to trust. Labelled as a heuristic, never dressed up as a measured rate.
function heuristicBand(fitBand: string, conviction: ConvictionBucket): Likelihood {
  if (fitBand === "none") return "low";
  if (fitBand === "strong") return conviction === "high" ? "high" : "medium";
  if (fitBand === "weak") return conviction === "high" ? "medium" : "low";
  return conviction === "high" ? "medium" : "low"; // unknown fit
}

/**
 * Predict how likely an account of this shape is to convert, from the cross-customer
 * pool. Matches the narrowest bucket with enough data, smooths so tiny samples never
 * read 0%/100%, and falls back to a labelled heuristic on cold-start. Always honest
 * about the sample size and what it matched on.
 */
export async function predictConversion(input: ConversionInput): Promise<Prediction> {
  const segment = (input.segment ?? "").toLowerCase().slice(0, 80);
  const fitBand = ["strong", "weak", "none"].includes(String(input.fitBand)) ? String(input.fitBand) : "unknown";
  const facetKinds = (input.facetKinds ?? []).map((k) => String(k).toLowerCase()).filter((k) => FACET_KINDS.has(k));
  const convictionBucket: ConvictionBucket = input.convictionBucket
    ?? (typeof input.conviction === "number" ? convictionBucketOf(input.conviction) : "mid");
  const shapeKey = shapeKeyOf(fitBand, facetKinds, convictionBucket);

  const buckets = await getConversionStats();

  // Narrowest-first: a precise match beats a broad one, but only when it has the sample.
  const candidates: { key: string; label: string }[] = [
    { key: `shapeseg:${segment}:${shapeKey}`, label: "this exact signal shape, in your segment" },
    { key: `shape:${shapeKey}`, label: "this exact signal shape" },
    { key: `fitseg:${segment}:${fitBand}`, label: `fit=${fitBand} in your segment` },
    { key: `fit:${fitBand}`, label: `fit=${fitBand}` },
    { key: "global", label: "all tracked accounts" },
  ];

  for (const c of candidates) {
    const t = buckets[c.key];
    if (!t) continue;
    const n = t.won + t.lost;
    if (n < PREDICT_THRESHOLD) continue;
    const rate = (t.won + 1) / (n + 2); // Laplace smoothing
    return {
      likelihood: bandFromRate(rate),
      conversionRate: Math.round(rate * 100) / 100,
      basedOnN: n,
      source: "outcomes",
      basis: `${t.won} of ${n} accounts matching ${c.label} converted across similar companies.`,
    };
  }

  // Cold-start: not enough pooled outcomes to trust a rate -> honest heuristic.
  const globalN = (buckets.global?.won ?? 0) + (buckets.global?.lost ?? 0);
  return {
    likelihood: heuristicBand(fitBand, convictionBucket),
    conversionRate: null,
    basedOnN: globalN,
    source: "heuristic",
    basis: `Not enough outcome data yet (N=${globalN}). Heuristic from fit=${fitBand}, conviction=${convictionBucket}.`,
  };
}

/** Convenience: predict directly from a stored account (used by the product surface). */
export async function predictForAccount(account: StoredAccount, segment: string): Promise<Prediction> {
  const s = outcomeShape(account);
  return predictConversion({ segment, fitBand: s.fitBand, facetKinds: s.facetKinds, convictionBucket: s.convictionBucket });
}

export { segmentOf };
