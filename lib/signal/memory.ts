// Per-user memory layer — the differentiator. Persisted in Supabase so the
// scorer remembers across sessions: every account ever surfaced, the status the
// user set, outreach logged, and which signals preceded their wins.
//
// Storage note: persisted as a per-user JSON document in the existing
// `devsignal_cache` table (key `sigmem:<userId>`, never-expiring) because table
// DDL can't be run from the app's service-role connection. A dedicated
// `signal_memory` table (see supabase/migrations) is a drop-in upgrade — only
// loadDoc/saveDoc below change.

import { getServiceClient, CACHE_TABLE, isSupabaseConfigured } from "@/lib/supabase";
import { significantTokens } from "./util";
import { buildDist, topPercent, batchNote } from "./benchmark";
import type {
  SignalMemory, StoredAccount, ScoredAccount, ScanResult, ICP,
  AccountStatus, OutreachChannel, SignalFamily,
} from "./types";
import { HIDDEN_STATUSES } from "./types";

const NEVER = "2999-01-01T00:00:00.000Z";
const local = new Map<string, SignalMemory>(); // fallback when Supabase isn't configured

function empty(userId: string): SignalMemory {
  return {
    userId, icp: null, icpHistory: [], accounts: {}, outreach: [],
    wonSignalTally: {}, scanCount: 0, lastScanAt: null, lastSourceId: null,
  };
}

// ─── Persistence ────────────────────────────────────────────────────────────

// Optimistic concurrency: the per-user doc carries a `version` column. Guarded
// writes only commit if the version still matches what they loaded; on a clash
// they re-load and re-apply, so concurrent writers (e.g. the daily cron rescan
// while the user acts) can't silently lose each other's updates. If the column
// is missing (migration not run), everything degrades to plain last-write-wins,
// exactly the prior behaviour. `versioning` is detected once per instance.
let versioning: boolean | null = null;
const key = (userId: string) => `sigmem:${userId}`;

async function loadDoc(userId: string): Promise<{ mem: SignalMemory; version: number }> {
  const supa = getServiceClient();
  if (!supa) return { mem: local.get(userId) ?? empty(userId), version: 0 };
  if (versioning !== false) {
    const { data, error } = await supa.from(CACHE_TABLE).select("response_data, version").eq("cache_key", key(userId)).maybeSingle();
    if (!error) {
      versioning = true;
      return { mem: (data?.response_data as SignalMemory) ?? empty(userId), version: Number(data?.version ?? 0) };
    }
    versioning = false; // column likely absent -> degrade
  }
  const { data } = await supa.from(CACHE_TABLE).select("response_data").eq("cache_key", key(userId)).maybeSingle();
  return { mem: (data?.response_data as SignalMemory) ?? empty(userId), version: 0 };
}

export async function loadMemory(userId: string): Promise<SignalMemory> {
  return (await loadDoc(userId)).mem;
}

// Plain last-write-wins save. Used for the no-Supabase/local path, dev reset, and
// the give-up path. When versioning is on it still bumps the version so guarded
// writers notice the doc moved.
export async function saveMemory(mem: SignalMemory): Promise<void> {
  local.set(mem.userId, mem);
  if (!isSupabaseConfigured()) return;
  const supa = getServiceClient();
  if (!supa) return;
  try {
    const row: Record<string, unknown> = {
      cache_key: key(mem.userId),
      provider: "signal-memory",
      response_data: mem as unknown as Record<string, unknown>,
      created_at: new Date().toISOString(),
      expires_at: NEVER,
    };
    if (versioning) {
      const { data } = await supa.from(CACHE_TABLE).select("version").eq("cache_key", key(mem.userId)).maybeSingle();
      row.version = Number(data?.version ?? 0) + 1;
    }
    await supa.from(CACHE_TABLE).upsert(row, { onConflict: "cache_key" });
  } catch { /* a failed write just means this change isn't remembered */ }
}

// Conditional save: commits only if `version` still equals `expected`. Returns
// true on commit (or safe degrade), false on a version conflict (caller retries).
async function saveGuarded(mem: SignalMemory, expected: number): Promise<boolean> {
  const supa = getServiceClient();
  if (!supa) { local.set(mem.userId, mem); return true; }
  if (versioning === false) { await saveMemory(mem); return true; }
  const k = key(mem.userId);
  const now = new Date().toISOString();
  const resp = mem as unknown as Record<string, unknown>;
  const upd = await supa.from(CACHE_TABLE).update({ response_data: resp, version: expected + 1, created_at: now }).eq("cache_key", k).eq("version", expected).select("cache_key");
  if (upd.error) { versioning = false; await saveMemory(mem); return true; } // degrade rather than lose the write
  if (upd.data && upd.data.length > 0) { local.set(mem.userId, mem); return true; }
  // No row matched: either the row doesn't exist yet (new user) or a version clash.
  const ins = await supa.from(CACHE_TABLE).insert({ cache_key: k, provider: "signal-memory", response_data: resp, version: expected + 1, created_at: now, expires_at: NEVER });
  if (!ins.error) { local.set(mem.userId, mem); return true; }
  return false; // row exists at a newer version -> conflict
}

