// Real, sourced GTM case studies — the product's deep knowledge base. Every entry
// is a verifiable public story with a source link; the chat/read CITE the source
// when they lean on one and never invent a case.
//
// The DATA lives in case-studies.json so it can be appended to (by hand, by the
// draft-case helper, or by the owner) without touching this file. This module is the
// typed loader. `challenge` is the primary fit (the 7 read enums); `tags` carry
// secondary challenges + space + motion words so the deterministic tag-match
// retriever works with no embedding key. Semantic retrieval ranks by meaning.

import type { ReadChallenge } from "@/lib/read/types";
import raw from "./case-studies.json";

// "oss-conversion" = an open-source / open-core project that converts adopters into
// paid or enterprise (GitLab, Confluent, HashiCorp). Distinct from consumer/self-serve
// "PLG" (Airtable, Duolingo): an enterprise OSS fork must retrieve the former, not the
// latter. That mismatch (an OSS fork getting an Airtable-PLG precedent) is the bug.
export type GtmMotion = "PLG" | "sales-led" | "community" | "content" | "oss-conversion";

// The key metric the play moved, so the tool can COMMENT on a user's own numbers
// against a real precedent + a stage benchmark. Every field optional (honest partial
// data): only fill a number that is in the source.
export interface CaseMetrics {
  northStar?: string;     // the one metric the play was aimed at (e.g. "activation rate", "weekly active teams")
  before?: string;        // the metric before the play (e.g. "8 databases", "~2% reply rate")
  after?: string;         // the metric after (e.g. "800 databases in 3 days", "8-15% reply rate")
  benchmark?: string;     // what "good" looks like at this stage/play (e.g. "seed OSS: 100+ GitHub stars/week is traction")
  others?: string[];      // other real numbers from the story (valuation, ARR, headcount, users)
}

// When the play ran, so advice is timeline-aware ("their play took ~6 months to show").
export interface CaseTimeline {
  gtmStarted?: string;    // when the company began serious GTM (e.g. "2020", "seed, 2021")
  campaignStarted?: string; // when THIS specific play began (e.g. "Aug 2020")
  duration?: string;      // how long to the result (e.g. "3 days", "~9 months", "ongoing since 2019")
}

export interface CaseStudy {
  id: string;
  company: string;
  space: string;          // the category they play in
  motion: GtmMotion;
  challenge: ReadChallenge;
  summary: string;        // one line: who they are
  play: string;           // what they actually DID (the transferable move)
  outcome: string;        // the verifiable result
  sourceUrl: string;
  tags: string[];
  stage?: string;         // company stage WHEN they ran the play (e.g. "seed", "series-b", "public")
  metrics?: CaseMetrics;  // the numbers the play moved + a stage benchmark
  timeline?: CaseTimeline; // when it ran + how long to results
}

// Load + dedupe by id (defensive — keeps the first occurrence). Any malformed entry
// missing a required field is dropped so a bad append can't break retrieval.
const seen = new Set<string>();
export const CASE_STUDIES: CaseStudy[] = (raw as CaseStudy[]).filter((c) => {
  if (!c || !c.id || !c.company || !c.challenge || !c.play || !c.sourceUrl) return false;
  if (seen.has(c.id)) return false;
  seen.add(c.id);
  return true;
});
