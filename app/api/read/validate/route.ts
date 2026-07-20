// GET /api/read/validate?repo= — confirm a repo exists before the scan starts
// (spec §7 Stage 0: "validate the repo exists (one GitHub call) before starting").
// Always 200; the `ok` flag carries the result so the input can show an inline
// error without entering the scan screen.

import { NextRequest, NextResponse } from "next/server";
import { parseRepoUrl, fetchRepoMetadata } from "@/lib/github";

export const maxDuration = 15;

export async function GET(req: NextRequest): Promise<Response> {
  const input = req.nextUrl.searchParams.get("repo") ?? "";

  let owner: string;
  let repo: string;
  try {
    ({ owner, repo } = parseRepoUrl(input));
  } catch (e) {
    const msg = (e instanceof Error ? e.message : "That doesn't look like a GitHub repo.").replace(/^Invalid URL:\s*/i, "");
    return NextResponse.json({ ok: false, message: msg });
  }

  try {
    const meta = await fetchRepoMetadata(owner, repo, process.env.GITHUB_PAT || undefined);
    return NextResponse.json({ ok: true, fullName: meta.fullName });
  } catch {
    return NextResponse.json({
      ok: false,
      message: `We couldn't find github.com/${owner}/${repo}. It may be private, renamed, or misspelled.`,
    });
  }
}
