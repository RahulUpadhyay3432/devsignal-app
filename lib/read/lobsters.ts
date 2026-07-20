// Lobsters story search via Serper site:lobste.rs.
// Lobsters has no public JSON search API; Serper is the only reliable path.
// Degrades to empty when no Serper key is set.

import { serperSearch } from "@/lib/providers/serper";
import type { RawMention } from "./mentions";

export async function fetchLobsters(toolName: string, serperKey?: string): Promise<RawMention[]> {
  if (!serperKey) return [];
  try {
    const res = await serperSearch(`site:lobste.rs "${toolName}"`, serperKey, { num: 5 });
    return (res.organic ?? []).slice(0, 4).map((r) => ({
      source: "Lobsters",
      url: r.link,
      text: r.snippet || r.title,
      date: r.date ?? "",
    }));
  } catch {
    return [];
  }
}
