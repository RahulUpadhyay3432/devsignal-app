import { NextRequest, NextResponse } from "next/server";
import { fetchBlogData } from "@/lib/serper";

export async function POST(req: NextRequest) {
  const { toolName } = await req.json();
  if (!toolName) return NextResponse.json({ error: "toolName required" }, { status: 400 });

  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) return NextResponse.json({
    enabled: false,
    byPlatform: { medium: [], substack: [], hashnode: [], freecodecamp: [], kaggle: [] },
    derived: { totalByPlatform: {}, freshContentPct: 0, contentDiversityScore: 0 },
  });

  try {
    const data = await fetchBlogData(toolName, apiKey);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Blog search failed" }, { status: 500 });
  }
}