// The safe way to mutate memory under concurrency: load -> mutate -> guarded save,
// retrying on a version clash. Always writes (never blocks); the worst case is
// last-write-wins, no worse than before. `mutate` must be safe to re-run on fresh
// state (all our mutators operate on the passed mem and are deterministic).
export async function mutateMemory<T>(userId: string, mutate: (mem: SignalMemory) => T): Promise<T> {
  const supa = getServiceClient();
  if (!supa) { const mem = local.get(userId) ?? empty(userId); const r = mutate(mem); local.set(userId, mem); return r; }
  for (let attempt = 0; attempt < 5; attempt++) {
    const { mem, version } = await loadDoc(userId);
    const r = mutate(mem);
    if (await saveGuarded(mem, version)) return r;
    await new Promise((res) => setTimeout(res, 25 * (attempt + 1) + Math.floor(Math.random() * 25)));
  }
  // Contention budget exhausted: last-write-wins so the action is never dropped.
  const fresh = await loadMemory(userId);
  const r = mutate(fresh);
  await saveMemory(fresh);
  return r;
}

// ─── ICP ────────────────────────────────────────────────────────────────────

export function applyICP(mem: SignalMemory, icp: { description: string; keywords: string[]; repo?: string; role?: string[]; competitorRepos?: string[] }): void {
  const repo = (icp.repo ?? "").trim() || undefined;
  const role = (icp.role ?? []).map((r) => r.trim()).filter(Boolean);
  const competitorRepos = (icp.competitorRepos ?? []).map((r) => r.trim()).filter(Boolean);
  const next: ICP = {
    description: icp.description.trim(), keywords: dedupeKw(icp.keywords), repo,
    role: role.length ? Array.from(new Set(role)) : undefined,
    competitorRepos: competitorRepos.length ? Array.from(new Set(competitorRepos)) : undefined,
    updatedAt: new Date().toISOString(),
  };
  const changed = !mem.icp
    || mem.icp.description !== next.description
    || mem.icp.keywords.join("|") !== next.keywords.join("|")
    || (mem.icp.repo ?? "") !== (next.repo ?? "")
    || (mem.icp.role ?? []).join("|") !== (next.role ?? []).join("|")
    || (mem.icp.competitorRepos ?? []).join("|") !== (next.competitorRepos ?? []).join("|");
  if (changed) {
    mem.icp = next;
    mem.icpHistory.push({ description: next.description, keywords: next.keywords, at: next.updatedAt });
  } else if (mem.icp) {
    mem.icp.repo = next.repo; // keep repo current even if nothing else changed
  }
}

// ─── Learnings (the learning loop: notes + chat + feedback) ─────────────────────
// Durable, deduped, capped facts about the user. Newest first, cap 40.
const normLearning = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function addLearnings(mem: SignalMemory, texts: string[], source: "notes" | "chat" | "feedback"): void {
  const clean = texts.map((t) => t.trim()).filter((t) => t.length > 3);
  if (!clean.length) return;
  const existing = mem.learnings?.items ?? [];
  const seen = new Set(existing.map((i) => normLearning(i.text)));
  const now = new Date().toISOString();
  const additions = clean.filter((t) => !seen.has(normLearning(t))).map((text) => ({ text, source, at: now }));
  if (!additions.length) return;
  mem.learnings = { items: [...additions, ...existing].slice(0, 40), updatedAt: now };
}

export function removeLearning(mem: SignalMemory, text: string): void {
  if (!mem.learnings) return;
  mem.learnings.items = mem.learnings.items.filter((i) => normLearning(i.text) !== normLearning(text));
  mem.learnings.updatedAt = new Date().toISOString();
}

function dedupeKw(kw: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of kw.map((s) => s.trim()).filter(Boolean)) {
    const low = k.toLowerCase();
    if (!seen.has(low)) { seen.add(low); out.push(k); }
  }
  return out;
}

// ─── Record a scan + build the result (dedup, digest, drift) ──────────────────

