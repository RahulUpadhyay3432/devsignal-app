import { NextRequest, NextResponse } from "next/server";
import { fetchYouTubeData } from "@/lib/youtube";

export async function POST(req: NextRequest) {
  const { toolName } = await req.json();
  if (!toolName) return NextResponse.json({ error: "toolName required" }, { status: 400 });

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return NextResponse.json({ enabled: false, tutorials: [], recentVideos: [], derived: { totalVideos: 0, totalViews: 0, latestVideoDate: null, avgViewsPerVideo: 0, topCreators: [] } });

  try {
    const data = await fetchYouTubeData(toolName, apiKey);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "YouTube fetch failed" }, { status: 500 });
  }
}
