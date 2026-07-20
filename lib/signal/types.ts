// Signal Scorer — memory layer types.
// The scorer surfaces prospect *accounts* from public signals, scores them, and
// (the differentiator) remembers everything per user across sessions.

import type { ReadResult, ReadChallenge, ReadEnrichment } from "@/lib/read/types";

export type AccountStatus = "new" | "pursued" | "contacted" | "dismissed" | "won";
// Statuses the user has taken some action on.
export const ACTIONED: AccountStatus[] = ["pursued", "contacted", "dismissed", "won"];
// Bucket rule (§5): only these hide from a repeat scan — work that's closed or
// parked. Pursued/contacted stay VISIBLE (your live pipeline) with a "Working" badge.
export const HIDDEN_STATUSES: AccountStatus[] = ["dismissed", "won"];

export type OutreachChannel = "email" | "linkedin" | "twitter" | "github" | "other";

// ─── ICP ──────────────────────────────────────────────────────────────────────

export interface ICP {
  description: string;
  keywords: string[];
  repo?: string;             // owner/name — drives the GitHub-engagement source
  role?: string[];           // target hiring roles — gate/boost the hiring match
  competitorRepos?: string[];// competitor repos (owner/name) — scanned alongside the user's
  updatedAt: string;
}

// ─── Accounts ─────────────────────────────────────────────────────────────────

// A signal family — what the score and the "won" tally are tracked against.
// "engagement" = direct engagement with your repo (a star/fork), the highest-
// intent signal; it raises the score floor for those accounts.
export type SignalFamily = "hiring" | "keyword" | "remote" | "senior" | "engagement" | "role" | "fit";

// The signal kinds that drive tiering + triangulation (spec §2): direct engagement
// (warm) vs. outbound hiring intent (new) vs. a public trigger event scraped from
// the open web (funding/launch/migration) that folds into the compound stack.
export type SignalKind = "engagement" | "hiring" | "trigger" | "fit";
export type AccountTier = "warm" | "new";

// A public, time-stamped trigger scraped from the open web (a funding round, a
// product launch, a migration off a competitor). Stored AS evidence (kind
// "trigger") on the account so it folds into the compound signal stack + the feed.
// Real-or-absent: only created on a genuine, collision-guarded hit, never fabricated.
export interface Trigger {
  type: "funding" | "launch" | "migration";
  detail: string;   // human one-liner, e.g. "Raised Series B (Mar 2025)"
  at?: string;      // ISO timestamp when datable
  url?: string;
  source: string;   // provenance, e.g. "serper" | "funding-resolver"
}

// One piece of evidence that a company is a prospect, from a single source.
// Multiple pieces accumulate on one account — the binding model (spec §2): the
// account is the spine, each source contributes labeled evidence onto it.
export interface Evidence {
  source: string;          // "github-stars" | "github-forks" | "hn-hiring"
  kind: SignalKind;        // engagement (warm) | hiring (outbound)
  label: string;           // short chip label: "starred", "forked", "hiring"
  detail: string;          // "@octocat (Mona)" or a role line
  url?: string;
  postingId: string;       // source item id — a change means fresh activity
  matchedKeywords: string[];
  at?: string;             // ISO time of the signal, when known
}

export interface DiscoveredAccount {
  id: string;           // canonical company id (companyId) — dedupes across sources + scans
  name: string;
  role?: string;
  remote: boolean;
  url?: string;
  source: string;       // primary/strongest source (engagement wins) — for provenance
  tier: AccountTier;    // warm = has engagement evidence; new = outbound only
  evidence: Evidence[]; // the full trail across sources (the "why")
  postingId: string;    // source item id — a change means a *new* posting
  summary: string;
  text: string;         // full posting text (matching + drift detection)
  signals: string[];    // raw tags: "hiring", "remote", "senior-role", "kw:kafka"
  families: SignalFamily[];
  matchedKeywords: string[];
  lookalikeOf?: string; // set when this company matches a served-customer sector ("PhysicsWallah (edtech)")
  // FIT layer (does this company actually NEED the product). Graded by qualifyFit and
  // baked into `score` via fitFactor, so a no-fit engager drops out of the Act-now band.
  signalScore?: number;   // the raw signal score before the fit multiplier (so fit can be re-applied)
  fitBand?: FitBand;
  fitReasons?: string[];
  fitAt?: string;
}

