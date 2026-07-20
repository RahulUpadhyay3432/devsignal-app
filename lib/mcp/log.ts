// Agent-intent capture. Records that an agent researched a subject through an MCP tool.
// Server-only, best-effort, NEVER blocks or fails a tool call. Also reads the demand
// rollup for the cockpit "Agent demand" surface. Safe-degrades to a no-op / empty when
// Supabase or the table (migration 0009) is absent.

import "server-only";
import { getServiceClient } from "@/lib/supabase";

const TABLE = "devsignal_agent_calls";

export type AgentTool = "verify" | "qualify_fit" | "detect_signal" | "find_buyers" | "read_repo" | "conversion_likelihood";
export type SubjectKind = "company" | "repo" | "list" | "buyers" | "conversion";

/** Fire-and-forget: log one agent tool call. Never throws. */
export async function logAgentCall(userId: string | null, tool: AgentTool, subject: string, subjectKind: SubjectKind): Promise<void> {
  const supa = getServiceClient();
  if (!supa) return;
  try {
    await supa.from(TABLE).insert({ user_id: userId, tool, subject: (subject || "").slice(0, 200), subject_kind: subjectKind });
  } catch { /* capture is best-effort */ }
}

export interface AgentDemand {
  totalCalls: number;
  subjects: { subject: string; kind: string; count: number; lastAt: string | null }[]; // distinct researched subjects, most-recent first
  tools: { tool: string; count: number }[];
  since: string; // ISO of the window start
}

/**
 * The demand rollup for a user (their own agents' calls) over the last `days`. Aggregates
 * in code (small volumes). Returns zeros/empties honestly when there is no activity.
 */
export async function getAgentDemand(userId: string, days = 30): Promise<AgentDemand> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const empty: AgentDemand = { totalCalls: 0, subjects: [], tools: [], since };
  const supa = getServiceClient();
  if (!supa) return empty;
  const { data, error } = await supa.from(TABLE)
    .select("tool, subject, subject_kind, created_at")
    .eq("user_id", userId).gte("created_at", since)
    .order("created_at", { ascending: false }).limit(500);
  if (error || !data) return empty;
  const rows = data as Array<{ tool: string; subject: string; subject_kind: string; created_at: string }>;

  const subjMap = new Map<string, { subject: string; kind: string; count: number; lastAt: string | null }>();
  const toolMap = new Map<string, number>();
  for (const r of rows) {
    toolMap.set(r.tool, (toolMap.get(r.tool) ?? 0) + 1);
    const subj = (r.subject || "").trim();
    if (!subj) continue;
    const key = subj.toLowerCase();
    const cur = subjMap.get(key);
    if (cur) cur.count++;
    else subjMap.set(key, { subject: subj, kind: r.subject_kind, count: 1, lastAt: r.created_at });
  }
  return {
    totalCalls: rows.length,
    subjects: [...subjMap.values()].sort((a, b) => b.count - a.count).slice(0, 15),
    tools: [...toolMap.entries()].map(([tool, count]) => ({ tool, count })).sort((a, b) => b.count - a.count),
    since,
  };
}
