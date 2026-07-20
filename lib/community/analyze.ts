// Community Pulse — the LLM analysis pass. Turns the latest scan of a repo into
// (a) named themes with REAL issue URLs, and (b) a calm set of community-building
// moves grounded ONLY in the community-plays KB. Persists both to Supabase.
//
// Runs LOCALLY (via scripts/analyze-community.ts), never in a serverless route.
// Like ingest.ts it takes the Supabase client + Groq key as INJECTED deps and imports
// ONLY pure helpers (never a `server-only` module: lib/llm-router / lib/supabase /
// lib/cache would crash the plain-node script). So it builds its own minimal Groq
// fetch and its own JSON extractor rather than importing the server-only router.
//
// Exactly 2 Groq calls per run when the scan has issues: one for themes, one for moves.
// Honesty: the LLM only NAMES themes; the real issue counts + URLs are attached in code.
// A move may only cite a company we handed it from the KB; anything else is dropped.

import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchWithRetry } from "../fetch-retry";
import { parseRepoUrl } from "../github";
import { significantTokens, matchKeywords } from "../signal/util";
import { filterCommunityPlays, type CommunityPlay, type CommunityMotion } from "../knowledge/community-plays";

// House voice, copied as a literal (the source in lib/llm-router.ts is server-only).
const GTM_PERSONA = `You are a senior go-to-market advisor to DevTool founders. You have sat in on 500+ DevTool launches, from category leaders to repos with twelve stars. You are blunt, specific, and useful. You never pad. A founder pays for your read because you tell them the one thing that matters and exactly what to do about it.`;

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODEL_8B = process.env.GROQ_MODEL_8B?.trim() || "llama-3.1-8b-instant";
const MODEL_120B = process.env.GROQ_MODEL_70B?.trim() || "openai/gpt-oss-120b";

// ─── types ───────────────────────────────────────────────────────────────────

interface IssueLite { title: string; bodyExcerpt: string; url: string; labels: string[]; }

interface LatestScan {
  id: string;
  repo: string;
  starsTotal: number | null;
  forks: number | null;
  openIssues: number | null;
  starVelocity90d: number | null;
  medianFirstResponseHours: number | null;
  pctAnsweredByCommunity: number | null;
  issues: IssueLite[];
}

export interface AnalyzedTheme { theme: string; count: number; exampleUrls: string[]; }

export interface Move { move: string; precedent_company: string; why_now: string; }
export interface OneMove { move: string; first_step: string; owner: string; }
export type MovesResult =
  | { hold: true; reason: string }
  | { hold?: false; three_moves: Move[]; one_move_this_week: OneMove };

export interface AnalyzeSummary {
  repo: string;
  scanId: string;
  themes: AnalyzedTheme[];
  moves: MovesResult;
  playsUsed: string[];   // KB company names handed to the moves call
  groqCalls: number;
}

// ─── own minimal Groq client + JSON extractor (no server-only imports) ──────────

// Copy of extractFirstJsonObject (lib/companion/signal.ts) — zero-import, quote-aware.
function extractJson<T>(content: string): T | null {
  const start = content.indexOf("{");
  if (start === -1) return null;
  let depth = 0, inStr = false, escaped = false;
  for (let i = start; i < content.length; i++) {
    const ch = content[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) { try { return JSON.parse(content.slice(start, i + 1)) as T; } catch { return null; } } }
  }
  return null;
}

