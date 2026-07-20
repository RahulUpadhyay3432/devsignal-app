import { NextRequest, NextResponse } from "next/server";
import { fetchLibrariesIoData } from "@/lib/libraries";

export async function POST(req: NextRequest) {
  const { platform, packageName } = await req.json();
  if (!platform || !packageName) return NextResponse.json({ error: "platform and packageName required" }, { status: 400 });

  const apiKey = process.env.LIBRARIES_IO_API_KEY;
  if (!apiKey) return NextResponse.json({ enabled: false });

  try {
    const data = await fetchLibrariesIoData(platform, packageName, apiKey);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Libraries.io fetch failed" }, { status: 500 });
  }
}
