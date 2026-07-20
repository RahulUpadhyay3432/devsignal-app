// LLM Model Router
// Routes tasks to the right model by complexity.
// Rule: never use a 70B model for a task an 8B can handle;
//       never use an 8B for synthesis that needs reasoning depth.
//
// Routing table (Groq default, BYO key upgrades synthesis tier):
//   extract   → llama-3.1-8b-instant   (fast, cheap — JSON extraction)
//   classify  → llama-3.1-8b-instant   (fast, cheap — categorical)
//   reason    → openai/gpt-oss-120b    (needs depth — analysis steps)
//   analyze   → openai/gpt-oss-120b    (cross-signal pattern matching)
//   synthesize → openai/gpt-oss-120b   (+ BYO upgrade: gpt-4o / claude-sonnet)
// Groq model ids are env-overridable (GROQ_MODEL_70B / GROQ_MODEL_8B). The old
// llama-3.3-70b-versatile was decommissioned by Groq on 2026-08-16; the heavy tier
// moved to openai/gpt-oss-120b (production, OpenAI-compatible json_object).
//
// Prompt engineering standards applied to every call:
//   1. Persona anchor: "You are a senior DevTool GTM strategist..."
//   2. Anti-generic instruction: no hedging, no generic phrases
//   3. Output schema declared before examples
//   4. 1-2 few-shot examples in the system prompt
//   5. Temperature 0.0–0.2 for extraction, 0.3–0.5 for synthesis

import "server-only";
import type { LLMProvider } from "./types";
import { DATA_GUARDRAIL } from "./llm-guard";

// ─── Types ───────────────────────────────────────────────────────────────────

export type TaskType =
  | "extract"     // JSON extraction from raw text (8B)
  | "classify"    // Categorical classification (8B)
  | "reason"      // Multi-step analysis (70B)
  | "analyze"     // Cross-signal pattern matching (70B)
  | "synthesize"; // Final GTM narrative (70B, upgrades with BYO)

export interface LLMRouterConfig {
  /** BYO provider key overrides (takes precedence over env vars) */
  groqKey?: string;
  openaiKey?: string;
  anthropicKey?: string;
  /** Force a specific provider for synthesis tier */
  preferredProvider?: LLMProvider;
  /** Opt out of the auto-injected DATA_GUARDRAIL (default: injected on reasoning tiers). */
  noGuardrail?: boolean;
}