export function recordScan(
  mem: SignalMemory,
  scored: ScoredAccount[],
  sourceLabel: string,
  sourceId: string,
  adaptiveNote: string | null,
): ScanResult {
  const now = new Date().toISOString();
  const discoveredIds = new Set(scored.map((s) => s.id));

  // Upsert each discovered account, preserving any status the user set.
  for (const s of scored) {
    const existing = mem.accounts[s.id];
    if (existing) {
      existing.prevScore = existing.score;
      existing.score = s.score;
      existing.prevPostingId = existing.postingId;
      existing.postingId = s.postingId;
      existing.lastSeenAt = now;
      existing.summary = s.summary;
      existing.role = s.role ?? existing.role;
      existing.url = s.url ?? existing.url;
      existing.source = s.source; // refresh provenance (which source surfaced it this scan)
      existing.tier = s.tier;
      existing.evidence = s.evidence;
      existing.signals = s.signals;
      existing.families = s.families;
      existing.matchedKeywords = s.matchedKeywords;
      if (s.lookalikeOf) existing.lookalikeOf = s.lookalikeOf;
      existing.signalScore = s.score; // the raw signal score; the fit sweep re-multiplies it
    } else {
      mem.accounts[s.id] = {
        id: s.id, name: s.name, url: s.url, role: s.role, summary: s.summary,
        source: s.source, tier: s.tier, evidence: s.evidence, status: "new", score: s.score,
        signals: s.signals, families: s.families, matchedKeywords: s.matchedKeywords,
        postingId: s.postingId, firstSeenAt: now, lastSeenAt: now,
        lookalikeOf: s.lookalikeOf,
        signalScore: s.score,
      };
    }
  }

  const wasFirstScan = mem.scanCount === 0;
  mem.scanCount += 1;
  mem.lastScanAt = now;
  mem.lastSourceId = sourceId;

  // Benchmark distribution over every account ever scored (deduped set).
  const dist = buildDist(Object.values(mem.accounts).map((a) => Math.round(a.score)));

  // Bucket rule (§5): only closed work hides (dismissed/won). Pursued/contacted
  // stay visible as the live pipeline — they're flagged "Working" on their card.
  const discoveredStored = scored.map((s) => mem.accounts[s.id]);
  const visible = discoveredStored.filter((a) => !HIDDEN_STATUSES.includes(a.status));
  const hiddenCount = discoveredStored.length - visible.length;

  const accounts = visible
    .map((a) => ({ ...a, isNew: a.firstSeenAt === now, benchmarkTop: topPercent(dist, Math.round(a.score)) }))
    .sort((x, y) => y.score - x.score);
  const newCount = accounts.filter((a) => a.isNew).length;

  const remembering = mem.scanCount >= 2;
  const digest = remembering ? continuityDigest(mem, discoveredIds) : null;
  // Persist the latest digest so Home can replay the real delta on its next load
  // without forcing a re-scan (spec §5 — Home leads with "Since last time").
  mem.lastDigest = digest;

  return {
    pass: mem.scanCount,
    remembering,
    accounts,
    hiddenCount,
    hiddenNote: hiddenCount > 0 ? `Hiding ${hiddenCount} you've dismissed or won.` : null,
    digest,
    adaptiveNote: remembering ? adaptiveNote : null,
    driftNote: remembering ? icpDrift(mem) : null,
    benchmark: { n: dist.n, enough: dist.enough },
    benchmarkNote: remembering ? batchNote(dist, scored.map((s) => s.score)) : null,
    totalDiscovered: scored.length,
    newCount: wasFirstScan ? scored.length : newCount,
    sourceLabel,
    icp: mem.icp,
  };
}

// Add only genuinely-new discovered accounts (skip any id already tracked). Mirrors
// recordScan's new-account branch but does NOT bump scanCount, set lastDigest, or touch
// existing accounts. Used by the rescan's continuous-discovery refresh so outbound can
// repopulate without a manual scan and without disturbing the read delta. Returns count added.
export function addNewAccounts(mem: SignalMemory, scored: ScoredAccount[]): number {
  const now = new Date().toISOString();
  let added = 0;
  for (const s of scored) {
    if (mem.accounts[s.id]) continue;
    mem.accounts[s.id] = {
      id: s.id, name: s.name, url: s.url, role: s.role, summary: s.summary,
      source: s.source, tier: s.tier, evidence: s.evidence, status: "new", score: s.score,
      signals: s.signals, families: s.families, matchedKeywords: s.matchedKeywords,
      postingId: s.postingId, firstSeenAt: now, lastSeenAt: now,
      lookalikeOf: s.lookalikeOf,
    };
    added++;
  }
  return added;
}

// Re-apply the durable lookalike labels to every tracked account. Idempotent: sets
// a.lookalikeOf from mem.lookalikeMap (companyId -> "Customer (sector)") and tags the
// "lookalike" signal, so a label earned on one scan survives a later re-discovery as a
// plain ICP fit. Safe to call after any scan / rescan that touched mem.accounts.
export function applyLookalikeLabels(mem: SignalMemory): void {
  const map = mem.lookalikeMap;
  if (!map) return;
  for (const [id, label] of Object.entries(map)) {
    const a = mem.accounts[id];
    if (!a || !label) continue;
    a.lookalikeOf = label;
    if (!a.signals.includes("lookalike")) a.signals = [...a.signals, "lookalike"];
  }
}

