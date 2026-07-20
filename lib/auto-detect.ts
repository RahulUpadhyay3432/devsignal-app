// Auto-Detection Engine
// Phase 1 of the DevSignal data flow (spec § 3).
// Runs in ~2-3 seconds; no LLM key required for basic detection.

import type { AutoDetectResult, DeveloperPersona, PackageEcosystem } from "./types";
import { parseRepoUrl, fetchRepoMetadata, fetchReadme } from "./github";
import type { LLMConfig } from "./llm";
import { extractKeywords } from "./llm";
import { fetchWithRetry } from "./fetch-retry";

// ─── Timeout helper ───────────────────────────────────────────────────────────
// Race a promise against a deadline so a slow dependency can't blow the
// auto-detect latency budget. The rejected promise is caught by the caller.

function withTimeout<T>(p: Promise<T>, ms: number, message = "timed out"): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), ms)),
  ]);
}

// ─── Ecosystem inference ─────────────────────────────────────────────────────

export function inferEcosystem(language: string | null): PackageEcosystem {
  if (!language) return "unknown";
  const map: Record<string, PackageEcosystem> = {
    JavaScript: "npm",
    TypeScript: "npm",
    Python: "pypi",
    Rust: "crates",
    Go: "go",
    Java: "maven",
    Kotlin: "maven",
    Scala: "maven",
  };
  return map[language] ?? "unknown";
}

// ─── README regex extractors ─────────────────────────────────────────────────

export function extractDiscordInvite(readme: string): string | null {
  const m = readme.match(
    /https?:\/\/(?:www\.)?(?:discord\.gg|discord\.com\/invite)\/([a-zA-Z0-9-]+)/i
  );
  return m ? m[0] : null;
}

