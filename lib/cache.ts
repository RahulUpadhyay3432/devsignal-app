// Response caching + report persistence layer.
//
// Two-tier cache:
//   1. In-memory Map (fast, per-instance, lost on cold start)
//   2. Supabase `devsignal_cache` table (persistent, shared across instances)
//
// Reports persist to Supabase `devsignal_reports`. Both degrade gracefully to
// in-memory only when Supabase is not configured — the app works without a DB.
//
// TTLs per data source (from spec § Data Flow + Intelligence Stack):
//   GitHub repo metadata  → 15 min   GitHub search → 30 min   HN → 30 min
//   Stack Overflow → 60 min   npm → 60 min   PyPI → 24 hrs (their rec)
//   Libraries.io → 60 min   Serper/Brave → 60 min   YouTube → 60 min
//   Tavily/Exa → 30 min   Jina → 4 hrs   LLM → 24 hrs   Report → 24 hrs

import {
  getServiceClient,
  isSupabaseConfigured,
  CACHE_TABLE,
  REPORTS_TABLE,
} from "./supabase";

export const TTL = {
  GITHUB_REPO:   15 * 60 * 1_000,
  GITHUB_SEARCH: 30 * 60 * 1_000,
  HN:            30 * 60 * 1_000,
  SO:            60 * 60 * 1_000,
  NPM:           60 * 60 * 1_000,
  PYPI:          24 * 60 * 60 * 1_000,
  LIBRARIES:     60 * 60 * 1_000,
  SERPER:        60 * 60 * 1_000,
  YOUTUBE:       60 * 60 * 1_000,
  TAVILY:        30 * 60 * 1_000,
  EXA:           30 * 60 * 1_000,
  JINA:           4 * 60 * 60 * 1_000,
  LLM:           24 * 60 * 60 * 1_000,
  REPORT:        24 * 60 * 60 * 1_000,
} as const;

// ─── In-memory store ─────────────────────────────────────────────────────────

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
  key: string;
}

const store = new Map<string, CacheEntry<unknown>>();

export function cacheKey(...parts: (string | number)[]): string {
  return parts.map(String).join(":");
}

/** Derive a coarse provider label from a cache key for the `provider` column. */
function providerFromKey(key: string): string {
  const head = key.split(":")[0] ?? "unknown";
  return head.split("-")[0]; // "serper-sv" → "serper"
}

// ─── Core in-memory operations ───────────────────────────────────────────────

export function getCached<T>(key: string): T | null {
  const entry = store.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.data;
}

export function setCached<T>(key: string, data: T, ttlMs: number): void {
  store.set(key, { data, expiresAt: Date.now() + ttlMs, key });
}

export function invalidate(key: string): void {
  store.delete(key);
}

export function invalidatePattern(prefix: string): void {
  for (const k of store.keys()) {
    if (k.startsWith(prefix)) store.delete(k);
  }
}

export function cacheSize(): number {
  return store.size;
}

// ─── Supabase cache tier ─────────────────────────────────────────────────────

async function getFromSupabase<T>(key: string): Promise<T | null> {
  const supa = getServiceClient();
  if (!supa) return null;
  try {
    const { data, error } = await supa
      .from(CACHE_TABLE)
      .select("response_data, expires_at")
      .eq("cache_key", key)
      .maybeSingle();
    if (error || !data) return null;
    if (new Date(data.expires_at).getTime() < Date.now()) return null;
    return data.response_data as T;
  } catch {
    return null; // never let cache reads break the pipeline
  }
}

function setInSupabase<T>(key: string, data: T, ttlMs: number): void {
  const supa = getServiceClient();
  if (!supa) return;
  const now = Date.now();
  // Fire-and-forget: a failed write just means a cache miss next time.
  void supa
    .from(CACHE_TABLE)
    .upsert(
      {
        cache_key: key,
        provider: providerFromKey(key),
        response_data: data as unknown as Record<string, unknown>,
        created_at: new Date(now).toISOString(),
        expires_at: new Date(now + ttlMs).toISOString(),
      },
      { onConflict: "cache_key" }
    )
    .then(undefined, () => { /* swallow */ });
}

// ─── Cached fetch wrapper ─────────────────────────────────────────────────────

/**
 * Execute fn(), returning a cached result if available.
 * Checks: in-memory → Supabase → fn(). Writes through to both on miss.
 * On fn() error, nothing is cached — the next call retries.
 */
export async function withCache<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<T>
): Promise<T> {
  // Tier 1: in-memory
  const mem = getCached<T>(key);
  if (mem !== null) return mem;

  // Tier 2: Supabase (persistent across cold starts)
  if (isSupabaseConfigured()) {
    const persisted = await getFromSupabase<T>(key);
    if (persisted !== null) {
      setCached(key, persisted, ttlMs); // warm the in-memory tier
      return persisted;
    }
  }

  // Miss: run + write through both tiers
  const result = await fn();
  setCached(key, result, ttlMs);
  setInSupabase(key, result, ttlMs);
  return result;
}