export interface RouteResult {
  provider: "groq" | "openai" | "anthropic" | "gemini" | "deepseek";
  model: string;
  temperature: number;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface RouterCallOptions {
  task: TaskType;
  messages: ChatMessage[];
  responseFormat?: "json" | "text";
  maxTokens?: number;
  config?: LLMRouterConfig;
  /** Groq function-calling tools (for agentic pass) */
  tools?: GroqTool[];
}

export interface GroqTool {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface RouterResponse {
  content: string;
  /** Present when the model chose to call a tool */
  toolCalls?: Array<{
    id: string;
    function: {
      name: string;
      arguments: string; // JSON string
    };
  }>;
  model: string;
  tokensUsed?: number;
}

// ─── Model routing table ─────────────────────────────────────────────────────

// Groq model ids, env-overridable (mirrors GEMINI_MODEL / DEEPSEEK_MODEL below).
// GROQ_MODEL_70B = the heavy reason/analyze/synthesize tier; the old
// llama-3.3-70b-versatile was decommissioned 2026-08-16, so the default is now
// openai/gpt-oss-120b. GROQ_MODEL_8B = the cheap extract/classify tier (not deprecated).
export const GROQ_MODEL_70B = process.env.GROQ_MODEL_70B?.trim() || "openai/gpt-oss-120b";
export const GROQ_MODEL_8B = process.env.GROQ_MODEL_8B?.trim() || "llama-3.1-8b-instant";

const GROQ_MODELS: Record<TaskType, { model: string; temp: number }> = {
  extract:   { model: GROQ_MODEL_8B,  temp: 0.0 },
  classify:  { model: GROQ_MODEL_8B,  temp: 0.0 },
  reason:    { model: GROQ_MODEL_70B, temp: 0.2 },
  analyze:   { model: GROQ_MODEL_70B, temp: 0.2 },
  synthesize:{ model: GROQ_MODEL_70B, temp: 0.4 },
};

const OPENAI_MODELS: Record<TaskType, { model: string; temp: number }> = {
  extract:   { model: "gpt-4o-mini", temp: 0.0 },
  classify:  { model: "gpt-4o-mini", temp: 0.0 },
  reason:    { model: "gpt-4o-mini", temp: 0.2 },
  analyze:   { model: "gpt-4o",      temp: 0.2 },
  synthesize:{ model: "gpt-4o",      temp: 0.4 },
};

const ANTHROPIC_MODELS: Record<TaskType, { model: string; temp: number }> = {
  extract:   { model: "claude-haiku-4-5-20251001", temp: 0.0 },
  classify:  { model: "claude-haiku-4-5-20251001", temp: 0.0 },
  reason:    { model: "claude-haiku-4-5-20251001", temp: 0.2 },
  analyze:   { model: "claude-haiku-4-5-20251001", temp: 0.2 },
  // Haiku, not Sonnet: synthesis must finish inside Vercel's 60s function
  // limit. Sonnet generating a full analysis can take ~55s; Haiku does it in
  // ~20s with comparable quality for this structured, evidence-led output.
  synthesize:{ model: "claude-haiku-4-5-20251001", temp: 0.4 },
};

// Gemini + DeepSeek via their OpenAI-compatible chat endpoints. Used for the REASONING
// tiers (reason/analyze/synthesize) when their key is present, because they follow the
// honesty rules far more reliably than free Llama-70B, at free/low cost. Model ids are
// env-overridable (GEMINI_MODEL / DEEPSEEK_MODEL). Extract/classify always stay on Groq.
const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat";

const GEMINI_MODELS: Record<TaskType, { model: string; temp: number }> = {
  extract:   { model: GEMINI_MODEL, temp: 0.0 },
  classify:  { model: GEMINI_MODEL, temp: 0.0 },
  reason:    { model: GEMINI_MODEL, temp: 0.2 },
  analyze:   { model: GEMINI_MODEL, temp: 0.2 },
  synthesize:{ model: GEMINI_MODEL, temp: 0.4 },
};

const DEEPSEEK_MODELS: Record<TaskType, { model: string; temp: number }> = {
  extract:   { model: DEEPSEEK_MODEL, temp: 0.0 },
  classify:  { model: DEEPSEEK_MODEL, temp: 0.0 },
  reason:    { model: DEEPSEEK_MODEL, temp: 0.2 },
  analyze:   { model: DEEPSEEK_MODEL, temp: 0.2 },
  synthesize:{ model: DEEPSEEK_MODEL, temp: 0.4 },
};

type Provider = "groq" | "openai" | "anthropic" | "gemini" | "deepseek";
const MODELS: Record<Provider, Record<TaskType, { model: string; temp: number }>> = {
  groq: GROQ_MODELS, openai: OPENAI_MODELS, anthropic: ANTHROPIC_MODELS, gemini: GEMINI_MODELS, deepseek: DEEPSEEK_MODELS,
};
function routeFor(provider: Provider, task: TaskType): RouteResult {
  const { model, temp } = MODELS[provider][task];
  return { provider, model, temperature: temp };
}

// OpenAI-compatible base URLs (all four expose POST {base}/chat/completions).
const OPENAI_BASE = "https://api.openai.com/v1";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai";
const DEEPSEEK_BASE = "https://api.deepseek.com/v1";

// A single-key provider's key from env. Gemini accepts the common GOOGLE aliases.
// (Groq uses the rotating pool via nextGroqKey, handled in resolveKey.)
function envKey(provider: Exclude<Provider, "groq">): string | undefined {
  switch (provider) {
    case "openai":    return process.env.OPENAI_API_KEY?.trim() || undefined;
    case "anthropic": return process.env.ANTHROPIC_API_KEY?.trim() || undefined;
    case "deepseek":  return process.env.DEEPSEEK_API_KEY?.trim() || undefined;
    case "gemini":    return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY)?.trim() || undefined;
  }
}

// Which provider serves the REASONING tiers. Prefers a better model when its key is
// present (gemini > deepseek > anthropic > openai), else free Groq. An explicit
// LLM_REASONING_PROVIDER env wins. So adding GEMINI_API_KEY (or DEEPSEEK_API_KEY)
// upgrades the analyst take / read synthesis / validator automatically; with no key it
// stays on free Groq. Never throws (Groq is always available).
function reasoningProvider(): Provider {
  const override = (process.env.LLM_REASONING_PROVIDER || "").trim().toLowerCase();
  if (override === "groq") return "groq";
  if (["gemini", "deepseek", "anthropic", "openai"].includes(override) && envKey(override as Exclude<Provider, "groq">)) {
    return override as Provider;
  }
  for (const p of ["gemini", "deepseek", "anthropic", "openai"] as Exclude<Provider, "groq">[]) {
    if (envKey(p)) return p;
  }
  return "groq";
}

function resolveRoute(task: TaskType, config: LLMRouterConfig): RouteResult {
  const isReasoning = task === "reason" || task === "analyze" || task === "synthesize";
  if (isReasoning) {
    // A BYO config key still wins (existing callers pass preferredProvider).
    const pref = config.preferredProvider;
    if (pref === "openai" && (config.openaiKey ?? envKey("openai"))) return routeFor("openai", task);
    if (pref === "anthropic" && (config.anthropicKey ?? envKey("anthropic"))) return routeFor("anthropic", task);
    if (pref === "groq") return routeFor("groq", task);
    // Otherwise auto-pick the best available reasoning provider (Groq if none keyed).
    return routeFor(reasoningProvider(), task);
  }
  // extract / classify -> always free Groq (8B is plenty for JSON extraction).
  return routeFor("groq", task);
}

// The Groq free tier is rate-limited per key, so we spread calls across a pool:
// GROQ_API_KEY + GROQ_API_KEY_2..6 (whichever are set), picked round-robin.
let groqCursor = 0;
function groqKeyPool(): string[] {
  const pool: string[] = [];
  for (const name of ["GROQ_API_KEY", "GROQ_API_KEY_2", "GROQ_API_KEY_3", "GROQ_API_KEY_4", "GROQ_API_KEY_5", "GROQ_API_KEY_6"]) {
    const v = process.env[name];
    if (v && v.trim()) pool.push(v.trim());
  }
  return pool;
}
function nextGroqKey(): string | undefined {
  const pool = groqKeyPool();
  if (pool.length === 0) return undefined;
  const key = pool[groqCursor % pool.length];
  groqCursor++;
  return key;
}

function resolveKey(provider: Provider, config: LLMRouterConfig): string {
  let key: string | undefined;
  switch (provider) {
    case "groq":      key = config.groqKey ?? nextGroqKey(); break;
    case "openai":    key = config.openaiKey ?? envKey("openai"); break;
    case "anthropic": key = config.anthropicKey ?? envKey("anthropic"); break;
    case "gemini":    key = envKey("gemini"); break;
    case "deepseek":  key = envKey("deepseek"); break;
  }
  if (!key) throw new Error(`No API key for provider "${provider}". Set the env var or pass it in config.`);
  return key;
}

// ─── Provider call implementations ───────────────────────────────────────────

// Carries the HTTP status so route() can decide whether to retry / rotate keys.
// A 429 (rate limit) or any 5xx is transient; on Groq we rotate to the next pool
// key and try again instead of failing the whole call on a single busy key.
class ProviderError extends Error {
  status: number;
  retryAfterMs: number;
  constructor(status: number, retryAfterMs: number, message: string) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

// Parse a Retry-After header (seconds, or an HTTP date) into milliseconds.
function parseRetryAfter(res: Response): number {
  const h = res.headers.get("retry-after");
  if (!h) return 0;
  const secs = Number(h);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const when = Date.parse(h);
  return Number.isNaN(when) ? 0 : Math.max(0, when - Date.now());
}

// A transient failure worth retrying: a rate limit (429), a 5xx, or a raw
// network throw (no status). A 4xx other than 429 is a real error -> don't retry.
function isRetriable(err: unknown): boolean {
  if (err instanceof ProviderError) return err.status === 429 || err.status >= 500;
  return true; // network/timeout throw with no response
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callGroq(
  messages: ChatMessage[],
  model: string,
  temperature: number,
  apiKey: string,
  responseFormat: "json" | "text",
  maxTokens: number,
  tools?: GroqTool[]
): Promise<RouterResponse> {
  const body: Record<string, unknown> = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
  };

  if (responseFormat === "json" && !tools) {
    body.response_format = { type: "json_object" };
  }

  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new ProviderError(res.status, parseRetryAfter(res), `Groq ${res.status}: ${err.slice(0, 200)}`);
  }

