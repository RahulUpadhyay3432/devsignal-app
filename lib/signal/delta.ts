// Pure, deterministic structural diff between two ReadResults.
// No LLM, no side effects. Fully unit-testable.

import type { ReadResult } from "@/lib/read/types";

export interface ReadDelta {
  newCompanies: string[];       // company names new in next vs prev (by normalized name)
  starsDelta: number;
  forksDelta: number;
  contributorsDelta: number;
  newMentions: string[];        // URL-novel mentions (normalised URL not in prev) — for chips
  freshMentions: string[];      // newMentions ALSO dated strictly after the prev snapshot — drives isQuiet
  newAbsences: string[];        // a representative name per absence TYPE new in next
  resolvedAbsences: string[];   // a representative name per absence TYPE resolved since prev
  isQuiet: boolean;             // true when no TRUSTWORTHY signal moved (see below)
}

export interface ComputeDeltaOpts {
  // ISO time the `prev` ReadResult was captured (prev snapshot created_at, or the
  // baseline setAt on the first rescan). A mention only counts as genuinely fresh
  // if its own date is strictly after this. Absent → no mention can be fresh
  // (conservative: URL-novelty alone never flips the loud loop).
  sinceISO?: string;
}

function normName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Stable mention identity. Lowercase host, force https, drop fragment + trailing
// slash + common tracking params, so trivial URL variants don't read as "new".
function normUrl(url: string): string {
  try {
    const u = new URL(url.trim());
    u.protocol = "https:";
    u.hash = "";
    u.host = u.host.toLowerCase();
    const drop = /^(utm_|ref$|ref_|fbclid$|gclid$|mc_|igshid$|si$)/i;
    for (const k of [...u.searchParams.keys()]) if (drop.test(k)) u.searchParams.delete(k);
    let s = u.toString();
    s = s.replace(/\/$/, "");
    return s;
  } catch {
    return url.trim().replace(/\/$/, "");
  }
}

// Parse a mention's date string. Sources give either ISO (HN createdAt) or a
// human string ("May 8, 2025"); both parse via Date. Empty / "(none)" / garbage
// → null (no reliable timestamp → cannot be fresh).
function parseMentionDate(date: string | undefined): number | null {
  if (!date) return null;
  const t = Date.parse(date);
  return Number.isNaN(t) ? null : t;
}

// Absences are LLM free-text — the same gap gets reworded run to run ("No
// comparison PAGE with Debezium" vs "No comparison with Debezium"). Diffing the
// names produces phantom churn. We diff by the stable `type` enum instead
// (comparison/list/registry/channel) and surface one representative name per
// type that genuinely appeared or disappeared.
function diffAbsencesByType(
  prev: ReadResult["absences"],
  next: ReadResult["absences"],
): { newAbsences: string[]; resolvedAbsences: string[] } {
  const firstNameByType = (list: ReadResult["absences"]) => {
    const m = new Map<string, string>();
    for (const a of list) if (!m.has(a.type)) m.set(a.type, a.name);
    return m;
  };
  const prevByType = firstNameByType(prev);
  const nextByType = firstNameByType(next);

  const newAbsences: string[] = [];
  for (const [type, name] of nextByType) if (!prevByType.has(type)) newAbsences.push(name);

  const resolvedAbsences: string[] = [];
  for (const [type, name] of prevByType) if (!nextByType.has(type)) resolvedAbsences.push(name);

  return { newAbsences, resolvedAbsences };
}

export function computeDelta(prev: ReadResult, next: ReadResult, opts: ComputeDeltaOpts = {}): ReadDelta {
  const prevCompanySet = new Set(prev.stargazers.companies.map((c) => normName(c.name)));
  const newCompanies = next.stargazers.companies
    .filter((c) => !prevCompanySet.has(normName(c.name)))
    .map((c) => c.name);

  const starsDelta = next.stats.stars - prev.stats.stars;
  const forksDelta = next.stats.forks - prev.stats.forks;
  const contributorsDelta = next.stats.externalContributors - prev.stats.externalContributors;

  // Mention identity is the normalised URL. The synthesis LLM picks a different
  // marginal mention run to run from a stable raw pool (temp 0.4, cap 6), so the
  // URL set churns with zero real movement. newMentions captures URL-novelty (for
  // chips); freshMentions additionally requires a real timestamp AFTER the prev
  // snapshot — only a genuinely-published-since mention can flip the loud loop.
  const prevMentionUrls = new Set(prev.mentions.map((m) => normUrl(m.url)));
  const since = parseMentionDate(opts.sinceISO);
  const newMentions: string[] = [];
  const freshMentions: string[] = [];
  for (const m of next.mentions) {
    if (prevMentionUrls.has(normUrl(m.url))) continue;
    newMentions.push(m.url);
    const t = parseMentionDate(m.date);
    if (since !== null && t !== null && t > since) freshMentions.push(m.url);
  }

  const { newAbsences, resolvedAbsences } = diffAbsencesByType(prev.absences, next.absences);

  // isQuiet is driven ONLY by the deterministic, trustworthy signals: real new
  // stargazer companies, genuine star GROWTH, and FRESH (timestamped-after) new
  // mentions. URL-only mention novelty (LLM selection churn), forks churn, and
  // absence wording are NOT movement — they must never manufacture a "since last
  // time" moment or burn an LLM digest call.
  const isQuiet =
    newCompanies.length === 0 &&
    starsDelta <= 0 &&
    freshMentions.length === 0;

  return {
    newCompanies,
    starsDelta,
    forksDelta,
    contributorsDelta,
    newMentions,
    freshMentions,
    newAbsences,
    resolvedAbsences,
    isQuiet,
  };
}
