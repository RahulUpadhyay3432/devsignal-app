// Category detection + per-category source targets for the read pipeline.
// After the repo stage gives us language + topics, we detect a broad category
// and use it to shape which communities and queries to search — so a data tool
// gets r/dataengineering context, an AI tool gets LocalLLaMA context, etc.

export type RepoCategory = "data" | "frontend" | "ai" | "devops" | "api" | "cli" | "unknown";

export function detectCategory(language: string, topics: string[], description: string): RepoCategory {
  const hay = [language, ...topics, description].join(" ").toLowerCase();
  if (/\b(etl|cdc|pipeline|kafka|flink|spark|dbt|airflow|data.?engineer|stream|iceberg|clickhouse|debezium|firehose|replication|olap)\b/.test(hay)) return "data";
  if (/\b(llm|machine.?learn|neural|openai|langchain|embedding|rag|fine.?tun|hugging|transformers?|genai|diffusion|inference)\b/.test(hay)) return "ai";
  if (/\b(kubernetes|k8s|docker|helm|terraform|ansible|ci.?cd|devops|gitops|argocd|flux|observability|tracing|monitoring)\b/.test(hay)) return "devops";
  if (/\b(graphql|rest.?api|openapi|swagger|grpc|api.?gateway|fastapi|express|hapi|koa)\b/.test(hay)) return "api";
  if (/\b(cli|terminal|command.?line|shell|bash|zsh|tui)\b/.test(hay)) return "cli";
  if (/\b(react|vue|svelte|angular|nextjs|nuxt|solid|frontend|web.?component|tailwind|css.?framework|ui.?kit)\b/.test(hay)) return "frontend";
  return "unknown";
}

export interface SourceTargets {
  // Extra subreddits to target on top of generic reddit search (used as hints for query shaping)
  primarySubreddit: string | null;
  devtoQuery: string;
  youtubeQuery: string;
}

const CATEGORY_TARGETS: Record<RepoCategory, Omit<SourceTargets, "devtoQuery" | "youtubeQuery">> = {
  data:     { primarySubreddit: "dataengineering" },
  ai:       { primarySubreddit: "LocalLLaMA" },
  devops:   { primarySubreddit: "devops" },
  api:      { primarySubreddit: "webdev" },
  cli:      { primarySubreddit: null },
  frontend: { primarySubreddit: "webdev" },
  unknown:  { primarySubreddit: null },
};

export function getSourceTargets(displayName: string, category: RepoCategory): SourceTargets {
  const base = CATEGORY_TARGETS[category];
  return {
    ...base,
    devtoQuery: displayName,
    youtubeQuery: `${displayName} tutorial OR walkthrough OR getting started`,
  };
}