async function groqJson<T>(groqKey: string, model: string, system: string, user: string, temperature: number, maxTokens: number): Promise<T | null> {
  const res = await fetchWithRetry(GROQ_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      temperature,
      max_tokens: maxTokens,
      response_format: { type: "json_object" },
    }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Groq ${res.status}: ${t.slice(0, 200)}`);
  }
  const data = await res.json();
  const content = String(data?.choices?.[0]?.message?.content ?? "");
  return extractJson<T>(content);
}

// Normalize to plain ASCII punctuation (house rule: no em-dashes, plain quotes). Models
// slip in non-breaking hyphens (U+2011) and curly quotes, which read as sloppy.
const clean = (s: string) => s
  .replace(/[‘’]/g, "'")        // curly single quotes -> '
  .replace(/[“”]/g, '"')        // curly double quotes -> "
  .replace(/…/g, "...")              // ellipsis
  .replace(/[‐‑]/g, "-")        // unicode / non-breaking hyphen -> hyphen
  .replace(/\s*[—–]\s*/g, ", ") // em / en dash -> comma
  .trim();

// ─── load ──────────────────────────────────────────────────────────────────────

async function loadLatestScan(supa: SupabaseClient, repo: string): Promise<{ scan: LatestScan; tiers: Record<CommunityMotion | "observer" | "participant" | "contributor", number> } | null> {
  const { fullName } = parseRepoUrl(repo);
  const { data: row, error } = await supa
    .from("devsignal_community_scans")
    .select("*")
    .eq("repo", fullName)
    .order("scan_day", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`load scan failed: ${error.message}`);
  if (!row) return null;

  const raw = (row.raw ?? {}) as { issues?: IssueLite[] };
  const scan: LatestScan = {
    id: row.id as string,
    repo: row.repo as string,
    starsTotal: row.stars_total ?? null,
    forks: row.forks ?? null,
    openIssues: row.open_issues ?? null,
    starVelocity90d: row.star_velocity_90d ?? null,
    medianFirstResponseHours: row.median_first_response_hours ?? null,
    pctAnsweredByCommunity: row.pct_answered_by_community ?? null,
    issues: Array.isArray(raw.issues) ? raw.issues : [],
  };

  const { data: people } = await supa
    .from("devsignal_community_people")
    .select("ladder_tier")
    .eq("scan_id", scan.id);
  const tiers = { observer: 0, participant: 0, contributor: 0 } as Record<string, number>;
  for (const p of (people ?? []) as Array<{ ladder_tier?: string }>) {
    if (p.ladder_tier && p.ladder_tier in tiers) tiers[p.ladder_tier]++;
  }
  return { scan, tiers: tiers as never };
}

// ─── themes (Groq call #1) ──────────────────────────────────────────────────────

const THEMES_SYSTEM = `You cluster GitHub issues into recurring themes for a founder who wants to understand what their community keeps raising.
Return the top 5 themes. Each theme is a short 2 to 4 word noun phrase describing what users are asking about or struggling with (for example: "connection setup errors", "schema mapping", "documentation gaps").
Rules: use only what the issues actually say. Do not invent themes. Do not include URLs, numbers, or issue references. No preamble.
Return ONLY JSON: { "themes": [ { "theme": "the phrase", "approx_count": 3 } ] }`;

async function deriveThemes(groqKey: string, issues: IssueLite[]): Promise<AnalyzedTheme[]> {
  if (issues.length === 0) return [];
  // Batch every issue's title + body excerpt into one prompt.
  const corpus = issues
    .map((i, n) => `#${n + 1} ${i.title}\n${i.bodyExcerpt}`.trim())
    .join("\n\n")
    .slice(0, 12000); // keep the prompt bounded
  const raw = await groqJson<{ themes?: Array<{ theme?: unknown; approx_count?: unknown }> }>(
    groqKey, MODEL_8B, THEMES_SYSTEM, `ISSUES:\n\n${corpus}`, 0, 600,
  );
  const llmThemes = Array.isArray(raw?.themes) ? raw!.themes : [];

  // IN CODE: attach the REAL count + real example URLs by keyword-matching each theme
  // against the actual issues. The LLM never emits a URL or a count we trust.
  const out: AnalyzedTheme[] = [];
  const seen = new Set<string>();
  for (const t of llmThemes) {
    const label = typeof t.theme === "string" ? clean(t.theme) : "";
    if (!label || seen.has(label.toLowerCase())) continue;
    const tokens = significantTokens(label);
    if (tokens.length === 0) continue;
    const urls: string[] = [];
    let count = 0;
    for (const iss of issues) {
      const text = `${iss.title} ${iss.bodyExcerpt}`;
      if (matchKeywords(text, tokens).length > 0) {
        count++;
        if (urls.length < 3 && iss.url) urls.push(iss.url);
      }
    }
    if (count === 0) continue; // no real issue to cite = not honest, drop it
    seen.add(label.toLowerCase());
    out.push({ theme: label, count, exampleUrls: urls });
    if (out.length >= 5) break;
  }
  return out;
}