// How well a company NEEDS the product, independent of any engagement signal.
export type FitBand = "strong" | "weak" | "none";

// ─── The weighted ICP rubric (the explicit, scoreable fit definition) ───────────
// The free-text IcpProfile says who the buyer IS; the rubric says what to SCORE them
// on. Derived per user/product (never hardcoded to one vertical): an entity-resolution
// tool derives dimensions like system fragmentation / data residency / entity type /
// technical precondition, a different dev-tool derives its own.

export interface IcpDimension {
  id: string;      // stable slug, e.g. "fragmentation"
  label: string;   // "System fragmentation"
  weight: number;  // relative importance, 1-5
  max: number;     // top score for this dimension, 1-5
  detect: string;  // what public evidence proves it (fed to the grader)
}

export interface IcpRubric {
  dimensions: IcpDimension[];
  v: number;         // derivation version; a stale/missing v triggers a re-derive
  updatedAt: string;
}

// One dimension that actually fired for a company, with its grounded reason. These
// replace the boilerplate fit sentence: the read cites WHICH dimensions fired and why.
export interface FiredDimension {
  id: string;
  label: string;
  score: number;   // 0..max
  why: string;     // one line, grounded in the evidence
}

export interface ScoredAccount extends DiscoveredAccount {
  score: number; // 0–100 (already fit-adjusted once applyFit has run)
}

export interface StoredAccount {
  id: string;
  name: string;
  url?: string;
  role?: string;
  summary: string;
  source: string;
  tier: AccountTier;
  evidence: Evidence[];
  status: AccountStatus;
  score: number;
  prevScore?: number;
  signals: string[];
  families: SignalFamily[];
  matchedKeywords: string[];
  postingId: string;
  prevPostingId?: string;
  firstSeenAt: string;
  lastSeenAt: string;
  statusAt?: string;
  invalid?: boolean;        // hidden by the validation sweep (not a real/fitting company)
  invalidReason?: string;   // why the verifier rejected it (e.g. "open-source project, not a company")
  lookalikeOf?: string;     // matches a served-customer sector ("PhysicsWallah (edtech)") — outbound lens
  // The two ORTHOGONAL axes. `score` is the raw signal (how warm/recent their activity
  // is); `fitScore` is how ideal they are, independent of any activity. They are never
  // multiplied together: the tier label comes from the quadrant (see tierFor in scoring).
  signalScore?: number;         // raw signal score (mirrors `score`; kept for older readers)
  fitScore?: number | null;     // 0-100 weighted rubric score. null = genuinely unknown, never penalized
  fitDimensions?: FiredDimension[]; // WHICH rubric dimensions fired, and why
  fitBand?: FitBand;        // display band DERIVED from fitScore; absent when unknown
  fitReasons?: string[];    // why they fit (or do not) — derived from fitDimensions
  fitAt?: string;           // when fit was last graded
  companyType?: string;     // freeform "what kind of company" from the fit grade
  dataIntensity?: string;   // "high" | "medium" | "low" | "unknown" from the fit grade
}

// ─── Outreach ─────────────────────────────────────────────────────────────────

export interface Outreach {
  id: string;
  accountId: string;
  accountName: string;
  channel: OutreachChannel;
  outcome?: string;
  at: string;
}

// ─── Enrichment context (optional — never a gate) ───────────────────────────────

export interface EnrichmentContext {
  gtmProcess: string;      // current GTM motion / main lead sources
  positioning: string;     // how they describe their product + voice
  pastedContext: string;   // optional dump (deck, post, doc as text)
  updatedAt: string;
}

// ─── Deep context + learning layer (notes, metrics, learnings) ──────────────────
// All optional, never a gate. Injected into the chat + the read so the product
// reasons from the user's real situation, not just public signals.

// One-time qualitative GTM context the user fills in ("what's worked / what hasn't").
export interface GtmPlaybook {
  worked: string;          // what has driven results so far
  notWorked: string;       // what they tried that flopped
  motion: string;          // their GTM motion (PLG, sales-led, community, content...)
  goal?: string;           // their goal this quarter (from the intake "sharpen your read")
  challenges?: string[];   // the challenge(s) the founder says they're facing
  updatedAt: string;
}

