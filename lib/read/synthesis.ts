// Synthesis — turns the gathered signals into the read's written verdict.
//
// One LLM call (Groq by default, via the router) reusing the product's GTM voice.
// It paraphrases each mention (NEVER verbatim) and tags sentiment, names the
// category, writes the answer-first diagnosis + mention insight, finds the gaps,
// and names the one move. To guarantee no fabricated links, the model paraphrases
// mentions BY INDEX and we reconstruct each mention from our own url/source/date —
// the model never invents a URL. Degrades to an honest, non-fabricated fallback.

import { route, parseJSON, GTM_PERSONA, ANTI_GENERIC } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import { GTM_FUNDAMENTALS } from "@/lib/knowledge/gtm-fundamentals";
import type { ReadMention, ReadAbsence, ReadSentiment, ReadChallenge } from "./types";
import type { RawMention } from "./mentions";

export interface SynthesisInput {
  fullName: string;
  displayName: string;
  language: string;
  topics: string[];
  description: string;
  stats: { stars: number; forks: number; externalContributors: number; downloads?: string; starsDelta30d?: number };
  companies: { name: string; count: number }[];
  rawMentions: RawMention[];
  hasPackage: boolean;
  packageEcosystem?: string | null;
  // richer signals from the expanded pipeline
  communityLinks: { platform: string; label: string }[];
  githubDiscussions: { totalCount: number; topTitles: string[] };
  stackoverflow: { questionCount: number; topQuestions: string[] };
  // website-anchored signals (the read may have NO repo at all)
  websiteText?: string;                 // the company's own site, read via Jina (public positioning)
  deckText?: string;                    // their deck / positioning doc (how THEY describe themselves)
  competitorProfiles?: { name: string; positioning: string }[]; // competitor sites, read via Jina
  readContext?: string;                 // founder's self-reported GTM playbook + metrics (first-party)
  caseStudies?: string;                 // pre-formatted real GTM case studies (with sources) to reason from
}

export interface ReadSynthesis {
  category: string;
  diagnosis: { headline: string; oneLiner: string; challenge: ReadChallenge };
  mentions: ReadMention[];
  mentionInsight: string;
  absences: ReadAbsence[];
  firstMove: string;
}

const SENTIMENTS: ReadSentiment[] = ["pos", "neg", "neutral"];