// ─── moves (Groq call #2) ────────────────────────────────────────────────────────

function starStage(stars: number | null): string {
  const s = stars ?? 0;
  return s < 1000 ? "early" : s < 10000 ? "growth" : "mature";
}

// Deterministic: map the scan shape to candidate motion types, in priority order.
function candidateMotions(scan: LatestScan, tiers: { contributor: number }, themes: AnalyzedTheme[]): CommunityMotion[] {
  const out: CommunityMotion[] = [];
  const pct = scan.pctAnsweredByCommunity;
  const med = scan.medianFirstResponseHours;
  const themeText = themes.map((t) => t.theme).join(" ").toLowerCase();
  if (pct != null && pct < 50) { out.push("recognition"); out.push("contribution_ramp"); } // community is not carrying answers
  if (med != null && med > 48) out.push("ritual");                                          // slow response, a cadence helps
  if (/doc|question|how|guide|tutorial|example|usage|error|setup|install|config/.test(themeText)) out.push("content");
  if (tiers.contributor < 5) out.push("contribution_ramp");
  out.push("identity"); // always a longer-term option
  return [...new Set(out)];
}

const MOVES_SYSTEM = `${GTM_PERSONA}

You advise on COMMUNITY building for an open-source DevTool, grounded in a small set of real precedents you are given.

You will get: the repo's community metrics, its contributor ladder, the recurring themes in its issues, and PRECEDENTS (real community plays from named companies). Read them, then propose moves.

HARD RULES:
- Every move's precedent_company MUST be one of the PRECEDENT companies provided. Never name a company that is not in that list. Never invent a company.
- Never invent a number, a metric, or a date. Speak qualitatively.
- Calm, specific, plain. No marketing speak (no leverage, supercharge, unlock, seamless, robust). No em-dashes; use commas and periods.
- If the metrics and themes are too thin to justify a real move, do not force one. Return { "hold": true, "reason": "one honest sentence on why there is not enough signal yet" }.

When there IS enough signal, return exactly this JSON:
{ "three_moves": [ { "move": "what to do, one specific sentence", "precedent_company": "one of the provided companies", "why_now": "why this fits what the data shows, one sentence" } ], "one_move_this_week": { "move": "the single most useful move this week", "first_step": "the concrete first action", "owner": "who should do it, e.g. a maintainer or the founder" } }`;

function buildMovesUser(scan: LatestScan, tiers: { observer: number; participant: number; contributor: number }, themes: AnalyzedTheme[], plays: CommunityPlay[]): string {
  const metrics = [
    `Stars: ${scan.starsTotal ?? "unknown"} (about ${scan.starVelocity90d ?? 0} in the last 90 days)`,
    `Open issues: ${scan.openIssues ?? "unknown"}`,
    `Median first response to an issue: ${scan.medianFirstResponseHours == null ? "unknown" : scan.medianFirstResponseHours + " hours"}`,
    `Share of issues first answered by the community, not maintainers: ${scan.pctAnsweredByCommunity == null ? "unknown" : scan.pctAnsweredByCommunity + "%"}`,
  ].join("\n");
  const ladder = `Contributor ladder: ${tiers.observer} observers, ${tiers.participant} participants, ${tiers.contributor} contributors.`;
  const themeStr = themes.length ? themes.map((t) => `- ${t.theme} (${t.count} issues)`).join("\n") : "- (no clear recurring themes)";
  const playStr = plays.map((p) =>
    `- ${p.company} [${p.motion_type}]: ${p.what_they_did} WHY IT WORKED: ${p.why_it_worked} PRECONDITION: ${p.precondition} ANTI-PATTERN: ${p.anti_pattern}`,
  ).join("\n");
  return `METRICS:\n${metrics}\n\n${ladder}\n\nRECURRING THEMES:\n${themeStr}\n\nPRECEDENTS (precedent_company must be one of these):\n${playStr}`;
}

