import { NextRequest, NextResponse } from "next/server";
import { fetchHackerNewsData } from "@/lib/hackernews";

export async function POST(req: NextRequest) {
  const { toolName, keywords } = await req.json();
  if (!toolName) return NextResponse.json({ error: "toolName required" }, { status: 400 });

  try {
    const data = await fetchHackerNewsData(toolName, keywords ?? []);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "HN fetch failed" }, { status: 500 });
  }
}
