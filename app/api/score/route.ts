import { NextRequest, NextResponse } from "next/server";
import { computeGTMScore } from "@/lib/scoring";
import type { GitHubHealthData, CommunityBuzzData, ContentLandscapeData, PackageAdoptionData, SearchVisibilityData } from "@/lib/types";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { github, community, content, packages, search } = body as {
    github: GitHubHealthData;
    community: CommunityBuzzData;
    content: ContentLandscapeData;
    packages: PackageAdoptionData;
    search: SearchVisibilityData;
  };

  try {
    const score = computeGTMScore(github, community, content, packages, search);
    return NextResponse.json(score);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Scoring failed" }, { status: 500 });
  }
}