  const data = await res.json();
  const choice = data.choices[0];
  const toolCalls = choice.message.tool_calls?.map((tc: Record<string, unknown>) => ({
    id: tc.id as string,
    function: tc.function as { name: string; arguments: string },
  }));

  return {
    content: choice.message.content ?? "",
    toolCalls,
    model,
    tokensUsed: data.usage?.total_tokens,
  };
}

// One implementation for every OpenAI-compatible chat API (OpenAI, Gemini's
// /v1beta/openai endpoint, DeepSeek). Only the base URL + label differ.
async function callOpenAICompatible(
  baseUrl: string,
  label: string,
  messages: ChatMessage[],
  model: string,
  temperature: number,
  apiKey: string,
  responseFormat: "json" | "text",
  maxTokens: number
): Promise<RouterResponse> {
  const body: Record<string, unknown> = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
  };

  if (responseFormat === "json") {
    body.response_format = { type: "json_object" };
  }

  // Gemini 2.5 models "think" by default, and those thinking tokens are billed against
  // max_tokens, which silently TRUNCATES our structured JSON output (content cut mid-
  // object). Our reasoning calls are grounded, structured judgments that do not need
  // extended thinking, so disable it. (OpenAI/DeepSeek chat models do not think; only
  // Gemini needs this.)
  if (label === "Gemini") {
    body.reasoning_effort = "none";
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new ProviderError(res.status, parseRetryAfter(res), `${label} ${res.status}: ${err.slice(0, 200)}`);
  }

