// GET /api/signal/ingest/targets — tells the worker WHAT to search, per user.
//
// The agent-reach worker calls this first to learn each baselined user's product name,
// competitors, category keywords, and the accounts whose buyer it should look up on
// LinkedIn. It then runs agent-reach for those terms and POSTs the results back to
// /api/signal/ingest. Trusted Bearer INGEST_SECRET auth (same as the cron + ingest), NOT
// user OAuth. NO LLM. Real-or-absent: a user with no competitors/keywords just yields
// empty arrays, never invented terms.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient, CACHE_TABLE } from "@/lib/supabase";
import { mcpLimiter, checkLimit } from "@/lib/ratelimit";
import { competitorRepoToName, refineKeywords } from "@/lib/signal/community-listen";
import { pickFunnelAccounts } from "@/lib/companion/accounts";
import { pickWarmestHuman } from "@/lib/companion/deepdive";
import type { SignalMemory } from "@/lib/signal/types";

export const maxDuration = 30;

const USER_CAP = 50;          // users returned per call
const ACCOUNTS_PER_USER = 12; // top accounts to enrich on LinkedIn

interface TargetUser {
  userId: string;
  displayName: string;
  competitors: string[];
  categoryKeywords: string[];
  accounts: { companyId: string; name: string; warmestHuman?: string }[];
}

export async function GET(req: NextRequest): Promise<Response> {
  const secret = process.env.INGEST_SECRET;
  if (!secret) return NextResponse.json({ error: "INGEST_SECRET not configured." }, { status: 500 });
  if ((req.headers.get("authorization") ?? "") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const limited = await checkLimit(mcpLimiter, req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous");
  if (limited) return limited;

  const supa = getServiceClient();
  if (!supa) return NextResponse.json({ error: "Database not configured." }, { status: 503 });

  const { data, error } = await supa
    .from(CACHE_TABLE)
    .select("cache_key, response_data")
    .like("cache_key", "sigmem:%")
    .limit(USER_CAP * 2);

  if (error) {
    console.error("[ingest/targets] DB error:", error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const users: TargetUser[] = [];
  for (const row of data ?? []) {
    const mem = row.response_data as SignalMemory;
    if (!mem?.baseline) continue; // only baselined users have a product + accounts to watch
    const userId = (row.cache_key as string).replace("sigmem:", "");

    const repo = mem.baseline.readResult?.repo;
    const displayName = repo?.displayName?.trim() || mem.icp?.repo?.split("/").pop()?.trim() || "";
    if (!displayName) continue;

    const competitors = Array.from(
      new Set((mem.icp?.competitorRepos ?? []).map((r) => competitorRepoToName(r)).filter(Boolean)),
    );

    // Phrases only (a lone token pulls cross-domain noise) — same anchor the live
    // community listening uses: the ICP keywords plus the synthesised category.
    const category = repo?.category ? [repo.category] : [];
    const categoryKeywords = refineKeywords([...(mem.icp?.keywords ?? []), ...category])
      .filter((k) => k.includes(" "));

    const accounts = pickFunnelAccounts(mem, ACCOUNTS_PER_USER).map((a) => ({
      companyId: a.id,
      name: a.name,
      warmestHuman: pickWarmestHuman(a.evidence ?? [])?.name,
    }));

    if (!competitors.length && !categoryKeywords.length && !accounts.length) continue;
    users.push({ userId, displayName, competitors, categoryKeywords, accounts });
    if (users.length >= USER_CAP) break;
  }

  return NextResponse.json({ users });
}
