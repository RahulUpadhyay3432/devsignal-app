import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

// Gracefully absent: if Upstash env vars are not set (local dev, CI) the
// limiter is null and every caller skips enforcement rather than throwing.
function makeRedis(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}

const redis = makeRedis();

// Two limiters for the expensive public SSE routes.
// Sliding window: a single IP can trigger at most N requests in the window.
// Adjust numbers here; 5/hour is conservative for a tool used by one founder
// at a time but blocks scripted abuse.
export const publicSseLimiter: Ratelimit | null = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(5, "1 h"),
      prefix: "rl:pub",
      analytics: false,
    })
  : null;

// Shared-secret engine routes: the MCP tools (/api/mcp/*) and the worker ingest
// (/api/signal/ingest*) are gated by a static bearer key, NOT user auth, and call paid
// APIs (Serper, LLM, GitHub). Without a cap, a leaked key = unbounded cost (cost-DoS).
// IP-keyed, set higher than the public limiter since an agent legitimately makes more
// calls, but bounded. Tunable. The real multi-tenant answer is per-customer keys with
// per-key limits + metering (parked); this caps simple single-source abuse meanwhile.
export const mcpLimiter: Ratelimit | null = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(60, "1 h"),
      prefix: "rl:mcp",
      analytics: false,
    })
  : null;

// Authed LLM routes: per-user cap so one account cannot loop the AI calls.
// 30 per hour covers normal use (multiple card expansions) but not scripted drain.
export const authedLlmLimiter: Ratelimit | null = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(30, "1 h"),
      prefix: "rl:auth",
      analytics: false,
    })
  : null;

// Returns a 429 Response when the limit is exceeded, null when the request
// is allowed. Pass the IP (public routes) or userId (authed routes) as key.
export async function checkLimit(
  limiter: Ratelimit | null,
  key: string,
): Promise<Response | null> {
  if (!limiter) return null; // no Redis configured — allow through
  const { success, reset } = await limiter.limit(key);
  if (success) return null;
  return new Response(
    JSON.stringify({ error: "Too many requests. Try again shortly." }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": String(Math.ceil((reset - Date.now()) / 1000)),
      },
    },
  );
}