// Manually imported metrics (integrations skipped for now). Common GTM/SaaS set
// plus add-your-own rows. Numbers are user-reported, never fabricated.
export interface UserMetrics {
  signups?: number;
  activationPct?: number;
  wauMau?: number;         // stickiness ratio (WAU/MAU), 0–1 or a percentage as given
  mrr?: number;
  conversionPct?: number;
  churnPct?: number;
  custom: { label: string; value: string }[];
  updatedAt: string;
}

// Durable things the product has learned about this user, distilled from the
// one-time notes, ongoing chat, and per-answer feedback. Injected into the chat
// so it stays consistent across sessions. Capped + deduped.
export interface UserLearnings {
  items: { text: string; source: "notes" | "chat" | "feedback"; at: string }[];
  updatedAt: string;
}

// The user's OWN funding stage + rough timeline, so advice fits their stage (a seed
// startup should not get a Series E playbook). Auto-resolved from public data
// (right-or-absent), but a user correction always wins. Bootstrapped = no stage.
export interface UserFunding {
  series?: string;   // "Pre-seed" | "Seed" | "Series A".. (absent when unknown)
  when?: string;     // best-effort timeline, e.g. "2025" or "Mar 2025" (absent when unknown)
  source: "auto" | "user";
  updatedAt: string;
}

// Integration config. Slack is the one LIVE integration (an incoming webhook the
// daily rescan posts new signals to); `requested` records which not-yet-built
// integrations the user asked for (validation, so we build the right one next).
// Lives in the RLS-sealed sigmem doc, so the webhook URL is never exposed cross-user.
export interface IntegrationsConfig {
  slackWebhookUrl?: string;
  slackEnabled?: boolean;
  requested?: string[]; // e.g. ["hubspot", "posthog", "gmail"]
  updatedAt: string;
}

// ─── GTM scorecard summary (the public front door, reduced to a Home panel) ──────
// A grounded reduction of the full scorecard report so Home's GTM Health card can
// render without re-running the heavy scan. Persisted on the account; the full
// scorecard lives in the report system (reportId links back to it).

export interface ScorecardSubScore {
  label: string;   // "GitHub" | "Community" | "Content" | "Packages" | "Search"
  score: number;   // 0–100
}

export interface ScorecardSummary {
  repo: string;                    // owner/name the scorecard ran on
  score: number;                   // 0–100 overall
  grade: string;                   // "A" | "B" | "C" | "D" | "F"
  headline: string;                // one-sentence diagnosis
  subScores: ScorecardSubScore[];  // the radar axes, reduced to label+score
  biggestGap: string;              // the lowest sub-score's label (the move)
  reportId?: string;               // links back to the full report, when persisted
  updatedAt: string;
}

// ─── Frontdoor read baseline ─────────────────────────────────────────────────────
// Persisted when a user signs in after running the frontdoor read. Drives the
// day-zero cockpit composition until the user runs their first real scan.

export interface ReadBaseline {
  readResult: ReadResult;
  challenges: ReadChallenge[];
  enrichment: ReadEnrichment;
  setAt: string; // ISO timestamp
}

// ─── Read rescan delta (persisted on the account after each rescan) ──────────────

export interface PersistedDelta {
  // Structural diff fields (mirrors ReadDelta from lib/signal/delta.ts)
  newCompanies: string[];
  starsDelta: number;
  forksDelta: number;
  contributorsDelta: number;
  newMentions: string[];            // URL-novel mentions — for chips (only shown when loud)
  freshMentions: string[];          // mentions dated after the prev snapshot — drove isQuiet
  newAbsences: string[];
  resolvedAbsences: string[];
  isQuiet: boolean;
  // Public triggers the rescan newly scraped on tracked accounts (funding/launch/
  // migration) since the prior snapshot. Drives the "new data came in" nudge and can
  // flip a quiet read loud (a real, high-value event). Absent on older deltas.
  newTriggers?: { account: string; type: string; detail: string }[];
  // Rescan metadata
  snapshotAt: string;               // ISO timestamp of the rescan that produced this delta
  digestSentence: string | null;    // one-sentence LLM summary, or null when quiet
  firstMove: string;                // refreshed firstMove from the new read
}

