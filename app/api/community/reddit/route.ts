// REDDIT MODULE — /api/community/reddit
// Optional module — only runs if Reddit OAuth credentials are configured.
// Uses Reddit OAuth API (100 req/min, free) to search:
//   - All of Reddit for tool mentions (last year)
//   - Subreddit-specific searches (auto-selected by language/category)
//
// Auto-selected subreddits per persona (see spec § 4.10):
//   JS/TS: r/javascript, r/typescript, r/node, r/reactjs, r/webdev
//   Python: r/python, r/learnpython, r/django, r/flask, r/machinelearning
//   DevOps: r/devops, r/kubernetes, r/docker, r/selfhosted, r/homelab
//   Data: r/dataengineering, r/datascience, r/bigdata
//   General: r/programming, r/opensource, r/sideproject
//
// TODO: implement in lib/reddit.ts (not in spec's lib list but needed)
//       OAuth token exchange + search queries

import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const { toolName, subreddits }: { toolName: string; subreddits?: string[] } =
    await req.json();

  if (!toolName) {
    return NextResponse.json({ error: "toolName is required" }, { status: 400 });
  }

  // Check if Reddit credentials are available (BYO key module)
  const hasCredentials =
    !!process.env.REDDIT_CLIENT_ID && !!process.env.REDDIT_CLIENT_SECRET;

  if (!hasCredentials) {
    return NextResponse.json({ enabled: false, posts: [] });
  }

  // TODO: call lib/reddit.ts → fetchRedditData(toolName, subreddits, credentials)
  void subreddits;

  return NextResponse.json(
    { message: "Reddit module not yet implemented", toolName },
    { status: 501 }
  );
}
