// PRODUCT HUNT MODULE — /api/content/producthunt
// Optional module. Uses the Product Hunt GraphQL API (free developer token)
// to check if the tool was ever launched on PH and, if so, its performance:
//   - Launch date, upvote count, comment count, topics
//
// Relevant to the Content Landscape score (bonus points for a PH launch).
// See spec § 4.11 for the GraphQL query.
//
// TODO: implement in lib/producthunt.ts → fetchProductHuntData(toolName, apiKey)

import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const { toolName }: { toolName: string } = await req.json();

  if (!toolName) {
    return NextResponse.json({ error: "toolName is required" }, { status: 400 });
  }

  const hasKey = !!process.env.PRODUCT_HUNT_API_KEY;
  if (!hasKey) {
    return NextResponse.json({ enabled: false, launches: [] });
  }

  // TODO: call lib/producthunt.ts → fetchProductHuntData(toolName, apiKey)
  return NextResponse.json(
    { message: "Product Hunt module not yet implemented", toolName },
    { status: 501 }
  );
}