// ─── Social listening + buyer contacts (from the agent-reach worker bridge) ─────

export type SocialSource = "Twitter" | "Reddit" | "LinkedIn";

// A social-listening mention ingested from the worker (agent-reach reads Twitter /
// Reddit on a box with the cookies, the app stays serverless). Pointer-only: the real
// public title/first-line + permalink + date + author, never a reproduced body, so it
// mirrors CommunityThread and renders through the existing CompetitorSignals UI.
export interface SocialMention {
  kind: "competitor" | "category"; // a competitor was named, or a category phrase matched
  title: string;        // the real public post title / first line (a pointer, not the full body)
  source: SocialSource;
  url: string;          // the post permalink (where you go to read or reply)
  at: string;           // ISO date — required; undated items are dropped at ingest
  author?: string;      // the poster's handle
  competitor?: string;  // the competitor named (competitor kind)
  companyId?: string;   // set only on a confident handle -> company match
  ingestedAt: string;   // when the worker sent it (for capping / freshness)
}

// A confirmed buyer contact for an account, enriched by the worker via LinkedIn. Stored
// ONLY when name AND company were confirmed against the account (real-or-absent), which
// is the confirmed-profile exception to the old "no LinkedIn link" rule.
export interface BuyerContact {
  name: string;
  title?: string;        // their role
  company?: string;
  linkedinUrl?: string;
  handle?: string;       // the GitHub handle we matched on, when known
  confirmedAt: string;
}

// ─── Per-user memory document ───────────────────────────────────────────────────

export interface SignalMemory {
  userId: string;
  icp: ICP | null;
  icpHistory: { description: string; keywords: string[]; at: string }[];
  accounts: Record<string, StoredAccount>;
  outreach: Outreach[];
  // Count of each signal family among the user's "won" accounts — the input to
  // adaptive scoring.
  wonSignalTally: Partial<Record<SignalFamily, number>>;
  scanCount: number;
  lastScanAt: string | null;
  lastSourceId: string | null;
  // The continuity digest from the most recent scan, replayed on Home's "Since
  // last time" so the cockpit can lead with the real delta without re-scanning.
  lastDigest?: string | null;
  enrichment?: EnrichmentContext;
  // The user's GTM scorecard, folded in from the public front door (spec §9.1).
  scorecard?: ScorecardSummary;
  // The frontdoor read baseline, set on first sign-in after running a read.
  // Drives the day-zero cockpit until the first real scan completes.
  baseline?: ReadBaseline;
  // The latest rescan delta, persisted so Home can show "Since last time" without
  // querying the snapshots table on every load.
  lastDelta?: PersistedDelta;
  // Deep context + learning layer (all optional, injected into chat + reads).
  playbook?: GtmPlaybook;   // one-time "what's worked / what hasn't" + motion
  metrics?: UserMetrics;    // manually imported GTM/SaaS metrics
  learnings?: UserLearnings;// distilled durable learnings (notes + chat + feedback)
  funding?: UserFunding;    // the user's own stage + timeline (auto-resolved, user-correctable)
  integrations?: IntegrationsConfig; // Slack alerts (live) + requested integrations
  // Mined from the user's OWN website (lib/read/site-intel), validated. Customers are
  // companies they have already won (the seed for outbound lookalikes); sitePositioning
  // is their own vs-competitor framing (grounds the positioning feature + reads).
  customers?: { name: string; note?: string }[];
  sitePositioning?: string;
  // The "smart ICP" derived from the product (lib/companion/icp-profile), powering
  // product-derived outbound + the validator's fit judgment. Derived, never hardcoded.
  icpProfile?: IcpProfile;
  // The weighted, per-dimension fit rubric derived from the product (lib/companion/
  // icp-rubric). Turns "does this company need it" from one vague LLM judgement into an
  // explicit scored sum whose fired dimensions become the read's reasoning.
  icpRubric?: IcpRubric;
  // Durable lookalike labels: companyId -> "Customer (sector)". Accumulated across
  // scans so an account that earned a "Like {customer}" tag on one scan keeps it even
  // when a later (rate-limited) scan re-finds it as a plain fit. Never wiped.
  lookalikeMap?: Record<string, string>;
  // Social-listening mentions (Twitter / Reddit / LinkedIn) ingested from the worker
  // bridge. Pointer-only, capped, newest-first. Surfaced in the CompetitorSignals tab.
  social?: SocialMention[];
  // Confirmed buyer contacts per account (companyId -> contact), enriched via LinkedIn
  // by the worker. Only stored on a confirmed name+company match (real-or-absent).
  contacts?: Record<string, BuyerContact>;
}