// ─── Report persistence ───────────────────────────────────────────────────────

export interface StoredReport {
  id: string;
  createdAt: string;
  repoFullName: string;
  data: ReportPayload;
}

/** Everything needed to render a report, plus DB-column metadata. */
export interface ReportPayload {
  id: string;
  createdAt: string;
  repoFullName: string;
  repoUrl: string;
  websiteUrl?: string;
  toolDescription: string;
  challenge?: string | null;
  role?: string | null;
  stage?: string | null;
  score: ScoreLike;
  githubData: unknown;
  communityData: unknown;
  contentData: unknown;
  packagesData: unknown;
  searchData: unknown;
  analysis: AnalysisLike;
  readmeQuality: unknown;
  autoDetect: unknown;
  websiteAssessment: unknown;
}

interface ScoreLike {
  composite: number;
  grade: string;
  modules: Record<string, { rawScore: number }>;
}
interface AnalysisLike {
  executiveSummary?: string;
  recommendations?: unknown;
}

const reportStore = new Map<string, StoredReport>();

/** Map the rich render payload → flat devsignal_reports row. */
function serializeReport(p: ReportPayload): Record<string, unknown> {
  const m = p.score?.modules ?? {};
  const r = (k: string) => Math.round(m[k]?.rawScore ?? 0);
  return {
    id: p.id,
    repo_url: p.repoUrl,
    repo_name: p.repoFullName,
    website_url: p.websiteUrl ?? null,
    challenge: p.challenge ?? null,
    role: p.role ?? null,
    stage: p.stage ?? null,
    github_data: p.githubData,
    community_data: p.communityData,
    content_data: p.contentData,
    package_data: p.packagesData,
    search_data: p.searchData,
    website_analysis: p.websiteAssessment,
    github_score: r("github"),
    community_score: r("community"),
    content_score: r("content"),
    package_score: r("packages"),
    search_score: r("search"),
    overall_score: p.score?.composite ?? 0,
    grade: p.score?.grade ?? "F",
    // Render bundle for fields without dedicated columns:
    insights: {
      analysis: p.analysis,
      score: p.score,
      readmeQuality: p.readmeQuality,
      autoDetect: p.autoDetect,
      toolDescription: p.toolDescription,
    },
    recommendations: p.analysis?.recommendations ?? [],
    executive_summary: p.analysis?.executiveSummary ?? "",
    created_at: p.createdAt,
    updated_at: new Date().toISOString(),
  };
}

/** Map a devsignal_reports row → the render payload ReportView expects. */
function deserializeReport(row: Record<string, unknown>): ReportPayload {
  const insights = (row.insights ?? {}) as Record<string, unknown>;
  return {
    id: String(row.id),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    repoFullName: String(row.repo_name ?? ""),
    repoUrl: String(row.repo_url ?? ""),
    websiteUrl: row.website_url ? String(row.website_url) : undefined,
    toolDescription: String(insights.toolDescription ?? ""),
    challenge: (row.challenge as string) ?? null,
    role: (row.role as string) ?? null,
    stage: (row.stage as string) ?? null,
    score: insights.score as ScoreLike,
    githubData: row.github_data,
    communityData: row.community_data,
    contentData: row.content_data,
    packagesData: row.package_data,
    searchData: row.search_data,
    analysis: insights.analysis as AnalysisLike,
    readmeQuality: insights.readmeQuality ?? null,
    autoDetect: insights.autoDetect ?? {},
    websiteAssessment: row.website_analysis,
  };
}

/**
 * Persist a report. Writes to Supabase when configured; always mirrors
 * to the in-memory store so the just-generated report is instantly readable.
 */
export async function saveReport(payload: ReportPayload): Promise<void> {
  reportStore.set(payload.id, {
    id: payload.id,
    createdAt: payload.createdAt,
    repoFullName: payload.repoFullName,
    data: payload,
  });

  const supa = getServiceClient();
  if (!supa) return;
  try {
    const { error } = await supa.from(REPORTS_TABLE).upsert(serializeReport(payload), { onConflict: "id" });
    if (error) console.error("[cache] saveReport supabase error:", error.message);
  } catch (e) {
    console.error("[cache] saveReport threw:", e instanceof Error ? e.message : e);
  }
}

/**
 * Load a report by ID. Checks in-memory first, then Supabase.
 * Returns null if not found anywhere.
 */
export async function loadReport(id: string): Promise<StoredReport | null> {
  const local = reportStore.get(id);
  if (local) return local;

  const supa = getServiceClient();
  if (!supa) return null;
  try {
    const { data, error } = await supa
      .from(REPORTS_TABLE)
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error || !data) return null;
    const payload = deserializeReport(data);
    const stored: StoredReport = {
      id: payload.id,
      createdAt: payload.createdAt,
      repoFullName: payload.repoFullName,
      data: payload,
    };
    reportStore.set(id, stored); // warm in-memory
    return stored;
  } catch (e) {
    console.error("[cache] loadReport threw:", e instanceof Error ? e.message : e);
    return null;
  }
}