export async function synthesizeRead(input: SynthesisInput): Promise<ReadSynthesis> {
  const system = `${GTM_PERSONA}\n\n${ANTI_GENERIC}\n\n${GTM_FUNDAMENTALS}\n\n${UNTRUSTED_GUARD}

You are writing "the read" — a fast, answer-first take on a company's go-to-market, from public signals only. Lead with the verdict. Use the real numbers. Be specific and honest: when a signal is missing, say so plainly; never invent companies, mentions, or links.

Sources rule (critical): you may be given the company's own WEBSITE text (their public positioning), their DECK text (how they describe themselves), and COMPETITOR site text. Blend ALL of these with the GitHub/web signals into ONE read, and attribute honestly ("your site leads with X", "your deck claims Y", "the market talks about Z", "a competitor positions on W"). When a deck is present, lead the oneLiner with the gap between how they describe themselves and how the market and their own site actually read. When there is NO repo, do not mention GitHub stars, forks, or repositories at all — work from the website, deck, competitors, and mentions.

Paraphrasing rule (critical): the mentions are third-party text. Rewrite each into a short neutral paraphrase in your own words. NEVER reproduce a sentence verbatim. Capture what was said and the stance, not the wording.

Relevance rule (critical): a mention is relevant only if it is clearly about THIS repo — its name used in its real domain (the language/topics above). Short or generic names collide ("ky" the HTTP client vs "Kentucky"; "Hello-World" the demo vs the generic phrase). For EACH mention set "relevant": false when it is a coincidental or unrelated match (a place, person, generic phrase, or different product); those are dropped. When in doubt, mark it false. Better to return fewer real mentions than one wrong one. If none are relevant, every mention is relevant:false and mentionInsight must say plainly that there are no on-topic mentions yet.

Diagnosis rule (critical): the UI already shows a stat strip (stars, forks, external contributors, downloads). NEVER restate those counts in the headline or oneLiner — the reader can see them. The headline names the gap or tension worth acting on, not a compliment ("Strong pull, soft activation" names a gap; "Strong early traction" is just praise). The oneLiner is ONE sharp sentence that delivers an insight the numbers alone don't reveal (what the signals mean together), not a recap of them.

Case-study rule: if RELEVANT CASE STUDIES are provided, you may ground the firstMove or the diagnosis in what a named company actually did. When you do, name the company and keep it specific to this repo's situation. Any specific company, play, or stat you cite MUST come from the provided CASE STUDIES — do NOT bring in named examples from your own memory. These are real, sourced examples; never invent a company, a play, or an outcome. Stage rule: if the founder's funding stage is given in their context, prefer comparable-stage precedent and adapt any much-larger-company play to their scale; never recommend a motion they cannot run at their stage (a seed team cannot run a Datadog land-and-expand). Metric rule: a case may carry stage, a before/after number, a benchmark, and how long the play took (in [square brackets]). When the founder shares a real number, compare it to the cited precedent's before/after AND the stage benchmark, say plainly whether it is healthy FOR THEIR STAGE, and name how long the comparable play took. Never invent a number; if you have no benchmark, say the number is context you cannot yet grade.

First-move rule (critical): firstMove is ONE concrete action derived from the single strongest item in "absences" (or the clearest gap in the signals). Name the specific artifact — the page, comparison, registry, or channel — and reference real names from the data (competitors, the category, a registry). FORBIDDEN as vague filler: "improve SEO", "increase visibility", "raise awareness", "reach a broader audience", "grow the community", "engage users". If absences names "No 'X vs Y' comparison page", firstMove publishes that page and names the actual X and Y.

Absences from structured signals (use when relevant, don't force all):
- communityLinks is empty and stars > 500 → candidate absence: "No linked community platform (Slack or Discord)" (type: "channel")
- rawMentions has no YouTube or dev.to sources and stars > 300 → candidate absence: "No tutorial or dev.to content" (type: "channel")
- communityLinks has Slack/Discord → mention this as a positive signal in mentionInsight when community is part of the diagnosis (don't invent if irrelevant)

Stack Overflow rule (2026): SO is a declining channel — developers now ask LLMs; new tool-specific questions are rare platform-wide.
- NEVER make SO the diagnosis, an absence item, or the firstMove
- NEVER recommend "build a Stack Overflow presence" or "add a Stack Overflow tag"
- SO questions about this tool are weak supporting evidence of usage patterns only; may appear in mentionInsight at most
- For support or discoverability gaps, cite GitHub Discussions, Reddit, or Discord instead

Founder-input rule (critical): when the provided context includes the founder's own words (their stated challenge, what worked, what did not, their goal), that is first-party truth and outranks your inference. Use their stated challenge as the diagnosis enum unless the public signals clearly contradict it, in which case name the gap between what they feel and what the data shows. Never put a channel they said FAILED in the firstMove; build on what they said worked, and aim the firstMove at their stated goal.

Challenge-first rule (critical): FIRST classify the single main gap into one of the 7 challenge enums — that is your anchor. THEN write headline as a specific, concrete expression of that exact enum for this repo. The headline derives from the enum; they cannot diverge. Committing to "search" then writing a headline about community or awareness is invalid.
Enum meanings:
- "awareness"      — product is largely unknown; no brand recognition in its space
- "search"         — not discoverable in relevant searches or registries
- "community"      — no active developer community yet
- "activation"     — stars/downloads present but converting them to active usage is weak
- "prioritization" — many companies watching; unclear which accounts to pursue first
- "intent"         — accounts visible but no signal on readiness to adopt/buy
- "competitive"    — losing ground to a named competitor in the same category
Pick exactly one. Your headline must be a specific instance of that enum's category for this repo.`;

  const companyLine = input.companies.length
    ? input.companies.slice(0, 12).map((c) => `${c.name}${c.count > 1 ? ` (${c.count})` : ""}`).join(", ")
    : "none resolved";

  const mentionsBlock = input.rawMentions.length
    ? fenceUntrusted(input.rawMentions.map((m, i) => `[${i}] (${m.source}) ${m.text.slice(0, 280)}`).join("\n"))
    : "none found";

  const pkg = input.hasPackage ? `yes (${input.packageEcosystem ?? "registry"})${input.stats.downloads ? `, ${input.stats.downloads}` : ""}` : "no package detected";

  const soLine = input.stackoverflow.questionCount > 0
    ? `${input.stackoverflow.questionCount} questions${input.stackoverflow.topQuestions.length ? `; top: "${input.stackoverflow.topQuestions[0]}"` : ""}`
    : "none found";
  const discLine = input.githubDiscussions.totalCount > 0
    ? `${input.githubDiscussions.totalCount} total${input.githubDiscussions.topTitles.length ? `; recent: "${input.githubDiscussions.topTitles[0]}"` : ""}`
    : "not enabled or empty";
  const communityLine = input.communityLinks.length
    ? input.communityLinks.map((l) => l.label).join(", ")
    : "none detected";

  // GitHub block only when there are real repo signals (a website-only read has none).
  const hasGh = input.stats.stars > 0 || input.stats.forks > 0 || input.companies.length > 0;
  const githubBlock = hasGh ? `Stars: ${input.stats.stars.toLocaleString("en-US")}${typeof input.stats.starsDelta30d === "number" ? ` (+${input.stats.starsDelta30d} in 30d)` : ""} | Forks: ${input.stats.forks.toLocaleString("en-US")} | External contributors: ${input.stats.externalContributors}
Package: ${pkg}
Companies behind recent stars: ${companyLine}
Stack Overflow: ${soLine}
GitHub Discussions: ${discLine}
Community links in README: ${communityLine}
` : "";
  const websiteBlock = input.websiteText ? `Your website (public positioning):\n${fenceUntrusted(input.websiteText.slice(0, 2500))}\n` : "";
  const deckBlock = input.deckText ? `Your deck (how you describe yourself):\n${fenceUntrusted(input.deckText.slice(0, 2500))}\n` : "";
  const competitorBlock = input.competitorProfiles?.length
    ? `Competitor positioning (from their own sites):\n${fenceUntrusted(input.competitorProfiles.map((c) => `- ${c.name}: ${c.positioning.slice(0, 400)}`).join("\n"))}\n`
    : "";
  // First-party context the founder typed in (what's worked, the real numbers). Not
  // fenced — it's their own truth, and the diagnosis + move should ground in it.
  const contextBlock = input.readContext ? `Founder's own context (self-reported, weight it heavily):\n${input.readContext}\n` : "";
  const caseBlock = input.caseStudies ? `RELEVANT CASE STUDIES (real, sourced — ground the move in one when it fits, name the company):\n${input.caseStudies}\n` : "";

  const user = `Subject: ${input.displayName} — ${input.fullName}
Language: ${input.language || "n/a"} | Topics: ${input.topics.slice(0, 8).join(", ") || "none"}
What they sell: ${input.description || "none"}
${githubBlock}${contextBlock}${caseBlock}${websiteBlock}${deckBlock}${competitorBlock}Mentions (paraphrase each BY INDEX, never verbatim; sources include HN, Reddit, dev.to, Lobsters, YouTube):
${mentionsBlock}

Return ONLY this JSON (no markdown, no fences):
{
  "category": "short noun phrase for what this is, e.g. 'Change-data-capture / streaming ETL'",
  "challenge": "the enum you commit to first — awareness|search|community|activation|prioritization|intent|competitive",
  "headline": "specific expression of the chosen challenge for this repo in <= 8 words; derives from the enum, never decided independently. No trailing period",
  "oneLiner": "ONE sharp sentence (you/your) with an insight the stat strip does NOT already show. Do NOT restate star/fork/contributor/download counts",
  "mentions": [{"index": 0, "paraphrase": "neutral paraphrase in your words", "sentiment": "pos|neg|neutral", "relevant": true}],
  "mentionInsight": "one sentence naming the pattern across mentions; if none, say so honestly",
  "absences": [{"name": "No 'X vs Y' comparison page", "type": "comparison|list|registry|channel"}],
  "firstMove": "ONE concrete action from the strongest item in absences; name the specific page/comparison/registry/channel and real names. NO vague advice (improve SEO, increase visibility, reach a broader audience)"
}`;

  try {
    const resp = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      responseFormat: "json",
      maxTokens: 1600,
    });
    const raw = parseJSON<Record<string, unknown>>(resp);
    return normalize(raw, input);
  } catch (e) {
    console.warn("[read] synthesis failed, using honest fallback:", e instanceof Error ? e.message : e);
    return fallback(input);
  }
}

