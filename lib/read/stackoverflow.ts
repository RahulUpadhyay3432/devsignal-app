// Stack Overflow presence check via the Stack Exchange API.
// No key required for 300 req/day; uses STACK_EXCHANGE_API_KEY if set (10k/day).
// Returns question count + top question titles — purely structural signal for
// synthesis (presence/absence, not paraphrased as a mention).

export interface SOResult {
  questionCount: number;
  topQuestions: string[];
}

export async function fetchStackOverflow(toolName: string, apiKey?: string): Promise<SOResult> {
  try {
    const params = new URLSearchParams({
      intitle: toolName,
      site: "stackoverflow",
      order: "desc",
      sort: "votes",
      pagesize: "5",
      filter: "default",
    });
    if (apiKey) params.set("key", apiKey);

    const res = await fetch(`https://api.stackexchange.com/2.3/search?${params}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return { questionCount: 0, topQuestions: [] };

    const data = await res.json() as { items?: { title: string }[]; total?: number };
    return {
      questionCount: data.total ?? data.items?.length ?? 0,
      topQuestions: (data.items ?? []).slice(0, 3).map((q) => q.title),
    };
  } catch {
    return { questionCount: 0, topQuestions: [] };
  }
}
