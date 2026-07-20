import { NextRequest, NextResponse } from "next/server";
import { fetchNpmData } from "@/lib/npm";

export async function POST(req: NextRequest) {
  const { packageName } = await req.json();
  if (!packageName) return NextResponse.json({ error: "packageName required" }, { status: 400 });

  try {
    const data = await fetchNpmData(packageName);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "npm fetch failed" }, { status: 500 });
  }
}
