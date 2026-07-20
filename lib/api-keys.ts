// BYO API key registry + sessionStorage persistence.
// Client-safe (guards window access). Keys live in sessionStorage ONLY —
// they are sent per-request to the API and never written to the database.

import type { ApiKeys, LLMProvider } from "./types";

const STORAGE_KEY = "devsignal:apikeys";

export interface KeyDef {
  id: keyof ApiKeys;
  label: string;
  unlocks: string;
  getUrl: string;
  placeholder: string;
  group: "llm" | "search" | "data";
  /** Recommended keys are highlighted; all keys are technically optional. */
  recommended?: boolean;
}

// The registry drives the modal UI and the "what's missing" status.
export const KEY_REGISTRY: KeyDef[] = [
  // ── LLM providers ──────────────────────────────────────────────────────────
  { id: "groqApiKey", label: "Groq", unlocks: "LLM analysis & insights (recommended — free)", getUrl: "https://console.groq.com/keys", placeholder: "gsk_…", group: "llm", recommended: true },
  { id: "openaiApiKey", label: "OpenAI", unlocks: "Higher-quality synthesis (GPT-4o)", getUrl: "https://platform.openai.com/api-keys", placeholder: "sk-…", group: "llm" },
  { id: "anthropicApiKey", label: "Anthropic", unlocks: "Best analytical quality (Claude Sonnet)", getUrl: "https://console.anthropic.com/settings/keys", placeholder: "sk-ant-…", group: "llm" },
  // ── Search providers ───────────────────────────────────────────────────────
  { id: "serperApiKey", label: "Serper.dev", unlocks: "Search visibility + blog discovery", getUrl: "https://serper.dev/api-key", placeholder: "…", group: "search", recommended: true },
  { id: "braveApiKey", label: "Brave Search", unlocks: "SERP cross-check", getUrl: "https://brave.com/search/api/", placeholder: "BSA…", group: "search" },
  { id: "tavilyApiKey", label: "Tavily", unlocks: "Agentic Q&A investigations", getUrl: "https://app.tavily.com/home", placeholder: "tvly-…", group: "search" },
  { id: "exaApiKey", label: "Exa", unlocks: "Competitor & content discovery", getUrl: "https://dashboard.exa.ai/api-keys", placeholder: "…", group: "search" },
  { id: "jinaApiKey", label: "Jina Reader", unlocks: "Website assessment (works keyless too)", getUrl: "https://jina.ai/reader/", placeholder: "jina_…", group: "search" },
  // ── Data providers ─────────────────────────────────────────────────────────
  { id: "githubPat", label: "GitHub PAT", unlocks: "Raises rate limit 60 → 5,000/hr", getUrl: "https://github.com/settings/tokens", placeholder: "ghp_…", group: "data", recommended: true },
  { id: "youtubeApiKey", label: "YouTube Data", unlocks: "Tutorial discovery + view counts", getUrl: "https://console.cloud.google.com/apis/library/youtube.googleapis.com", placeholder: "AIza…", group: "data" },
  { id: "librariesIoApiKey", label: "Libraries.io", unlocks: "Dependents + sourcerank", getUrl: "https://libraries.io/account", placeholder: "…", group: "data" },
  { id: "stackExchangeApiKey", label: "Stack Exchange", unlocks: "Raises SO limit 300 → 10K/day", getUrl: "https://stackapps.com/apps/oauth/register", placeholder: "…", group: "data" },
];

export const GROUP_LABELS: Record<KeyDef["group"], string> = {
  llm: "LLM provider",
  search: "Search & discovery",
  data: "Data sources",
};

// ─── Persistence ─────────────────────────────────────────────────────────────

export function loadKeys(): ApiKeys {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ApiKeys) : {};
  } catch {
    return {};
  }
}

export function saveKeys(keys: ApiKeys): void {
  if (typeof window === "undefined") return;
  try {
    // Strip empty values so "configured" checks are accurate
    const cleaned: ApiKeys = {};
    for (const [k, v] of Object.entries(keys)) {
      if (typeof v === "string" && v.trim()) (cleaned as Record<string, string>)[k] = v.trim();
      else if (v && typeof v !== "string") (cleaned as Record<string, unknown>)[k] = v;
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
  } catch {
    /* sessionStorage unavailable (private mode) — keys just won't persist */
  }
}

export function clearKeys(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* noop */ }
}

// ─── Resolution ──────────────────────────────────────────────────────────────

/** Which LLM key is active, preferring Groq → OpenAI → Anthropic. */
export function resolveLLM(keys: ApiKeys): { provider: LLMProvider; apiKey: string } | null {
  if (keys.groqApiKey)      return { provider: "groq", apiKey: keys.groqApiKey };
  if (keys.openaiApiKey)    return { provider: "openai", apiKey: keys.openaiApiKey };
  if (keys.anthropicApiKey) return { provider: "anthropic", apiKey: keys.anthropicApiKey };
  return null;
}

/**
 * Build the apiKeys payload sent to /api/analyze.
 * Adds resolved llmApiKey / llmProvider so the orchestrator can build llmConfig.
 */
export function resolveForRequest(keys: ApiKeys): ApiKeys {
  const llm = resolveLLM(keys);
  return {
    ...keys,
    ...(llm ? { llmApiKey: llm.apiKey, llmProvider: llm.provider } : {}),
  };
}

/** Count how many registry keys are configured. */
export function configuredCount(keys: ApiKeys): number {
  return KEY_REGISTRY.filter((d) => {
    const v = keys[d.id];
    return typeof v === "string" && v.trim().length > 0;
  }).length;
}

/** Whether a given module's required key is present. Drives "unlock" states. */
export function hasKey(keys: ApiKeys, id: keyof ApiKeys): boolean {
  const v = keys[id];
  return typeof v === "string" && v.trim().length > 0;
}
