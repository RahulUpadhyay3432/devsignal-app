// GET /api/cron/rescan — daily rescan cron (Vercel cron job).
// Protected by CRON_SECRET. Vercel injects "Authorization: Bearer <CRON_SECRET>"
// automatically when the job fires. Rejects any request without it.
// Processes up to 20 baselined accounts per run; continues past per-account failures.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient, CACHE_TABLE } from "@/lib/supabase";
import { runRescan } from "@/lib/signal/rescan";
import type { SignalMemory } from "@/lib/signal/types";

export const maxDuration = 300;

const BATCH_CAP = 20;

export async function GET(req: NextRequest): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: "CRON_SECRET not configured." }, { status: 500 });
  }

  const auth = req.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const supa = getServiceClient();
  if (!supa) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  // Load accounts with baselines. Filtered in JS — JSONB path filtering isn't
  // reliable across PostgREST versions and the batch is small.
  const { data, error } = await supa
    .from(CACHE_TABLE)
    .select("cache_key, response_data")
    .like("cache_key", "sigmem:%")
    .limit(BATCH_CAP * 2); // over-fetch to account for those without a baseline

  if (error) {
    console.error("[cron/rescan] DB error:", error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const candidates = (data ?? [])
    .filter((row) => (row.response_data as SignalMemory)?.baseline != null)
    .slice(0, BATCH_CAP);

  let processed = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of candidates) {
    const userId = (row.cache_key as string).replace("sigmem:", "");
    try {
      const result = await runRescan(userId);
      if (result) { processed++; } else { skipped++; }
    } catch (err) {
      console.error(`[cron/rescan] failed for ${userId}:`, err);
      failed++;
    }
  }

  console.log(`[cron/rescan] processed=${processed} skipped=${skipped} failed=${failed}`);
  return NextResponse.json({ processed, skipped, failed });
}