export function extractTwitterHandle(readme: string): string | null {
  // Match twitter.com/handle or x.com/handle — exclude intent/share/home
  const twitterUrl = readme.match(
    /https?:\/\/(?:www\.)?(?:twitter|x)\.com\/([a-zA-Z0-9_]{1,15})(?:[?\/\s"'\)#]|$)/i
  );
  if (twitterUrl?.[1] && !["intent", "share", "home", "i"].includes(twitterUrl[1])) {
    return `@${twitterUrl[1]}`;
  }
  return null;
}

export function extractSlackUrl(readme: string): string | null {
  const m = readme.match(/https?:\/\/[a-zA-Z0-9-]+\.slack\.com\/[^\s"'\)>]*/i);
  return m ? m[0] : null;
}

export function extractDocsUrl(readme: string, homepage: string | null): string | null {
  // Prefer homepage if it's not GitHub itself
  if (homepage && !homepage.includes("github.com")) return homepage;
  const m = readme.match(
    /https?:\/\/[^\s"'\)>]*(?:docs?|documentation|readthedocs|gitbook|docusaurus)[^\s"'\)>]*/gi
  );
  return m?.[0]?.replace(/[.,;)>\]]+$/, "") ?? null;
}

export function extractNpmPackageName(readme: string, repoName: string): string | null {
  // npm install / npm i / yarn add / pnpm add
  const install = readme.match(
    /(?:npm\s+(?:install|i)|yarn\s+add|pnpm\s+(?:install|add))\s+([\w@][\w@/.-]*)/i
  );
  if (install?.[1]) return install[1].split(/\s/)[0];

  // shields.io npm badge
  const badge = readme.match(/shields\.io\/npm\/v\/([^\/\s"'\)>]+)/i);
  if (badge?.[1]) return badge[1];

  // npmjs.com package link
  const link = readme.match(/npmjs\.com\/package\/([\w@][^\s"'\)>\/]*)/i);
  if (link?.[1]) return link[1];

  // fallback to repo name
  return repoName || null;
}

export function extractPyPIPackageName(readme: string, repoName: string): string | null {
  // pip install / pip3 install / python -m pip install
  const pip = readme.match(/pip(?:3)?\s+install\s+([\w][\w.-]*)/i);
  if (pip?.[1]) return pip[1];

  // shields.io pypi badge
  const badge = readme.match(/shields\.io\/pypi\/v\/([^\s"'\)\/]+)/i);
  if (badge?.[1]) return badge[1];

  // pypi.org project link
  const link = readme.match(/pypi\.(?:org|python\.org)\/project\/([^\s"'\)\/]+)/i);
  if (link?.[1]) return link[1];

  return repoName.toLowerCase().replace(/[^a-z0-9-]/g, "-") || null;
}

export function extractCompetitorMentions(readme: string): string[] {
  const patterns = [
    /\balternative\s+to\s+([A-Za-z0-9][\w.-]*)/gi,
    /\bunlike\s+([A-Za-z0-9][\w.-]*)/gi,
    /\bcompared\s+to\s+([A-Za-z0-9][\w.-]*)/gi,
    /\bvs\.?\s+([A-Za-z0-9][\w.-]*)/gi,
    /\bmigrate\s+from\s+([A-Za-z0-9][\w.-]*)/gi,
    /\binstead\s+of\s+([A-Za-z0-9][\w.-]*)/gi,
  ];
  const found = new Set<string>();
  for (const re of patterns) {
    for (const match of readme.matchAll(re)) {
      const name = match[1];
      if (name && name.length > 1 && name.length < 30 && /^[A-Za-z]/.test(name)) {
        found.add(name.toLowerCase());
      }
    }
  }
  return Array.from(found).slice(0, 5);
}

// ─── Fallback inference (no LLM required) ────────────────────────────────────

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "for", "and", "or", "but", "in", "on", "at",
  "to", "from", "with", "by", "of", "that", "this", "it", "be", "has",
  "have", "are", "was", "were", "will", "can", "as", "into", "via",
  "your", "our", "their", "you", "we", "its", "not", "also", "any",
  "all", "new", "more", "when", "what", "how", "why", "which", "both",
]);

function extractKeywordsFromMetadata(
  repoName: string,
  description: string,
  topics: string[],
  language: string | null
): string[] {
  const kws = new Set<string>();

  // Topics are the best source — already curated by the maintainer
  topics.slice(0, 6).forEach((t) => kws.add(t.replace(/-/g, " ")));

  // Significant words from description
  description
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP_WORDS.has(w))
    .slice(0, 4)
    .forEach((w) => kws.add(w));

  // Language
  if (language) kws.add(language.toLowerCase());

  // Repo name as a keyword
  kws.add(repoName.toLowerCase().replace(/[-_]/g, " "));

  return Array.from(kws)
    .filter((k) => k.trim().length > 1)
    .slice(0, 7);
}

function inferCategory(topics: string[], language: string | null, description: string): string {
  const all = [...topics, description].join(" ").toLowerCase();

  const CATEGORIES: [RegExp, string][] = [
    [/\b(cdc|change.data.capture|replication|debezium)\b/, "Data Integration"],
    [/\b(ci.?cd|continuous.?integration|deployment|pipeline)\b/, "CI/CD Tool"],
    [/\b(observability|monitoring|metrics|tracing|opentelemetry)\b/, "Observability"],
    [/\b(api.?gateway|proxy|reverse.?proxy|load.?balanc)\b/, "API Infrastructure"],
    [/\b(orm|database|sql|nosql|query.?builder)\b/, "Database Tooling"],
    [/\b(machine.?learning|deep.?learning|llm|ai.?model|neural)\b/, "AI/ML Framework"],
    [/\b(data.?engineering|etl|data.?pipeline|streaming|kafka|spark)\b/, "Data Engineering"],
    [/\b(kubernetes|k8s|helm|container.?orchestrat)\b/, "Cloud Native"],
    [/\b(security|oauth|saml|encryption|pentest|sast|vulnerability)\b/, "Security"],
    [/\b(testing|test.?framework|e2e.?test|unit.?test|jest|pytest)\b/, "Testing"],
    [/\b(react|vue|svelte|angular|next\.?js|frontend.?framework)\b/, "Frontend Framework"],
    [/\b(cli|command.?line|terminal.?tool|shell.?script)\b/, "CLI Tool"],
    [/\b(sdk|client.?library|api.?client)\b/, "Developer SDK"],
    [/\b(serverless|lambda|cloud.?function|edge.?function)\b/, "Serverless"],
    [/\b(graphql|rest.?api|api.?design)\b/, "API Tooling"],
    [/\b(analytics|business.?intelligence|dashboard|reporting)\b/, "Analytics"],
    [/\b(devops|infrastructure.?as.?code|automation|terraform|ansible)\b/, "DevOps"],
  ];

  for (const [pattern, category] of CATEGORIES) {
    if (pattern.test(all)) return category;
  }

  if (language === "JavaScript" || language === "TypeScript") return "JavaScript Tooling";
  if (language === "Python") return "Python Library";
  if (language === "Go") return "Go Tool";
  if (language === "Rust") return "Rust Crate";
  if (language === "Java" || language === "Kotlin") return "JVM Library";
  return "Developer Tool";
}

function inferPersona(language: string | null, topics: string[]): DeveloperPersona {
  const t = topics.join(" ").toLowerCase();

  if (/\b(machine.?learning|deep.?learning|ml|llm|ai|pytorch|tensorflow|hugging.?face)\b/.test(t)) return "ml-engineer";
  if (/\b(data.?engineering|etl|airflow|spark|dbt|data.?warehouse|bigquery|snowflake)\b/.test(t)) return "data-engineer";
  if (/\b(kubernetes|k8s|docker|devops|terraform|helm|ansible|ci.?cd|gitops|sre)\b/.test(t)) return "devops";
  if (/\b(security|auth|oauth|saml|encryption|zero.?trust|firewall|pentest)\b/.test(t)) return "security";
  if (/\b(react|vue|svelte|angular|next.?js|nuxt|css|frontend|web.?component)\b/.test(t)) return "frontend";
  if (/\b(platform|distributed|microservice|service.?mesh|grpc|event.?driven)\b/.test(t)) return "platform";

  const LANG_PERSONA: Record<string, DeveloperPersona> = {
    JavaScript: "fullstack",
    TypeScript: "fullstack",
    Python: "data-engineer",
    Go: "backend",
    Rust: "backend",
    Java: "backend",
    Kotlin: "backend",
    "C++": "backend",
    C: "backend",
    "C#": "backend",
    Ruby: "backend",
    PHP: "backend",
    Elixir: "backend",
    Erlang: "backend",
  };
  return LANG_PERSONA[language ?? ""] ?? "backend";
}

function inferSubreddits(persona: DeveloperPersona, language: string | null): string[] {
  const PERSONA_REDDITS: Record<DeveloperPersona, string[]> = {
    frontend:        ["javascript", "typescript", "reactjs", "webdev"],
    backend:         ["programming", "backend", "golang", "node"],
    devops:          ["devops", "kubernetes", "docker", "selfhosted"],
    "data-engineer": ["dataengineering", "datascience", "apachespark", "bigdata"],
    "ml-engineer":   ["MachineLearning", "deeplearning", "learnmachinelearning", "datascience"],
    fullstack:       ["webdev", "javascript", "node", "programming"],
    platform:        ["devops", "kubernetes", "sre", "programming"],
    security:        ["netsec", "cybersecurity", "devops", "programming"],
  };

  const base = PERSONA_REDDITS[persona] ?? ["programming", "opensource"];

  // Language-specific prepend
  const LANG_REDDIT: Record<string, string> = {
    Python: "python",
    Rust: "rust",
    Go: "golang",
    "C#": "csharp",
    Ruby: "ruby",
    Elixir: "elixir",
  };
  const langSub = language ? LANG_REDDIT[language] : null;
  if (langSub) return [langSub, ...base.filter((s) => s !== langSub)].slice(0, 4);
  return base.slice(0, 4);
}

// ─── Package registry checks ─────────────────────────────────────────────────

async function checkNpmPackage(name: string): Promise<boolean> {
  try {
    const res = await fetchWithRetry(
      `https://registry.npmjs.org/${encodeURIComponent(name)}`,
      { headers: { Accept: "application/json" }, next: { revalidate: 3600 } }
    );
    return res.status === 200;
  } catch {
    return false;
  }
}

async function checkPyPIPackage(name: string): Promise<boolean> {
  try {
    const res = await fetchWithRetry(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`, {
      next: { revalidate: 3600 },
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

// ─── Main entry point ────────────────────────────────────────────────────────

export async function detectFromUrl(
  repoUrl: string,
  githubPat?: string,
  llmConfig?: LLMConfig
): Promise<AutoDetectResult> {
  // 1. Parse URL
  const parsed = parseRepoUrl(repoUrl);

  // 2. Fetch repo metadata + README in parallel
  const [repo, readmeContent] = await Promise.all([
    fetchRepoMetadata(parsed.owner, parsed.repo, githubPat),
    fetchReadme(parsed.owner, parsed.repo, githubPat).catch(() => null),
  ]);

  const readme = readmeContent ?? "";

  // 3. Ecosystem + README parsing
  const ecosystem = inferEcosystem(repo.language);
  const discordInvite = readme ? extractDiscordInvite(readme) : null;
  const twitterHandle = readme ? extractTwitterHandle(readme) : null;
  const slackUrl = readme ? extractSlackUrl(readme) : null;
  const docsUrl = extractDocsUrl(readme, repo.homepage);
  const readmeCompetitors = readme ? extractCompetitorMentions(readme) : [];

  // 4. Package detection
  let packageName: string | null = null;

  if (ecosystem === "npm") {
    const extracted = readme ? extractNpmPackageName(readme, repo.name) : repo.name;
    if (extracted && (await checkNpmPackage(extracted))) {
      packageName = extracted;
    } else if (extracted !== repo.name && (await checkNpmPackage(repo.name))) {
      packageName = repo.name;
    }
  } else if (ecosystem === "pypi") {
    const extracted = readme
      ? extractPyPIPackageName(readme, repo.name)
      : repo.name.toLowerCase();
    if (extracted && (await checkPyPIPackage(extracted))) {
      packageName = extracted;
    }
  }

  // 5. Keyword extraction: LLM if available, otherwise metadata-based fallback
  let keywords: string[];
  let category: string;
  let suggestedPersona: DeveloperPersona;
  let relevantSubreddits: string[];
  let relevantSoTags: string[];
  let problemStatement: string;
  let llmCompetitors: string[] = [];

  if (llmConfig?.apiKey) {
    try {
      // Cap the LLM call so auto-detect always returns within ~2s. If the
      // model is slow, we fall back to instant metadata keywords — the full
      // report pass later runs the LLM with a generous budget anyway.
      const extracted = await withTimeout(
        extractKeywords(
          readme.slice(0, 3000),
          repo.description ?? "",
          repo.topics,
          llmConfig
        ),
        1200,
        "LLM keyword extraction timed out"
      );
      keywords = extracted.keywords;
      category = extracted.category;
      suggestedPersona = extracted.targetPersona as DeveloperPersona;
      relevantSubreddits = extracted.relevantSubreddits;
      relevantSoTags = extracted.relevantSoTags;
      problemStatement = extracted.problemStatement;
      llmCompetitors = extracted.competitors;
    } catch (err) {
      console.warn("[auto-detect] LLM extraction failed, using fallback:", err);
      // Fall through to metadata-based inference below
      keywords = extractKeywordsFromMetadata(repo.name, repo.description ?? "", repo.topics, repo.language);
      category = inferCategory(repo.topics, repo.language, repo.description ?? "");
      suggestedPersona = inferPersona(repo.language, repo.topics);
      relevantSubreddits = inferSubreddits(suggestedPersona, repo.language);
      relevantSoTags = [...repo.topics.slice(0, 3), repo.name.toLowerCase()].filter(Boolean);
      problemStatement = repo.description ?? repo.name;
    }
  } else {
    keywords = extractKeywordsFromMetadata(repo.name, repo.description ?? "", repo.topics, repo.language);
    category = inferCategory(repo.topics, repo.language, repo.description ?? "");
    suggestedPersona = inferPersona(repo.language, repo.topics);
    relevantSubreddits = inferSubreddits(suggestedPersona, repo.language);
    relevantSoTags = [...repo.topics.slice(0, 3), repo.name.toLowerCase()].filter(Boolean);
    problemStatement = repo.description ?? repo.name;
  }

  return {
    repoName: repo.name,
    orgName: repo.owner,
    description: repo.description ?? "",
    primaryLanguage: repo.language ?? "Unknown",
    ecosystem,
    homepageUrl: repo.homepage,
    license: repo.license,
    topics: repo.topics,
    hasDiscussions: repo.hasDiscussions,
    keywords: [...new Set(keywords)].filter((k) => k.trim().length > 1).slice(0, 7),
    category,
    competitors: [...new Set([...llmCompetitors, ...readmeCompetitors])].slice(0, 5),
    suggestedPersona,
    relevantSubreddits,
    relevantSoTags: [...new Set(relevantSoTags)].filter(Boolean).slice(0, 5),
    problemStatement,
    packageName,
    twitterHandle,
    discordInvite,
    slackUrl,
    docsUrl,
  };
}
