// Response caching layer
// Prevents redundant API calls for identical inputs within a session.
// Implementation: in-memory Map for server-side (cleared on cold start),
// with optional Redis/Upstash layer for persistent caching across requests.
//
// Cache TTLs per data source:
//   GitHub repo metadata   → 15 minutes  (changes infrequently mid-report)
//   GitHub search results  → 30 minutes
//   HN Algolia             → 30 minutes
//   Stack Exchange         → 60 minutes
//   npm download stats     → 60 minutes
//   PyPI stats             → 24 hours    (pypistats.org asks for this)
//   Libraries.io           → 60 minutes
//   Serper SERP results    → 60 minutes  (quota conservation)
//   YouTube search         → 60 minutes
//   LLM responses         → 24 hours    (deterministic per input)
//
// TODO: implement with a simple Map<string, { data, expiresAt }>
//       or swap for Redis/Upstash in production

export interface CacheEntry<T> {
  data: T;
  expiresAt: number; // Unix ms
}

const cache = new Map<string, CacheEntry<unknown>>();

export function buildCacheKey(prefix: string, ...parts: string[]): string {
  return `${prefix}:${parts.join(":")}`;
}

export function getCached<T>(key: string): T | null {
  const entry = cache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

export function setCached<T>(key: string, data: T, ttlMs: number): void {
  cache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export function invalidate(key: string): void {
  cache.delete(key);
}

export function clearAll(): void {
  cache.clear();
}

// Convenience TTL constants (milliseconds)
export const TTL = {
  GITHUB_REPO: 15 * 60 * 1000,
  GITHUB_SEARCH: 30 * 60 * 1000,
  HN: 30 * 60 * 1000,
  SO: 60 * 60 * 1000,
  NPM: 60 * 60 * 1000,
  PYPI: 24 * 60 * 60 * 1000,
  LIBRARIES: 60 * 60 * 1000,
  SERPER: 60 * 60 * 1000,
  YOUTUBE: 60 * 60 * 1000,
  LLM: 24 * 60 * 60 * 1000,
} as const;