// Reconstruct mentions from OUR data (url/source/date) keyed by the model's
// index — the model only contributes the paraphrase + sentiment.
function normalize(raw: Record<string, unknown>, input: SynthesisInput): ReadSynthesis {
  const mentionsOut: ReadMention[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw.mentions)) {
    for (const m of raw.mentions as Record<string, unknown>[]) {
      if (m.relevant === false) continue; // model judged it a coincidental match
      const idx = Number(m.index);
      const src = input.rawMentions[idx];
      if (!src || seen.has(src.url)) continue;
      const paraphrase = String(m.paraphrase ?? "").trim();
      if (!paraphrase) continue;
      seen.add(src.url);
      const sentiment = SENTIMENTS.includes(m.sentiment as ReadSentiment) ? (m.sentiment as ReadSentiment) : undefined;
      mentionsOut.push({ source: src.source, url: src.url, snippet: paraphrase, date: src.date, sentiment });
      if (mentionsOut.length >= 6) break;
    }
  }

  const absences: ReadAbsence[] = Array.isArray(raw.absences)
    ? (raw.absences as Record<string, unknown>[])
        .filter((a) => a && typeof a.name === "string")
        // SO is a declining channel and, without STACK_EXCHANGE_API_KEY, we never
        // actually queried it, so a "no Stack Overflow questions" absence is both
        // off-guidance (see the SO rule above) and unverified. Drop it deterministically.
        .filter((a) => !/stack\s*overflow/i.test(String(a.name)))
        .map((a) => ({ name: String(a.name).slice(0, 120), type: String(a.type ?? "gap").slice(0, 24) }))
        .slice(0, 6)
    : [];

  return {
    category: String(raw.category ?? input.topics[0] ?? input.language ?? "Developer tool").slice(0, 60),
    diagnosis: {
      headline: String(raw.headline ?? "Here's your read").replace(/\.$/, "").slice(0, 120),
      oneLiner: String(raw.oneLiner ?? oneLinerFrom(input)).slice(0, 400),
      challenge: toChallenge(raw.challenge, input),
    },
    mentions: mentionsOut,
    mentionInsight: String(raw.mentionInsight ?? insightFrom(input)).slice(0, 300),
    absences,
    firstMove: String(raw.firstMove ?? firstMoveFrom(input)).slice(0, 400),
  };
}

