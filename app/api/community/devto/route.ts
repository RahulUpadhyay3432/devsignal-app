import { NextRequest, NextResponse } from "next/server";
import { fetchDevToData } from "@/lib/devto";

export async function POST(req: NextRequest) {
  const { toolSlug, categoryTag } = await req.json();
  if (!toolSlug) return NextResponse.json({ error: "toolSlug required" }, { status: 400 });

  try {
    const data = await fetchDevToData(toolSlug, categoryTag);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Dev.to fetch failed" }, { status: 500 });
  }
}
