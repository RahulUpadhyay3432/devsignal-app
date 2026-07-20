// Competitor co-mention enrichment — runs when the user adds competitor names
// to the "What's being said" card. Searches for co-mention snippets and
// paraphrases them (same honesty rules as the main pipeline: never verbatim).

import { route, parseJSON, GTM_PERSONA } from "@/lib/llm-router";
import { serperSearch } from "@/lib/providers/serper";
import type { ReadMention, ReadSentiment } from "./types";

export interface EnrichResult {
  mentions: ReadMention[];
  mentionInsight: string;
}

const SENTIMENTS: ReadSentiment[] = ["pos", "neg", "neutral"];

export async function searchCompetitorMentions(
  displayName: string,
  competitors: string[],
  serperKey: string,
): Promise<EnrichResult> {
  const seenUrls = new Set<string>();
  const rawItems: { url: string; text: string; date: string }[] = [];

  // Parallel co-mention searches, one per competitor
  await Promise.allSettled(
    competitors.slice(0, 3).map(async (c) => {
      try {
        const res = await serperSearch(
          `"${displayName}" "${c}" comparison OR vs OR alternative`,
          serperKey,
          { num: 5 },
        );
        for (const r of res.organic ?? []) {
          if (!seenUrls.has(r.link)) {
            seenUrls.add(r.link);
            rawItems.push({ url: r.link, text: (r.snippet || r.title).slice(0, 220), date: r.date ?? "" });
          }
        }
      } catch { /* skip */ }
    }),
  );

  if (!rawItems.length) {
    return {
      mentions: [],
      mentionInsight: `No public comparisons found between ${displayName} and ${competitors.join(", ")} yet.`,
    };
  }

  try {
    const sys = `${GTM_PERSONA}\n\nYou paraphrase search snippets about software tool comparisons. Write each as a short neutral sentence in your own words — never verbatim. Return JSON only.`;
    const userMsg = `Tool: ${displayName}. Compared with: ${competitors.join(", ")}.
Snippets (paraphrase BY INDEX; mark relevant:false if clearly unrelated to ${displayName}):
${rawItems.map((r, i) => `[${i}] ${r.text}`).join("\n")}

Return: {"items":[{"index":0,"paraphrase":"...","sentiment":"pos|neg|neutral","relevant":true}],"insight":"one sentence on what these comparisons reveal about how ${displayName} is positioned against ${competitors.join("/")}"}`;

    const resp = await route({
      task: "synthesize",
      messages: [{ role: "system", content: sys }, { role: "user", content: userMsg }],
      responseFormat: "json",
      maxTokens: 700,
    });
    const parsed = parseJSON<{
      items?: { index: number; paraphrase: string; sentiment: string; relevant?: boolean }[];
      insight?: string;
    }>(resp);

    const mentions: ReadMention[] = [];
    for (const item of parsed.items ?? []) {
      if (item.relevant === false) continue;
      const src = rawItems[item.index];
      if (!src || !item.paraphrase?.trim()) continue;
      mentions.push({
        source: "Search",
        url: src.url,
        snippet: item.paraphrase,
        date: src.date,
        sentiment: SENTIMENTS.includes(item.sentiment as ReadSentiment)
          ? (item.sentiment as ReadSentiment)
          : undefined,
      });
    }

    return {
      mentions,
      mentionInsight: parsed.insight?.trim() ||
        `Co-mention signal found for ${competitors.join(", ")}.`,
    };
  } catch {
    // Synthesis failed. Rather than DROP the gathered comparisons (losing a real
    // competitor signal), surface them raw + source-linked so the insight is retained.
    return {
      mentions: rawItems.map((r) => ({ source: "Search", url: r.url, snippet: r.text, date: r.date })),
      mentionInsight: `Found ${rawItems.length} public comparison${rawItems.length === 1 ? "" : "s"} of ${displayName} vs ${competitors.join(", ")} (raw results, not synthesised this run).`,
    };
  }
}
