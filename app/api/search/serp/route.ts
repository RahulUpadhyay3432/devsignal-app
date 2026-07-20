import { NextRequest, NextResponse } from "next/server";
import { fetchSearchVisibility } from "@/lib/serper";

export async function POST(req: NextRequest) {
  const { toolName, keywords, category, problemStatement } = await req.json();
  if (!toolName) return NextResponse.json({ error: "toolName required" }, { status: 400 });

  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) return NextResponse.json({ enabled: false, queries: [], derived: {
    primaryKeywordRank: null, avgSecondaryKeywordRank: null, appearsInBestOfLists: false,
    bestOfListCount: 0, appearsInVsComparisons: false, hasHowToContent: false,
    appearsAsAlternative: false, integrationPresence: false,
  }});

  try {
    const data = await fetchSearchVisibility(toolName, keywords ?? [], category ?? "", problemStatement ?? "", apiKey);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "SERP fetch failed" }, { status: 500 });
  }
}
