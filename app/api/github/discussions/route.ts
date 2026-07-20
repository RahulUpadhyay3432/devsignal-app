// GITHUB DISCUSSIONS MODULE — /api/github/discussions
// Only active when the repo has discussions enabled (has_discussions === true).
// Uses the GitHub GraphQL API to fetch:
//   - Total discussion count
//   - Recent discussions (last 100): title, createdAt, commentsCount, hasAnswer, category
//   - Derived: answer rate, active categories, discussion velocity
//
// See spec § 4.1 "GitHub Discussions (if enabled)" for the GraphQL query.
//
// TODO: implement GraphQL fetch in lib/github.ts → fetchGitHubDiscussions(owner, repo, pat?)

import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const { owner, repo } = await req.json();

  if (!owner || !repo) {
    return NextResponse.json({ error: "owner and repo are required" }, { status: 400 });
  }

  // TODO: call lib/github.ts → fetchGitHubDiscussions(owner, repo, githubPat?)
  return NextResponse.json(
    { message: "GitHub Discussions module not yet implemented", owner, repo },
    { status: 501 }
  );
}