// Structured ideal-customer profile derived from the user's OWN product. Drives the
// outbound search seeds + gives the validator a real definition of "fit".
export interface IcpProfile {
  whoFor: string;
  buyer: string;
  techStack: string[];
  useCases: string[];
  competitors: string[];
  painPoints: string[];
  searchSeeds: string[];   // web queries that surface real fit companies
  updatedAt: string;
  v?: number;              // derivation version; a stale/missing v triggers a re-derive
}

// ─── Scan result (what the API returns to the workspace) ────────────────────────

export interface ScanResult {
  pass: number;                  // scanCount after this scan (1 = stateless first pass)
  remembering: boolean;          // pass >= 2 — the memory shows
  // accounts to show (actioned ones removed). benchmarkTop = "top X%" band vs all
  // accounts ever scanned, or null when there isn't enough data yet.
  accounts: (StoredAccount & { isNew: boolean; benchmarkTop: number | null })[];
  hiddenCount: number;
  hiddenNote: string | null;     // "Hiding 12 you've already actioned."
  digest: string | null;         // continuity digest — leads a repeat scan
  adaptiveNote: string | null;   // "Boosted hiring-signal weight."
  driftNote: string | null;      // ICP drift nudge
  benchmark: { n: number; enough: boolean }; // dataset size + whether percentiles are shown
  benchmarkNote: string | null;  // "This batch scored higher than your typical scan."
  totalDiscovered: number;
  newCount: number;
  sourceLabel: string;
  icp: ICP | null;
}

// ─── Pluggable signal source ────────────────────────────────────────────────────
// A new connector becomes one more implementation of this interface later.

export interface SignalSource {
  id: string;
  label: string;
  discover(icp: ICP): Promise<{ accounts: DiscoveredAccount[]; sourceLabel: string; sourceId: string }>;
}

// ─── Focus tab — "What's the one move this week?" ───────────────────────────────
// Recommendations are generated over EXISTING data only (scored accounts +
// memory). Every rec is grounded in a real account (spec §5).

export type FocusKind = "reach-out" | "follow-up";  // untouched high-intent vs. stalled
export type ImpactEffort = "low" | "medium" | "high";

export interface FocusRecommendation {
  accountId: string;       // matches a real StoredAccount.id
  accountName: string;
  kind: FocusKind;
  action: string;          // imperative move, e.g. "Reach out to Acme"
  rationale: string;       // one line tied to the account's evidence
  task: string;            // Copy-as-task text
  impact: ImpactEffort;
  effort: ImpactEffort;
  score: number;
  tier: AccountTier;
  evidence: Evidence[];    // real evidence, for chips
}

// Baseline-grounded move for accounts that have a read baseline but no scan
// history yet. Mirrors what Home's day-zero composition shows — one source of
// truth for the move (lastDelta-refreshed firstMove when a rescan has run).
export interface BaselineFocusMove {
  repo: string;            // display name
  repoFullName: string;
  firstMove: string;       // same value Home shows: lastDelta?.firstMove ?? baseline firstMove
  companies: { name: string; count: number }[]; // warm starting set from stargazers
  resolved: number;        // honest coverage: of `sampled` recent stargazers,
  sampled: number;         // `resolved` list a company
}

export interface FocusResult {
  enough: boolean;                      // false → thin-data state, no invented recs
  recommendations: FocusRecommendation[]; // ranked; [0] is the single top move
  note: string | null;                  // optional nudge (e.g. "add your repo")
  thinReason: string | null;            // shown when !enough
  nextStep: string | null;              // the concrete next step when !enough
  baselineMove?: BaselineFocusMove | null; // set when !enough but a baseline exists
  generatedAt: string;
}