  const data = await res.json();
  return {
    content: data.choices?.[0]?.message?.content ?? "",
    model,
    tokensUsed: data.usage?.total_tokens,
  };
}

async function callAnthropic(
  messages: ChatMessage[],
  model: string,
  temperature: number,
  apiKey: string,
  maxTokens: number,
  systemPrompt?: string
): Promise<RouterResponse> {
  const anthropicMessages = messages.filter((m) => m.role !== "system");
  const system = systemPrompt ?? messages.find((m) => m.role === "system")?.content ?? "";

  // Prompt caching: mark the (large, static per call site) system prompt as an
  // ephemeral cached block. Repeated calls to the same endpoint (e.g. the analyst
  // take across accounts) re-send an identical system prefix, so cache hits give a
  // ~90% discount on those tokens (5-min TTL). Below Haiku's ~2048-tok minimum the
  // block simply is not cached (no error). Empty system -> omit the field.
  const systemBlocks = system
    ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }]
    : undefined;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "prompt-caching-2024-07-31",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, max_tokens: maxTokens, temperature, system: systemBlocks, messages: anthropicMessages }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new ProviderError(res.status, parseRetryAfter(res), `Anthropic ${res.status}: ${err.slice(0, 200)}`);
  }

  const data = await res.json();
  const u = data.usage ?? {};
  // Count cache reads/writes toward tokensUsed so telemetry stays honest.
  const inputTokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  return {
    content: data.content[0].text ?? "",
    model,
    tokensUsed: inputTokens + (u.output_tokens ?? 0),
  };
}

// ─── Main router function ─────────────────────────────────────────────────────

// Dispatch one call to the resolved provider with the given key.
function callProvider(rr: RouteResult, opts: RouterCallOptions, apiKey: string, maxTokens: number): Promise<RouterResponse> {
  const rf = opts.responseFormat ?? "json";
  switch (rr.provider) {
    case "groq":      return callGroq(opts.messages, rr.model, rr.temperature, apiKey, rf, maxTokens, opts.tools);
    case "openai":    return callOpenAICompatible(OPENAI_BASE, "OpenAI", opts.messages, rr.model, rr.temperature, apiKey, rf, maxTokens);
    case "gemini":    return callOpenAICompatible(GEMINI_BASE, "Gemini", opts.messages, rr.model, rr.temperature, apiKey, rf, maxTokens);
    case "deepseek":  return callOpenAICompatible(DEEPSEEK_BASE, "DeepSeek", opts.messages, rr.model, rr.temperature, apiKey, rf, maxTokens);
    case "anthropic": return callAnthropic(opts.messages, rr.model, rr.temperature, apiKey, maxTokens);
  }
}

// Call one provider with retries. For Groq (pool, no BYO key) a 429 rotates to the next
// pool key; single-key providers get one retry. Honors Retry-After, caps backoff ~2s.
async function callWithRetry(rr: RouteResult, opts: RouterCallOptions, config: LLMRouterConfig, maxTokens: number): Promise<RouterResponse> {
  const canRotate = rr.provider === "groq" && !config.groqKey;
  const attempts = canRotate ? Math.max(1, Math.min(groqKeyPool().length, 4)) : 2;
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    const apiKey = resolveKey(rr.provider, config);
    try {
      return await callProvider(rr, opts, apiKey, maxTokens);
    } catch (err) {
      lastErr = err;
      if (i === attempts - 1 || !isRetriable(err)) throw err;
      const retryAfter = err instanceof ProviderError ? err.retryAfterMs : 0;
      await sleep(Math.min(retryAfter || 250 * (i + 1), 2000));
    }
  }
  throw lastErr; // loop always returns or throws above; this satisfies the type checker
}

