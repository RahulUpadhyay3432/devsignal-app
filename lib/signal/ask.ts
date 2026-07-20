// Ask tab — natural-language research over the user's data + web search.
// Grounds every answer in real data (internal pipeline + public web).
// Never fabricates. If the data doesn't support a claim, says so.
//
// Sources: (1) user's scored accounts + ICP from memory, (2) Tavily Q&A
// synthesis (primary), Serper SERP snippets (fallback). LLM via route().

import { tavilySearch } from "@/lib/providers/tavily";
import { serperSearch } from "@/lib/providers/serper";
import { route, parseJSON, GTM_PERSONA, ANTI_GENERIC } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import { formatPlaybook, formatMetrics, formatLearnings, formatFunding, formatCustomers, formatSitePositioning } from "./context-format";
import { retrieveCaseStudies, formatCaseStudies } from "@/lib/knowledge/retrieve";
import { GTM_FUNDAMENTALS } from "@/lib/knowledge/gtm-fundamentals";
import { GTM_FRAMEWORKS } from "@/lib/knowledge/gtm-frameworks";
import { isAcademicOrInstitution, looksLikeJunkCompany } from "@/lib/signal/util";
import type { SignalMemory } from "./types";

// A real, sellable company name — not a university / institute or a junk / placeholder
// name. The SAME guards every other account surface uses (pickFunnelAccounts, feed,
// overview); the chat context was the one surface missing them, so "Gatech" / "Private"
// leaked in as "warmest accounts". Filtering here sweeps stale stored names without a migration.
const isRealCompanyName = (name: string): boolean =>
  !isAcademicOrInstitution(name) && !looksLikeJunkCompany(name);

export interface AskSource {
  title: string;
  url: string;
  snippet: string;
}

export interface AskResult {
  answer: string;
  sources: AskSource[];
  internalUsed: boolean;
  searchedWeb: boolean;
  generatedAt: string;
  steps: string[];     // real reasoning steps from accounts named in the question (Chat panel). Empty when none.
  evidence: string[];  // real signal chips for those accounts, e.g. "2 forks . keploy". Empty when none.
}

// ─── Internal context ─────────────────────────────────────────────────────────

