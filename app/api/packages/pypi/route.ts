import { NextRequest, NextResponse } from "next/server";
import { fetchPyPIData } from "@/lib/pypi";

export async function POST(req: NextRequest) {
  const { packageName } = await req.json();
  if (!packageName) return NextResponse.json({ error: "packageName required" }, { status: 400 });

  try {
    const data = await fetchPyPIData(packageName);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "PyPI fetch failed" }, { status: 500 });
  }
}