// Prepend the always-on data-honesty constitution to a reasoning call's SYSTEM message,
// so the rules (cite dates, never fabricate, current vs background) can never be skipped
// by an individual prompt. Merges into an existing system message, or inserts one.
function withGuardrail(messages: ChatMessage[]): ChatMessage[] {
  const i = messages.findIndex((m) => m.role === "system");
  if (i === -1) return [{ role: "system", content: DATA_GUARDRAIL }, ...messages];
  return messages.map((m, j) => (j === i ? { ...m, content: `${DATA_GUARDRAIL}\n\n${m.content}` } : m));
}

/**
 * Route a task to the appropriate LLM and return the response.
 * This is the single entry point for all LLM calls in the pipeline. Reasoning tiers go
 * to the best available provider (Gemini/DeepSeek when keyed, else Groq); extraction
 * stays on free Groq. The DATA_GUARDRAIL is injected into every reasoning call. A
 * reasoning call on a paid provider that is down or rate-limited falls back to free Groq.
 */
export async function route(opts: RouterCallOptions): Promise<RouterResponse> {
  const config = opts.config ?? {};
  const primary = resolveRoute(opts.task, config);
  const maxTokens = opts.maxTokens ?? (opts.task === "synthesize" ? 2000 : 1000);

  // Reasoning tiers inherit the data-honesty guardrail at the infra level (no per-prompt
  // gap). Extraction/classification (8B JSON extract) are left untouched.
  const isReasoning = opts.task === "reason" || opts.task === "analyze" || opts.task === "synthesize";
  const effective: RouterCallOptions = isReasoning && !config.noGuardrail
    ? { ...opts, messages: withGuardrail(opts.messages) }
    : opts;

  try {
    return await callWithRetry(primary, effective, config, maxTokens);
  } catch (err) {
    if (primary.provider !== "groq" && isRetriable(err)) {
      try {
        return await callWithRetry(routeFor("groq", opts.task), effective, config, maxTokens);
      } catch { /* fall through to surface the original error */ }
    }
    throw err;
  }
}

/**
 * Strip markdown code fences some models wrap JSON in despite json mode,
 * then isolate the outermost {...} / [...] span.
 */
export function stripJsonFences(s: string): string {
  let t = s.trim();
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) t = fence[1].trim();
  // Fallback: grab the first {...} or [...] block if there's leading prose.
  if (t[0] !== "{" && t[0] !== "[") {
    const obj = t.indexOf("{");
    const arr = t.indexOf("[");
    const start = obj === -1 ? arr : arr === -1 ? obj : Math.min(obj, arr);
    if (start > 0) t = t.slice(start);
  }
  return t;
}

/**
 * Convenience: parse JSON response, tolerating markdown fences / leading prose.
 */
export function parseJSON<T>(response: RouterResponse): T {
  const cleaned = stripJsonFences(response.content);
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new Error(`LLM returned non-JSON response: ${response.content.slice(0, 200)}`);
  }
}

// ─── Prompt engineering helpers ───────────────────────────────────────────────

/** Voice + anti-generic rules appended to every analyst prompt. */
export const ANTI_GENERIC = `
HOW TO WRITE (this is a briefing for a founder, not a report):
- Talk to the founder directly, in second person ("you", "your tool"). Plain, confident, specific.
- Lead with the single most important truth. Don't warm up.
- Use the real numbers from the data. "3,200 weekly downloads but 4 Stack Overflow questions" beats "moderate adoption".
- One concrete next move beats three vague observations.
- Banned: hedging ("it's worth noting", "it's important to", "consider", "could potentially"), AI self-reference, filler openers, and buzzwords (leverage, streamline, supercharge, robust, seamless, unlock potential, in today's landscape).
- No em dashes. Use periods and commas.
- When a signal has no data, say so plainly ("no Substack coverage at all"), don't call it "moderate".
- Sound like a sharp advisor who has seen 500 DevTool launches and is telling you the truth over coffee.`.trim();

/** Senior GTM strategist persona. */
export const GTM_PERSONA = `You are a senior go-to-market advisor to DevTool founders. You have sat in on 500+ DevTool launches, from category leaders to repos with twelve stars. You know that stars are vanity and that the signals that predict revenue are cross-repo dependency adoption, Stack Overflow question volume, search rank for buyer-intent queries, and practitioner-written content. You are blunt, specific, and useful. You never pad. A founder pays for your read because you tell them the one thing that matters and exactly what to do about it.`;
