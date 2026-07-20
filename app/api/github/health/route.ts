// GITHUB HEALTH MODULE — /api/github/health
// Fetches all GitHub REST API endpoints needed for the GitHub Health Score:
//   - GET /repos/{owner}/{repo}           → repo metadata
//   - GET /repos/{owner}/{repo}/stats/commit_activity
//   - GET /repos/{owner}/{repo}/stats/contributors
//   - GET /repos/{owner}/{repo}/stats/participation
//   - GET /repos/{owner}/{repo}/releases
//   - GET /repos/{owner}/{repo}/pulls (closed, for merge-time calculation)
//   - GET /repos/{owner}/{repo}/issues (open, for age / first-response)
//   - GET /repos/{owner}/{repo}/readme
//   - GET /repos/{owner}/{repo}/stargazers (with star timestamps)
//
// Returns GitHubHealthData including computed `derived` metrics.
// See spec § 4.1 and § 5.1 for field details.
//
// TODO: implement in lib/github.ts then call fetchGitHubHealth(owner, repo, pat)

import { NextRequest, NextResponse } from "next/server";
import type { GitHubHealthData } from "@/lib/types";

export async function POST(req: NextRequest) {
  const { owner, repo } = await req.json();

  if (!owner || !repo) {
    return NextResponse.json({ error: "owner and repo are required" }, { status: 400 });
  }

  // TODO: call lib/github.ts → fetchGitHubHealth(owner, repo, githubPat?)
  const stub: Partial<GitHubHealthData> = {};
  void stub;

  return NextResponse.json(
    { message: "GitHub health module not yet implemented", owner, repo },
    { status: 501 }
  );
}