function sanitizeMoves(parsed: unknown, allowedCompanies: Set<string>): MovesResult {
  const o = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  if (o.hold === true) {
    return { hold: true, reason: typeof o.reason === "string" ? clean(o.reason) : "Not enough community signal yet to recommend a move." };
  }
  const rawMoves = Array.isArray(o.three_moves) ? o.three_moves : [];
  const three: Move[] = [];
  for (const m of rawMoves) {
    const mo = m && typeof m === "object" ? (m as Record<string, unknown>) : {};
    const company = typeof mo.precedent_company === "string" ? mo.precedent_company.trim() : "";
    const move = typeof mo.move === "string" ? clean(mo.move) : "";
    if (!move || !allowedCompanies.has(company)) continue; // honesty gate: KB companies only
    three.push({ move, precedent_company: company, why_now: typeof mo.why_now === "string" ? clean(mo.why_now) : "" });
    if (three.length >= 3) break;
  }
  const om = o.one_move_this_week && typeof o.one_move_this_week === "object" ? (o.one_move_this_week as Record<string, unknown>) : {};
  const oneMove: OneMove = {
    move: typeof om.move === "string" ? clean(om.move) : "",
    first_step: typeof om.first_step === "string" ? clean(om.first_step) : "",
    owner: typeof om.owner === "string" ? clean(om.owner) : "",
  };
  // If nothing survived the honesty gate, this is an honest hold, not a fabricated move.
  if (three.length === 0) {
    return { hold: true, reason: "The model could not ground a move in the provided precedents, so there is nothing confident to recommend yet." };
  }
  return { three_moves: three, one_move_this_week: oneMove };
}

// ─── orchestrator ────────────────────────────────────────────────────────────────

export async function runCommunityAnalyze(repo: string, deps: { supa: SupabaseClient; groqKey: string }): Promise<AnalyzeSummary> {
  const { supa, groqKey } = deps;
  if (!groqKey) throw new Error("Missing GROQ_API_KEY.");
  const loaded = await loadLatestScan(supa, repo);
  if (!loaded) throw new Error(`No scan found for ${repo}. Run: npm run scan:community -- ${repo}`);
  const { scan, tiers } = loaded;

  let groqCalls = 0;

  // Call #1: themes (skip only when there are literally no issues to cluster).
  let themes: AnalyzedTheme[] = [];
  if (scan.issues.length > 0) {
    themes = await deriveThemes(groqKey, scan.issues);
    groqCalls++;
  }

  // Retrieve the 3 most relevant KB plays deterministically.
  const motions = candidateMotions(scan, tiers, themes);
  const plays = filterCommunityPlays({ motionType: motions, stage: starStage(scan.starsTotal) }, 3);
  const allowed = new Set(plays.map((p) => p.company));

  // Call #2: moves (always runs; the model may honestly hold).
  const rawMoves = await groqJson(groqKey, MODEL_120B, MOVES_SYSTEM, buildMovesUser(scan, tiers, themes, plays), 0.4, 1200);
  groqCalls++;
  const moves = sanitizeMoves(rawMoves, allowed);

  // Persist themes (replace ingest's label-themes with the LLM themes + real URLs).
  await supa.from("devsignal_community_themes").delete().eq("scan_id", scan.id);
  if (themes.length) {
    const { error } = await supa.from("devsignal_community_themes").insert(
      themes.map((t) => ({ scan_id: scan.id, theme: t.theme, count: t.count, example_urls: t.exampleUrls })),
    );
    if (error) throw new Error(`themes insert failed: ${error.message}`);
  }

  // Persist the analysis jsonb on the scan row.
  const analysis = { generatedAt: new Date().toISOString(), model: MODEL_120B, themes, moves, playsUsed: plays.map((p) => p.company) };
  const { error: upErr } = await supa.from("devsignal_community_scans").update({ analysis }).eq("id", scan.id);
  if (upErr) throw new Error(`analysis update failed: ${upErr.message}`);

  return { repo: scan.repo, scanId: scan.id, themes, moves, playsUsed: plays.map((p) => p.company), groqCalls };
}
