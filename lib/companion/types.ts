// Companion engine — types.
// v1: a company + a one-line signal in, one strategy card out, grounded in a
// real precedent from the case-study corpus (docs/DevSignal_Case_Studies.md).

export interface CompanionCard {
  /** The incoming signal, restated in one sharp line. */
  signal: string;
  /** Why this moment is a buying window — the insight. */
  window: string;
  /** The chosen case study: who ran it and how (2-3 sentences). */
  precedent: string;
  /** 3-4 concrete, sequenced steps (who to contact, the angle, the offer, the timing). */
  moves: string[];
  /** A short drafted first outreach message. */
  openingLine: string;
  /** The principle that makes this play work for this signal. */
  whyThisWorks: string;
}

export interface CompanionResult {
  /** false = no precedent genuinely fits, or the call failed (honest). */
  matched: boolean;
  /** Exact company name from the corpus; "" when unmatched. */
  precedentCompany: string;
  /** The card; null when unmatched or on LLM failure. */
  card: CompanionCard | null;
  /** Honest one-liner shown when unmatched / failed. */
  note: string;
}
