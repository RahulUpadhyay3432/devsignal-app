// Stack Exchange API v2.3 client
// Endpoint: https://api.stackexchange.com/2.3
// Auth: App key → 10,000 req/day. Without: 300/day.
// Module: Community Signals

import { withCache, cacheKey, TTL } from "./cache";
import type { StackOverflowData, StackOverflowQuestion, StackOverflowTagInfo } from "./types";
import { fetchWithRetry } from "./fetch-retry";

const SO = "https://api.stackexchange.com/2.3";

function soUrl(path: string, params: Record<string, string>, apiKey?: string): string {
  const p = new URLSearchParams({ site: "stackoverflow", ...params });
  if (apiKey) p.set("key", apiKey);
  return `${SO}${path}?${p}`;
}

async function soFetch<T>(url: string): Promise<T[]> {
  const res = await fetchWithRetry(url);
  if (!res.ok) return [];
  const data = await res.json();
  return (data.items ?? []) as T[];
}

interface RawSOQuestion {
  question_id: number;
  title: string;
  score: number;
  view_count: number;
  answer_count: number;
  is_answered: boolean;
  creation_date: number;
  tags: string[];
  link: string;
}

function mapQuestion(q: RawSOQuestion): StackOverflowQuestion {
  return {
    questionId: q.question_id,
    title: q.title,
    score: q.score,
    viewCount: q.view_count,
    answerCount: q.answer_count,
    isAnswered: q.is_answered,
    createdDate: q.creation_date,
    tags: q.tags,
    link: q.link,
  };
}

export async function fetchStackOverflowData(
  toolName: string,
  soTags: string[] = [],
  apiKey?: string
): Promise<StackOverflowData> {
  const key = cacheKey("so", toolName, soTags.join(","));
  return withCache(key, TTL.SO, async () => {
    const primaryTag = soTags[0];

    const [rawQuestions, rawUnanswered, rawTagInfo, rawTagged] = await Promise.all([
      soFetch<RawSOQuestion>(
        soUrl("/search/advanced", { q: toolName, sort: "creation", order: "desc", pagesize: "50" }, apiKey)
      ),
      soFetch<RawSOQuestion>(
        soUrl("/search/advanced", { q: toolName, sort: "creation", answers: "0", pagesize: "30" }, apiKey)
      ),
      primaryTag
        ? soFetch<{ name: string; count: number }>(
            soUrl(`/tags/${encodeURIComponent(primaryTag)}/info`, {}, apiKey)
          )
        : Promise.resolve([]),
      primaryTag
        ? soFetch<RawSOQuestion>(
            soUrl("/questions", { tagged: primaryTag, sort: "activity", order: "desc", pagesize: "30" }, apiKey)
          )
        : Promise.resolve([]),
    ]);

    const questions = rawQuestions.map(mapQuestion);
    const unanswered = rawUnanswered.map(mapQuestion);
    const taggedQuestions = rawTagged.map(mapQuestion);
    const tagInfo: StackOverflowTagInfo | null = rawTagInfo[0]
      ? { name: rawTagInfo[0].name, count: rawTagInfo[0].count }
      : null;

    // Merge all questions, deduplicate
    const allMap = new Map<number, StackOverflowQuestion>();
    [...questions, ...taggedQuestions].forEach((q) => allMap.set(q.questionId, q));
    const all = Array.from(allMap.values());

    const totalQuestions = tagInfo?.count ?? all.length;
    const answered = all.filter((q) => q.isAnswered).length;
    const answerRate = all.length > 0 ? Math.round((answered / all.length) * 100) : 0;
    const medianScore = all.length > 0
      ? [...all].sort((a, b) => a.score - b.score)[Math.floor(all.length / 2)]?.score ?? 0
      : 0;

    return {
      questions: all.slice(0, 50),
      tagInfo,
      unansweredQuestions: unanswered,
      derived: {
        totalQuestions,
        answerRate,
        medianScore,
        questionTrend: "stable", // TODO: compare recent vs historical counts
      },
    };
  });
}
