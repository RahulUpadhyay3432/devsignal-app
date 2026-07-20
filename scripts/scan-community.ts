// Local runner for Community Pulse. NOT a serverless route: it makes hundreds of
// GitHub calls and writes Supabase directly with the service-role key.
//
//   npm run scan:community -- owner/repo
//   e.g. npm run scan:community -- owner/repo
//
// Reads NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY + GITHUB_PAT from
// .env.local. The migration (supabase/migrations/0007_community_pulse.sql) must be
// applied in the Supabase SQL editor first.

import { config } from "dotenv";
config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";
import { runCommunityScan } from "../lib/community/ingest";

async function main() {
  const repo = process.argv[2];
  if (!repo) {
    console.error("Usage: npm run scan:community -- owner/repo");
    process.exit(1);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const pat = process.env.GITHUB_PAT;
  if (!url || !key) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
    process.exit(1);
  }
  if (!pat) {
    console.warn("No GITHUB_PAT set — stargazer company resolution needs a token and rate limits are 60/hr. Continuing anyway.");
  }

  const supa = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const started = Date.now();
  console.log(`Scanning ${repo} ...`);
  const s = await runCommunityScan(repo, { supa, pat });
  const secs = ((Date.now() - started) / 1000).toFixed(1);

  console.log("");
  console.log(`Community Pulse — ${s.repo}  (${secs}s)`);
  console.log(`  Stars: ${s.starsTotal.toLocaleString()}  (+${s.starVelocity90d} in 90d)   Forks: ${s.forks.toLocaleString()}   Open issues: ${s.openIssues}`);
  console.log(`  Median first response: ${s.medianFirstResponseHours === null ? "n/a" : s.medianFirstResponseHours + "h"}`);
  console.log(`  Answered by community: ${s.pctAnsweredByCommunity === null ? "n/a" : s.pctAnsweredByCommunity + "%"}`);
  console.log(`  People: ${s.people.length}   contributors ${s.tiers.contributor} / participants ${s.tiers.participant} / observers ${s.tiers.observer}`);
  const named = s.people.filter((p) => p.companyResolved).length;
  console.log(`  Companies resolved: ${named} of the top people`);
  console.log(`  Themes: ${s.themes.slice(0, 6).map((t) => `${t.theme} (${t.count})`).join(", ") || "none"}`);
  console.log("");
  console.log("Done. Rows written to devsignal_community_scans / _people / _themes.");
}

main().catch((err) => {
  console.error("Scan failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
