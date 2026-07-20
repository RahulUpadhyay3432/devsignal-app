// GITHUB CROSS-REPO MENTIONS — /api/github/cross-repo
// The "killer differentiator" feature: searches all of GitHub for evidence
// of real-world adoption beyond the tool's own repo.
//
// Runs 4 search queries (spec § 4.1 "GitHub Cross-Repo Mentions"):
//   1. Issues/PRs mentioning the tool name (NOT in the tool's own repo)
//   2. package.json / requirements.txt / Cargo.toml / go.mod files referencing the package
//   3. READMEs in other repos that mention the tool
//   4. Open feature-request issues in other repos mentioning the tool
//
// Rate limit: 30 search req/min with PAT — well within budget for one report.
//
// TODO: implement in lib/github.ts → fetchCrossRepoMentions(toolName, packageName, owner, repo, pat?)

import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const { owner, repo, toolName, packageName } = await req.json();

  if (!owner || !repo || !toolName) {
    return NextResponse.json(
      { error: "owner, repo, and toolName are required" },
      { status: 400 }
    );
  }

  // TODO: call lib/github.ts → fetchCrossRepoMentions(toolName, packageName, owner, repo, pat?)
  void packageName;

  return NextResponse.json(
    { message: "Cross-repo mentions module not yet implemented", owner, repo, toolName },
    { status: 501 }
  );
}
