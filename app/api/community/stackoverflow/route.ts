import { NextRequest, NextResponse } from "next/server";
import { fetchStackOverflowData } from "@/lib/stackoverflow";

export async function POST(req: NextRequest) {
  const { toolName, soTags } = await req.json();
  if (!toolName) return NextResponse.json({ error: "toolName required" }, { status: 400 });

  const apiKey = process.env.STACK_EXCHANGE_API_KEY;
  try {
    const data = await fetchStackOverflowData(toolName, soTags ?? [], apiKey);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "SO fetch failed" }, { status: 500 });
  }
}