// Lead a repeat scan with what changed for the accounts the user is working —
// anything they've pursued or contacted (the live pipeline; won/dismissed are done).
// Wording is source-aware: repo engagers are "engaging", HN companies are "hiring".
function continuityDigest(mem: SignalMemory, discoveredIds: Set<string>): string | null {
  const tracked = Object.values(mem.accounts).filter((a) => a.status === "pursued" || a.status === "contacted");
  if (tracked.length === 0) return null;

  const word = tracked.length === 1 ? "account" : "accounts";
  const stillActive = tracked.filter((a) => discoveredIds.has(a.id) && a.lastSeenAt === mem.lastScanAt);
  const newRoles = stillActive.filter((a) => a.prevPostingId && a.postingId !== a.prevPostingId);

  if (newRoles.length > 0) {
    return `${newRoles.length} of the ${word} you're working ${freshPhrase(newRoles)} since your last scan.`;
  }
  if (stillActive.length > 0) {
    return `${stillActive.length} of the ${tracked.length} ${word} you're working ${stillActive.length === 1 ? "is" : "are"} ${activePhrase(stillActive)}.`;
  }
  return `None of the ${tracked.length} ${word} you're working resurfaced this scan — worth a nudge.`;
}

// An account is "engaging" when it came from a direct-engagement source (repo
// star/fork); otherwise it's an outbound hiring signal. Drives digest wording.
function isEngagementAccount(a: StoredAccount): boolean {
  return a.families.includes("engagement") || a.source.startsWith("github");
}
function activePhrase(accts: StoredAccount[]): string {
  const eng = accts.some(isEngagementAccount);
  const hiring = accts.some((a) => !isEngagementAccount(a));
  if (eng && !hiring) return "still engaging with you";
  if (hiring && !eng) return "still showing hiring signals";
  return "still active";
}
function freshPhrase(accts: StoredAccount[]): string {
  const eng = accts.some(isEngagementAccount);
  const hiring = accts.some((a) => !isEngagementAccount(a));
  if (eng && !hiring) return "showed fresh repo activity";
  if (hiring && !eng) return "posted new roles";
  return "showed new activity";
}

// If the user keeps pursuing accounts around a term that isn't in the ICP, say so.
function icpDrift(mem: SignalMemory): string | null {
  const pursuedish = Object.values(mem.accounts).filter((a) => a.status === "pursued" || a.status === "won");
  if (pursuedish.length < 3) return null;

  const icpKw = new Set((mem.icp?.keywords ?? []).map((k) => k.toLowerCase()));
  const counts = new Map<string, number>();
  for (const a of pursuedish) {
    for (const tok of significantTokens(`${a.name} ${a.role ?? ""} ${a.summary}`)) {
      if (icpKw.has(tok)) continue;
      counts.set(tok, (counts.get(tok) ?? 0) + 1);
    }
  }
  const top = [...counts.entries()].filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1])[0];
  return top ? `You keep pursuing "${top[0]}" accounts — add it to your ICP?` : null;
}

// ─── Per-account mutations ────────────────────────────────────────────────────

export function setStatus(mem: SignalMemory, accountId: string, status: AccountStatus): StoredAccount | null {
  const a = mem.accounts[accountId];
  if (!a) return null;
  const prev = a.status;
  a.status = status;
  a.statusAt = new Date().toISOString();

  // Maintain the won-signal tally as the source of adaptive scoring.
  if (prev !== "won" && status === "won") bumpWonTally(mem, a, +1);
  if (prev === "won" && status !== "won") bumpWonTally(mem, a, -1);
  return a;
}

function bumpWonTally(mem: SignalMemory, a: StoredAccount, delta: number): void {
  for (const fam of new Set(a.families) as Set<SignalFamily>) {
    mem.wonSignalTally[fam] = Math.max(0, (mem.wonSignalTally[fam] ?? 0) + delta);
  }
}

export function logOutreach(
  mem: SignalMemory,
  accountId: string,
  channel: OutreachChannel,
  outcome?: string,
): StoredAccount | null {
  const a = mem.accounts[accountId];
  if (!a) return null;
  mem.outreach.push({
    id: "o_" + Math.random().toString(36).slice(2, 10),
    accountId, accountName: a.name, channel, outcome,
    at: new Date().toISOString(),
  });
  // Logging outreach implies contact was made.
  if (a.status === "new" || a.status === "pursued") {
    a.status = "contacted";
    a.statusAt = new Date().toISOString();
  }
  return a;
}