// Honest, non-fabricated fallback when the LLM is unavailable.
function fallback(input: SynthesisInput): ReadSynthesis {
  const absences: ReadAbsence[] = [];
  if (!input.hasPackage) absences.push({ name: "Not published to a package registry", type: "registry" });
  return {
    category: input.topics[0] ?? input.language ?? "Developer tool",
    diagnosis: { headline: "Here's the read", oneLiner: oneLinerFrom(input), challenge: inferFallbackChallenge(input) },
    mentions: [],
    mentionInsight: input.rawMentions.length
      ? "We found mentions but couldn't synthesize them this run."
      : insightFrom(input),
    absences,
    firstMove: firstMoveFrom(input),
  };
}

const VALID_CHALLENGES: ReadChallenge[] = ["awareness", "search", "community", "activation", "prioritization", "intent", "competitive"];

function toChallenge(raw: unknown, input: SynthesisInput): ReadChallenge {
  if (typeof raw === "string" && VALID_CHALLENGES.includes(raw as ReadChallenge)) {
    return raw as ReadChallenge;
  }
  return inferFallbackChallenge(input);
}

function inferFallbackChallenge(input: SynthesisInput): ReadChallenge {
  if (input.companies.length >= 8) return "prioritization";
  if (input.companies.length >= 3 && input.stats.externalContributors >= 5) return "intent";
  if (input.stats.stars >= 100 && input.stats.externalContributors < 5) return "activation";
  if (!input.rawMentions.length) return "awareness";
  return "awareness";
}

function oneLinerFrom(input: SynthesisInput): string {
  const co = input.companies.length;
  return `${input.stats.stars.toLocaleString("en-US")} stars and ${input.stats.externalContributors} external contributors${co ? `, with ${co} companies behind your most recent stars` : ""}. The full read needs the written analysis, which didn't come through this time.`;
}

function insightFrom(input: SynthesisInput): string {
  return input.rawMentions.length === 0 ? "No mentions across Hacker News or Reddit yet." : "Mentions found, pattern not synthesized.";
}

function firstMoveFrom(input: SynthesisInput): string {
  if (!input.hasPackage && (input.packageEcosystem === "npm" || input.packageEcosystem === "pypi")) {
    return `Publish ${input.displayName} to ${input.packageEcosystem === "pypi" ? "PyPI" : "npm"} and link it from the README. Adoption can't compound through a registry you're not in.`;
  }
  if (input.companies.length) {
    return `Reach out to the teams already starring you (${input.companies.slice(0, 2).map((c) => c.name).join(", ")}). They've shown intent; a short, specific note beats waiting for inbound.`;
  }
  return "Create your first external signal: ship a release, write one practitioner post, and ask one user for a public note. Signals compound.";
}
