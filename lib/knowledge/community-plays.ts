// Community-building GTM plays — the knowledge base the Community Pulse `analyze`
// pass grounds its moves in. Every entry is a publicly-known, QUALITATIVE motion:
// no numbers, no metrics, no dates (that is DevSignal's honesty bar). The DATA lives
// in community-plays.json so it can be appended to without touching this file.
//
// This module is PURE — no server-only, no embeddings, no Supabase — so the local
// plain-node `tsx` analyze script can import it. Retrieval is deterministic:
// filter by motion_type (in the caller's priority order), soft-rank by a coarse
// stage match, cap k, backfill from the rest. Distinct from lib/knowledge/retrieve.ts
// (that one is server-only + semantic + ranks on the `challenge` enum, not motion_type).

import raw from "./community-plays.json";

export type CommunityMotion = "ritual" | "recognition" | "contribution_ramp" | "content" | "identity";

export interface CommunityPlay {
  id: string;
  company: string;
  motion_type: CommunityMotion;
  stage_when_done: string;   // coarse: "early" | "growth" | "mature" (a soft retrieval axis)
  what_they_did: string;
  why_it_worked: string;
  precondition: string;
  anti_pattern: string;
  qualitative_result: string;
}

const VALID_MOTIONS = new Set<string>(["ritual", "recognition", "contribution_ramp", "content", "identity"]);

// Load + dedupe by id (defensive, keeps the first). Any entry missing a required field
// or carrying an unknown motion_type is dropped so a bad append can't break retrieval.
const seen = new Set<string>();
export const COMMUNITY_PLAYS: CommunityPlay[] = (raw as CommunityPlay[]).filter((p) => {
  if (!p || !p.id || !p.company || !p.motion_type || !p.what_they_did) return false;
  if (!VALID_MOTIONS.has(p.motion_type)) return false;
  if (seen.has(p.id)) return false;
  seen.add(p.id);
  return true;
});

/**
 * Retrieve up to `k` community plays, deterministically.
 * - `motionType`: one or many motion types, IN PRIORITY ORDER (first = strongest signal).
 * - `stage`: a coarse stage word ("early" | "growth" | "mature"); a soft tiebreak only.
 * Plays whose motion_type matches come first (ranked by the caller's priority then stage),
 * then the rest backfill to reach `k`. No embeddings, no network.
 */
export function filterCommunityPlays(
  opts: { motionType?: string | string[]; stage?: string } = {},
  k = 3,
): CommunityPlay[] {
  const motions = opts.motionType
    ? (Array.isArray(opts.motionType) ? opts.motionType : [opts.motionType])
    : [];
  const stage = (opts.stage ?? "").toLowerCase().trim();

  const score = (p: CommunityPlay): number => {
    let s = 0;
    const idx = motions.indexOf(p.motion_type);
    if (idx >= 0) s += (motions.length - idx) * 10; // earlier in the priority list = higher
    if (stage && p.stage_when_done.toLowerCase().includes(stage)) s += 3;
    return s;
  };

  const ranked = [...COMMUNITY_PLAYS].sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));
  const chosen: CommunityPlay[] = [];
  // Prefer motion_type matches first (when motions were given), then backfill from the rest.
  for (const p of ranked) {
    if (motions.length === 0 || motions.includes(p.motion_type)) chosen.push(p);
    if (chosen.length >= k) break;
  }
  if (chosen.length < k) {
    for (const p of ranked) {
      if (!chosen.includes(p)) chosen.push(p);
      if (chosen.length >= k) break;
    }
  }
  return chosen.slice(0, k);
}
