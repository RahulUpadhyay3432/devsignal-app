// Local runner for the Community Pulse analysis pass. Reads the latest scan of a
// repo from Supabase, makes 2 Groq calls (themes + moves), and writes the results
// back (LLM themes with real issue URLs + scans.analysis).
//
//   npm run analyze:community -- owner/repo
//   e.g. npm run analyze:community -- owner/repo
//
// Requires: the migration applied AND a scan already run (npm run scan:community).
// Reads NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY + GROQ_API_KEY from .env.local.

import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";
import { runCommunityAnalyze } from "../lib/community/analyze";

async function main() {
  const repo = process.argv[2];
  if (!repo) {
    console.error("Usage: npm run analyze:community -- owner/repo");
    process.exit(1);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  if (!url || !key) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
    process.exit(1);
  }
  if (!groqKey) {
    console.error("Missing GROQ_API_KEY in .env.local");
    process.exit(1);
  }

  const supa = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const started = Date.now();
  console.log(`Analyzing latest scan of ${repo} ...`);
  const s = await runCommunityAnalyze(repo, { supa, groqKey });
  const secs = ((Date.now() - started) / 1000).toFixed(1);

  console.log("");
  console.log(`Community Pulse analysis — ${s.repo}  (${secs}s, ${s.groqCalls} Groq calls)`);
  console.log(`  Themes (${s.themes.length}):`);
  for (const t of s.themes) console.log(`    - ${t.theme} (${t.count})  ${t.exampleUrls[0] ?? ""}`);
  console.log(`  Plays used: ${s.playsUsed.join(", ") || "none"}`);
  if ("hold" in s.moves && s.moves.hold) {
    console.log(`  Moves: HOLD — ${s.moves.reason}`);
  } else if (!("hold" in s.moves) || !s.moves.hold) {
    const m = s.moves as { three_moves: Array<{ move: string; precedent_company: string }>; one_move_this_week: { move: string } };
    console.log(`  Moves:`);
    for (const mv of m.three_moves) console.log(`    - ${mv.move}  [${mv.precedent_company}]`);
    console.log(`  This week: ${m.one_move_this_week.move}`);
  }
  console.log("");
  console.log("Done. analysis jsonb + themes written to Supabase.");
}

main().catch((err) => {
  console.error("Analyze failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
