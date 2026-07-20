// fetchWithRetry — fetch with a single automatic retry on transient failures.
//
// Retries ONCE when:
//   - the request throws (network/DNS/TLS/timeout), or
//   - the response status is transient: 429, 500, 502, 503, 504.
//
// Honors Retry-After (seconds or HTTP-date) when present, otherwise a short
// fixed backoff. Never retries 4xx other than 429 (those are deterministic).
// The caller still inspects res.ok — this only improves resilience to blips.

const TRANSIENT_STATUS = new Set([429, 500, 502, 503, 504]);
const DEFAULT_BACKOFF_MS = 600;
const MAX_BACKOFF_MS = 4_000;

function backoffFromRetryAfter(res: Response): number | null {
  const ra = res.headers.get("Retry-After");
  if (!ra) return null;
  const secs = Number(ra);
  if (!Number.isNaN(secs)) return Math.min(secs * 1000, MAX_BACKOFF_MS);
  const date = Date.parse(ra);
  if (!Number.isNaN(date)) return Math.min(Math.max(date - Date.now(), 0), MAX_BACKOFF_MS);
  return null;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function fetchWithRetry(
  input: string | URL | Request,
  init?: RequestInit,
  opts: { retries?: number; backoffMs?: number; timeoutMs?: number } = {}
): Promise<Response> {
  const retries = opts.retries ?? 1;
  const baseBackoff = opts.backoffMs ?? DEFAULT_BACKOFF_MS;
  const timeoutMs = opts.timeoutMs ?? 15_000;

  let lastErr: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    // Per-attempt timeout so a hung socket doesn't block the whole pipeline.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(input, { ...init, signal: init?.signal ?? ctrl.signal });
      clearTimeout(timer);

      if (attempt < retries && TRANSIENT_STATUS.has(res.status)) {
        const wait = backoffFromRetryAfter(res) ?? baseBackoff * (attempt + 1);
        await sleep(wait);
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await sleep(baseBackoff * (attempt + 1));
        continue;
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error("fetch failed after retries");
}