export function buildInternalContext(mem: SignalMemory): string {
  const hasCtx = mem.playbook || mem.metrics || mem.funding || mem.learnings?.items?.length;
  if (!mem.icp && Object.keys(mem.accounts).length === 0 && !mem.baseline && !hasCtx) return "";

  const parts: string[] = [];

  // The baseline read is PRIMARY context: for a baseline-only account it's all
  // the data there is, and even after scans it carries the warm company set,
  // the diagnosis, and the move.
  if (mem.baseline) {
    const r = mem.baseline.readResult;
    const setAt = new Date(mem.baseline.setAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    parts.push(
      `BASELINE READ — ${r.repo.fullName} (${r.repo.category}${r.repo.language ? `, ${r.repo.language}` : ""}), set ${setAt}.\n` +
      `Diagnosis: ${r.diagnosis.headline} ${r.diagnosis.oneLiner}\n` +
      `Recommended first move: ${r.firstMove}`
    );

    const starCompanies = r.stargazers.companies.filter((c) => isRealCompanyName(c.name));
    if (starCompanies.length > 0) {
      const list = starCompanies
        .map((c) => (c.count > 1 ? `${c.name} (${c.count} stargazers)` : c.name))
        .join(", ");
      parts.push(
        `WARM ACCOUNTS — companies whose engineers starred ${r.repo.displayName}, ranked most-engaged first ` +
        `(of ${r.stargazers.sampled} recent stargazers, ${r.stargazers.resolved} list a company):\n${list}`
      );
    }

    if (r.mentions.length > 0) {
      parts.push(`MENTIONS:\n${r.mentions.slice(0, 8).map((m) => `- ${m.source}: ${m.snippet}`).join("\n")}`);
    }
    if (r.mentionInsight) parts.push(`Mention insight: ${r.mentionInsight}`);
    if (r.absences.length > 0) {
      parts.push(`GAPS (where ${r.repo.displayName} is missing): ${r.absences.map((a) => a.name).join("; ")}`);
    }
    const enr = mem.baseline.enrichment;
    if (enr?.competitors?.length) parts.push(`Competitors the user named: ${enr.competitors.join(", ")}.`);
    if (enr?.icp?.trim()) parts.push(`User's stated ICP: ${enr.icp.trim()}`);
  }

  if (mem.lastDelta) {
    const d = mem.lastDelta;
    const at = new Date(d.snapshotAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    if (d.isQuiet) {
      parts.push(`SINCE LAST RESCAN (${at}): quiet — no new signals.`);
    } else {
      const bits = [
        d.starsDelta > 0 ? `+${d.starsDelta} stars` : null,
        (() => { const nc = d.newCompanies.filter(isRealCompanyName); return nc.length > 0 ? `${nc.length} new compan${nc.length === 1 ? "y" : "ies"} (${nc.slice(0, 5).join(", ")})` : null; })(),
        d.newMentions.length > 0 ? `${d.newMentions.length} new mention${d.newMentions.length === 1 ? "" : "s"}` : null,
        d.resolvedAbsences.length > 0 ? `gap closed: ${d.resolvedAbsences[0]}` : null,
      ].filter(Boolean).join("; ");
      parts.push(`SINCE LAST RESCAN (${at}): ${d.digestSentence ?? bits}${d.digestSentence && bits ? ` (${bits})` : ""}`);
    }
  }

  if (mem.icp) {
    parts.push(
      `ICP: "${mem.icp.description || "not set"}". Keywords: ${mem.icp.keywords.slice(0, 8).join(", ") || "none"}. Repo: ${mem.icp.repo || "none"}.`
    );
  }

  const accounts = Object.values(mem.accounts).filter((a) => isRealCompanyName(a.name));
  if (accounts.length > 0) {
    const open = accounts.filter((a) => a.status !== "dismissed" && a.status !== "won");
    const warm = open.filter((a) => a.tier === "warm");
    const inProgress = open.filter((a) => a.status === "pursued" || a.status === "contacted");
    const won = accounts.filter((a) => a.status === "won");

    parts.push(
      `Pipeline: ${open.length} open (${warm.length} warm/engaging, ${inProgress.length} in-progress). ${won.length} won.`
    );

    const top = [...open].sort((a, b) => b.score - a.score).slice(0, 12);
    const lines = top.map((a) => {
      const ev = (a.evidence ?? [])
        .slice(0, 3)
        .map((e) => `${e.label}${e.detail ? ` (${e.detail.split(" ")[0]})` : ""}`)
        .join("; ");
      return `- ${a.name} | score ${a.score} | ${a.tier} | ${a.status} | ${ev || "no evidence"} | kw: ${a.matchedKeywords.slice(0, 3).join(", ") || "—"}`;
    });
    parts.push(`Top accounts:\n${lines.join("\n")}`);

    if (won.length > 0) {
      parts.push(`Won: ${won.slice(0, 5).map((a) => a.name).join(", ")}`);
    }
  }

  if (mem.scanCount > 0) {
    const lastScan = mem.lastScanAt
      ? new Date(mem.lastScanAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
      : "unknown";
    parts.push(`Scans: ${mem.scanCount}. Last: ${lastScan}.`);
  }

  // The user's own context: their stage, what they told us works, the real numbers,
  // and the durable things we've learned about them. First-party truth — weight it.
  const funding = formatFunding(mem.funding);
  if (funding) parts.push(`THEIR STAGE: ${funding}. Tailor advice to this stage; do not recommend a motion they cannot run yet.`);
  const playbook = formatPlaybook(mem.playbook);
  if (playbook) parts.push(`THEIR GTM PLAYBOOK (self-reported):\n${playbook}`);
  const metrics = formatMetrics(mem.metrics);
  if (metrics) parts.push(`THEIR METRICS (self-reported):\n${metrics}`);
  const learnings = formatLearnings(mem.learnings);
  if (learnings) parts.push(`WHAT WE'VE LEARNED ABOUT THEM (from past chats + feedback):\n${learnings}`);
  const customers = formatCustomers(mem.customers);
  if (customers) parts.push(`THEIR CUSTOMERS (already won):\n${customers}`);
  const positioning = formatSitePositioning(mem.sitePositioning);
  if (positioning) parts.push(positioning);

  return parts.join("\n\n");
}

// ─── Real reasoning steps (Chat panel) ────────────────────────────────────────
// Deterministic, no LLM: find the accounts NAMED in the question and emit honest
// signal observations from their real evidence. Never scores, never precedent.
// No account named -> empty (the Chat panel + evidence chips stay hidden).

function buildReasoning(question: string, mem: SignalMemory): { steps: string[]; evidence: string[] } {
  const accounts = Object.values(mem.accounts ?? {});
  const referenced = accounts
    .filter((a) => {
      if (!a.name || a.name.length < 3) return false;
      const re = new RegExp(`\\b${a.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      return re.test(question);
    })
    .slice(0, 3);
  if (referenced.length === 0) return { steps: [], evidence: [] };

  const summarized = referenced.map((a) => {
    const ev = a.evidence ?? [];
    const forks = ev.filter((e) => /fork/i.test(e.source) || /fork/i.test(e.label)).length;
    const stars = ev.filter((e) => /star/i.test(e.source) || /star/i.test(e.label)).length;
    const hiring = ev.some((e) => e.kind === "hiring" || /hir/i.test(e.source) || /hir/i.test(e.label));
    const kw = (a.matchedKeywords ?? []).slice(0, 3);

    let phrase: string;
    if (forks && stars) phrase = "forked and starred your repo";
    else if (forks) phrase = "forked your repo";
    else if (stars) phrase = "starred your repo";
    else if (hiring) phrase = "hiring in your space";
    else phrase = kw.length ? `matches your keywords ${kw.join(", ")}` : "engaging your repo";

    let chip: string;
    if (forks) chip = `${forks} fork${forks > 1 ? "s" : ""} · ${a.name}`;
    else if (stars) chip = `starred · ${a.name}`;
    else if (hiring) chip = `hiring · ${a.name}`;
    else chip = `signal · ${a.name}`;

    return { name: a.name, phrase, chip, keywords: kw };
  });

  const steps: string[] = [];
  steps.push(summarized.map((s) => `${s.name} ${s.phrase}`).join("; "));
  const withKw = summarized.find((s) => s.keywords.length);
  if (withKw) steps.push(`${withKw.name} matches your keywords: ${withKw.keywords.join(", ")}`);

  return { steps, evidence: summarized.map((s) => s.chip) };
}

// ─── Should this question hit the web at all? ─────────────────────────────────
// Questions about the user's OWN data (accounts, companies, signals, moves,
// mentions, baseline) answer from memory. Web search fires ONLY on a confident
// classifier yes — so irrelevant SERP results (the "warmest accounts → Bankrate
// savings" failure) are structurally impossible. Three outcomes:
//   search          — confident the question needs external info
//   skip-confident   — confident it's about the user's own data (no offer)
//   skip-unsure      — inconclusive: answer from own data, offer the web as a follow-up
type WebDecision = "search" | "skip-confident" | "skip-unsure";

const OWN_DATA_RE = /\b(my|our)\s+(\w+\s+){0,2}(accounts?|compan(?:y|ies)|stargazers?|stars?|pipeline|mentions?|signals?|baseline|read|moves?|repo|gaps?|absences?|icp|prospects?|leads?|deltas?|warm)/i;
const OWN_DATA_LOOSE_RE = /\b(?:who(?:'s| is| are)?|which compan|what changed|what should i do|what'?s my|warmest|since last)/i;

async function decideWebSearch(question: string, hasInternalData: boolean): Promise<WebDecision> {
  if (!hasInternalData) return "search"; // nothing internal to answer from
  if (OWN_DATA_RE.test(question) || OWN_DATA_LOOSE_RE.test(question)) return "skip-confident";

  try {
    const res = await route({
      task: "classify",
      messages: [
        {
          role: "system",
          content: `You classify questions asked inside a GTM tool. The user already has internal data: a baseline read of their GitHub repo (diagnosis, recommended move), resolved stargazer companies (their warm accounts), community mentions, GTM gaps, and a scored prospect pipeline.
Return {"needsWeb": false} when the question is about the user's own data, accounts, companies, signals, pipeline, or what they should do next.
Return {"needsWeb": true} only when answering genuinely requires external public information their data cannot contain (market news, details about a specific external company, industry trends, comparisons with other products).
Respond with JSON only: {"needsWeb": true} or {"needsWeb": false}.`,
        },
        { role: "user", content: question },
      ],
      responseFormat: "json",
      maxTokens: 24,
    });
    const parsed = parseJSON<{ needsWeb?: boolean }>(res);
    if (parsed.needsWeb === true) return "search";          // confident yes → web
    if (parsed.needsWeb === false) return "skip-confident"; // confident own-data
  } catch { /* classifier unavailable — fall through to the unsure default */ }

  // Inconclusive (classifier unavailable or non-boolean): never web search on a
  // guess. Answer from own data and offer the web as an explicit follow-up.
  return "skip-unsure";
}

// ─── Web search ───────────────────────────────────────────────────────────────

async function webSearch(question: string): Promise<{ sources: AskSource[]; searchedWeb: boolean }> {
  const tavilyKey = process.env.TAVILY_API_KEY;
  const serperKey = process.env.SERPER_API_KEY;

  // Tavily: Q&A synthesis — best for targeted questions, gives pre-synthesized context
  if (tavilyKey) {
    try {
      const r = await tavilySearch(question, tavilyKey, {
        searchDepth: "basic", // basic = faster (~1-2s); answer quality is still good
        includeAnswer: true,
        maxResults: 6,
      });
      const sources: AskSource[] = r.results
        .filter((s) => s.score > 0.25)
        .slice(0, 6)
        .map((s) => ({ title: s.title, url: s.url, snippet: s.content.slice(0, 240) }));
      return { sources, searchedWeb: true };
    } catch (err) {
      console.warn("[ask] Tavily failed, trying Serper:", err instanceof Error ? err.message : err);
    }
  }

  // Serper: fallback — raw SERP snippets
  if (serperKey) {
    try {
      const r = await serperSearch(question, serperKey, { num: 6 });
      const sources: AskSource[] = r.organic.slice(0, 6).map((s) => ({
        title: s.title,
        url: s.link,
        snippet: s.snippet,
      }));
      return { sources, searchedWeb: true };
    } catch (err) {
      console.warn("[ask] Serper failed:", err instanceof Error ? err.message : err);
    }
  }

  return { sources: [], searchedWeb: false };
}

// ─── LLM synthesis ───────────────────────────────────────────────────────────

const ASK_SYSTEM = `${GTM_PERSONA}

You answer specific questions for a founder about their prospect pipeline, market, and GTM strategy.
You have three sources:
1. INTERNAL DATA: the founder's actual data — their baseline read (diagnosis, warm stargazer companies, mentions, gaps, recommended move), scored accounts, ICP, scan history, self-reported playbook + metrics, and what we've learned about them. This is PRIMARY.
2. CASE STUDIES: real, sourced GTM stories from comparable companies, when relevant to the question. Use them to back a recommendation with what actually worked.
3. WEB SEARCH: recent public search results, present only when the question needs external info.

${ANTI_GENERIC}

${UNTRUSTED_GUARD}

GROUNDING RULES:
- INTERNAL DATA IS PRIMARY. Questions about the user's accounts, companies, signals, mentions, or moves are answered entirely from it. "Warmest accounts" means the stargazer companies and warm pipeline accounts in the data — nothing else.
- For internal claims: say "your read shows..." or "your accounts include..." — never pass internal data off as external fact.
- For external claims: reference the source ("according to [domain]..." or "based on recent coverage...").
- If the internal data lacks what's asked, say so plainly ("no data on that yet") and name the one action that would produce it (run a scan in Signals, set a baseline, rescan). Do NOT pad the answer with unrelated web results.
- Never fabricate company names, metrics, people, or facts. If a specific detail isn't in the data, don't invent it.
- CASE STUDIES are real and sourced. When you draw on one to back advice, name the company and cite its source URL. Any specific company, play, or stat you cite MUST come from CASE STUDIES or INTERNAL DATA — do NOT bring in named examples from your own memory (you may give general GTM principles without attributing them). Never invent a case, a play, or an outcome.
- A case may carry stage, a before/after number, a benchmark, and how long the play took (in [square brackets]). When the user shares a real metric (activation, NRR, reply rate, signups, MRR), compare it to a cited precedent's before/after AND the stage benchmark, say plainly whether it is healthy FOR THEIR STAGE, and name how long the comparable play took. Prefer a comparable-stage precedent over a category-only match. Never invent a number; if you have no benchmark, say the number is context you cannot yet grade.
- Separate internal vs. external knowledge clearly when both are relevant.

FORMAT:
- Lead with the single most useful insight. One confident sentence.
- Then elaborate: 2-3 short paragraphs. Plain prose, no headers, no asterisks, no bullet points.
- Close with one concrete next move (a single verb phrase like "Reach out to..." or "Check...").
- Max ~250 words total. Density over length.`;

// The GTM frameworks + fundamentals (~2.7k tokens) only help strategy / metric /
// motion / positioning questions. A pure pipeline lookup ("who are my warmest
// accounts", "what changed since last time") is answered straight from the data, so we
// append this block ONLY on the strategic path and save the tokens on the common case.
const ASK_STRATEGY_BLOCK = `${GTM_FUNDAMENTALS}\n\n${GTM_FRAMEWORKS}`;

// Conservative: keep the frameworks by default; strip them ONLY when the question is
// clearly a data lookup with no strategy/metric cue, so strategic quality is never lost.
function isPureLookup(question: string): boolean {
  const q = question.trim().toLowerCase();
  const strategyCue = /\b(strateg|motion|plg|sales.?led|positio|pric|nrr|grr|ltv|cac|payback|churn|activation|retention|funnel|moat|categ|expansion|benchmark|healthy|gtm|go.?to.?market|convert|outbound|inbound|channel|should i|should we|how do|how should|why)\b/.test(q);
  if (strategyCue) return false;
  return /\b(who|which|what changed|what'?s new|what'?s my|warmest|coldest|list|show me|since last|gone quiet|top account)\b/.test(q);
}

// ─── Intent guard: greetings / small-talk / "what can you do" ────────────────────
// Without this, EVERY message (even "hey") runs the full GTM synthesis, so a greeting
// gets a strategy dump. Deterministic (no LLM, mirrors plan-job's preClassify): strip a
// leading greeting / thanks / filler cluster; if nothing substantive remains, it is
// smalltalk. A real question that merely starts with a greeting ("hey what changed?")
// keeps its content and falls through to "gtm", so the pipeline still fires.
type MessageKind = "greeting" | "smalltalk" | "capability" | "gtm";

function classifyMessage(raw: string): MessageKind {
  const q = raw.trim().toLowerCase();
  if (!q) return "gtm";
  if (/^(what can you do|what do you do|who are you|what are you|how do you work|how does this work|what can i ask|what should i ask|help)\b[?.! ]*$/.test(q)) return "capability";
  const stripped = q
    .replace(/[!?.,]+/g, " ")
    .replace(/\b(hey+|hi+|hello+|yo+|sup|wassup|whats up|what's up|howdy|hiya|heya|gm|good (morning|afternoon|evening)|greetings)\b/g, " ")
    .replace(/\b(thanks|thank you|thank u|thx|ty|cheers|ok|okay|kk|cool|nice|great|awesome|got it|gotcha|no worries|np|sounds good)\b/g, " ")
    .replace(/\b(devsignal|there|man|dude|bro|buddy|team|please|pls|hey there)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  if (stripped.length === 0) {
    return /\b(thanks|thank|thx|ty|cheers|ok|okay|kk|cool|nice|great|awesome|got it|gotcha|np|sounds good)\b/.test(q) ? "smalltalk" : "greeting";
  }
  return "gtm";
}

// The learning distiller only makes sense for a real GTM question, not a greeting /
// smalltalk / capability message (runAsk answers those deterministically). Exported so
// the ask route can skip the distill classify call on those.
export function shouldLearnFrom(question: string): boolean {
  return classifyMessage(question) === "gtm";
}

// The warmest open account by score (deterministic, no fabrication). null when none.
function topAccountName(mem: SignalMemory): string | null {
  const open = Object.values(mem.accounts ?? {}).filter((a) => a.status !== "won" && a.status !== "dismissed");
  if (!open.length) return null;
  return open.slice().sort((a, b) => b.score - a.score)[0]?.name ?? null;
}

// A short, warm, deterministic reply for a non-GTM message. References real memory
// lightly (repo name, warmest account) and NEVER dumps strategy. No em-dashes.
function conversationalReply(kind: MessageKind, mem: SignalMemory): string {
  const repo = mem.baseline?.readResult?.repo?.displayName?.trim();
  const forRepo = repo ? ` for ${repo}` : "";
  const top = topAccountName(mem);
  if (kind === "capability") {
    return `I keep a live read on your pipeline${forRepo}. Ask me things like: who are my warmest accounts, what changed since my last scan, how should I approach ${top || "a specific account"}, or draft a message to one of them.`;
  }
  if (kind === "smalltalk") {
    return top
      ? `Anytime. Want to look at ${top} next, or see what has moved since your last scan?`
      : `Anytime. Ask me about any account, or what has changed since your last scan.`;
  }
  // greeting
  return `Hey. I keep a live read on your pipeline${forRepo}. Ask me about any account, or what has changed since your last scan.${top ? ` Want to start with ${top}?` : ""}`;
}

// ─── Entry point ──────────────────────────────────────────────────────────────

export async function runAsk(question: string, mem: SignalMemory): Promise<AskResult> {
  const now = new Date().toISOString();

  // Intent guard FIRST: a greeting / thanks / "what can you do" gets a short
  // conversational reply, never the GTM strategy pipeline. Empty steps/evidence/sources
  // so the Chat UI renders it cleanly (no reasoning card, no draft action).
  const kind = classifyMessage(question);
  if (kind !== "gtm") {
    return {
      answer: conversationalReply(kind, mem),
      sources: [],
      internalUsed: false,
      searchedWeb: false,
      generatedAt: now,
      steps: [],
      evidence: [],
    };
  }

  const internalCtx = buildInternalContext(mem);
  const internalUsed = internalCtx.length > 0;
  const { steps, evidence } = buildReasoning(question, mem);

  // Retrieve real, sourced case studies relevant to the question + the user's gap.
  const cat = mem.baseline?.readResult.repo.category ?? mem.icp?.description ?? "";
  const caseBlock = formatCaseStudies(
    await retrieveCaseStudies(`${question} ${cat}`, { k: 3, challenge: mem.baseline?.readResult.diagnosis.challenge }).catch(() => []),
  );

  const decision = await decideWebSearch(question, internalUsed);
  const { sources, searchedWeb } = decision === "search"
    ? await webSearch(question)
    : { sources: [] as AskSource[], searchedWeb: false };

  const webBlock =
    sources.length > 0
      ? sources.map((s, i) => `[${i + 1}] ${s.title}\nURL: ${s.url}\nSnippet: ${s.snippet}`).join("\n\n")
      : decision === "search"
        ? "No web results available."
        : "Web search not used — answer from INTERNAL DATA only.";

  // On the inconclusive path we deliberately did NOT search. Answer from own
  // data, then offer the web as an explicit follow-up the user can opt into.
  const closer = decision === "skip-unsure"
    ? `CLOSING INSTRUCTION (override the default next-move closer): answer fully from INTERNAL DATA, then end with exactly this line on its own and nothing after it: "Want me to also check the web for this?"`
    : null;

  const userPrompt = [
    internalCtx
      ? `INTERNAL DATA (founder's pipeline):\n${fenceUntrusted(internalCtx)}`
      : "INTERNAL DATA: No data yet, user has not run a read or a scan.",
    ...(caseBlock ? [`CASE STUDIES (real, sourced — cite the company + source if you use one):\n${caseBlock}`] : []),
    `WEB SEARCH RESULTS:\n${fenceUntrusted(webBlock)}`,
    `QUESTION: ${question}`,
    ...(closer ? [closer] : []),
  ].join("\n\n---\n\n");

  // Frameworks ride only the strategic path; a pure lookup uses the lean base prompt.
  const systemPrompt = isPureLookup(question) ? ASK_SYSTEM : `${ASK_SYSTEM}\n\n${ASK_STRATEGY_BLOCK}`;

  const res = await route({
    task: "synthesize",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    responseFormat: "text",
    maxTokens: 500,
  });

  // Guarantee the offer is present even if the model drops it.
  let answer = res.content.trim();
  if (decision === "skip-unsure" && !/check the web/i.test(answer)) {
    answer += "\n\nWant me to also check the web for this?";
  }

  return {
    answer,
    sources,
    internalUsed,
    searchedWeb,
    generatedAt: now,
    steps,
    evidence,
  };
}

// ─── Continuous learning: distil durable facts from a chat exchange ──────────────
// The learning loop the user asked for — runs after each answer (in the ask route)
// and persists to mem.learnings so future chats stay consistent. Conservative:
// 0-2 durable, user-specific facts only, never generic advice.
export async function distillLearnings(question: string, answer: string): Promise<string[]> {
  try {
    const res = await route({
      task: "classify",
      messages: [
        {
          role: "system",
          content: `You extract DURABLE facts about THIS founder/company worth remembering for future conversations: their market, ICP, what they sell, channels they have tried (what worked or failed), constraints, and stated preferences. Ignore one-off question phrasing and any generic advice in the answer. Write each as a short third-person fact (<= 18 words), specific to them. Return JSON only: {"learnings": ["..."]} with 0-2 items, empty when nothing durable was revealed.`,
        },
        { role: "user", content: fenceUntrusted(`Q: ${question}\nA: ${answer}`) },
      ],
      responseFormat: "json",
      maxTokens: 200,
    });
    const parsed = parseJSON<{ learnings?: string[] }>(res);
    return (Array.isArray(parsed.learnings) ? parsed.learnings : [])
      .map((s) => String(s).trim())
      .filter((s) => s.length > 3)
      .slice(0, 2);
  } catch {
    return [];
  }
}

// Convert a per-answer reaction into a durable preference learning (templated, no LLM).
export function feedbackLearning(verdict: "helpful" | "not-useful", why: string): string | null {
  const w = why.trim().slice(0, 120);
  if (verdict === "not-useful") return w ? `Wants answers that address: ${w}` : "Prefers more specific, actionable answers (marked one unhelpful).";
  return w ? `Values answers like: ${w}` : null;
}
