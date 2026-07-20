// GET /api/report/[id]
// Returns stored report data by ID from the in-memory cache.
// In production this would read from Supabase — the loadReport() call
// is already wired to accept Supabase persistence.

import { NextRequest, NextResponse } from "next/server";
import { loadReport } from "@/lib/cache";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!id) return NextResponse.json({ error: "Report ID required" }, { status: 400 });

  const report = await loadReport(id);
  if (!report) {
    return NextResponse.json(
      { error: "We couldn't find that scorecard. The link may be old, or the report may have rolled off. Run a fresh scan to get a new one." },
      { status: 404 }
    );
  }

  return NextResponse.json(report.data);
}
