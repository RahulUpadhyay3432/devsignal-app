// POST /api/companion/contact-verify — re-verify the contact columns of an Apollo /
// ZoomInfo / CRM export, STREAMED over SSE. For each contact we check: the email can be
// delivered (syntax + MX + free-inbox/role heuristics), the company is real + operating,
// it fits the user's ICP, and the title is a real buyer (not a board seat). The stream
// carries REAL stage events (read / email / company / fit / title) then a terminal `done`
// with the RECEIPT (what we flagged leads). Nothing fabricated: every flag is grounded or
// absent, and any failure surfaces as an honest error. This is a CHECK tool, so it does
// NOT persist, it never surprise-adds the list to the workspace.

import { NextRequest, NextResponse } from "next/server";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { loadMemory } from "@/lib/signal/memory";
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";
import { resolveUserTool } from "@/lib/companion/accounts";
import { deriveIcpProfileFromInputs } from "@/lib/companion/icp-profile";
import { parseContacts, runContactVerify, type ContactInput } from "@/lib/companion/verify-contacts";
import type { IcpProfile } from "@/lib/signal/types";

export const maxDuration = 120;

const enc = new TextEncoder();
function emit(ctrl: ReadableStreamDefaultController<Uint8Array>, ev: Record<string, unknown>): void {
  try { ctrl.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`)); } catch { /* stream closed */ }
}

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const limited = await checkLimit(authedLlmLimiter, userId);
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const contacts: ContactInput[] = Array.isArray(body.contacts)
    ? (body.contacts as ContactInput[])
    : parseContacts(typeof body.list === "string" ? body.list : "");

  if (!contacts.length) {
    return NextResponse.json({ error: "Paste your contact export (an Apollo / ZoomInfo / CRM CSV, or emails one per line) to verify." }, { status: 400 });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      try {
        const mem = await loadMemory(userId);
        const userTool = resolveUserTool(mem);

        // Ground the fit check in the user's own ICP; derive one if missing (best-effort).
        // When none can be derived, runContactVerify honestly skips the fit stage.
        let icpProfile: IcpProfile | null = mem.icpProfile ?? null;
        if (!icpProfile) {
          icpProfile = await deriveIcpProfileFromInputs({
            productName: mem.baseline?.readResult?.repo?.displayName || userTool,
            description: mem.icp?.description || mem.baseline?.readResult?.repo?.category || "",
            category: mem.baseline?.readResult?.repo?.category || "",
            positioning: mem.sitePositioning || "",
            keywords: mem.icp?.keywords ?? [],
            competitors: mem.icp?.competitorRepos ?? [],
            customers: mem.customers ?? [],
          }).catch(() => null);
        }

        const result = await runContactVerify({
          contacts,
          icpProfile,
          userTool,
          icpDescription: mem.icp?.description || userTool,
          serperKey: process.env.SERPER_API_KEY,
          onProgress: (ev) => emit(ctrl, { type: "stage", ...ev }),
        });

        emit(ctrl, { type: "done", result });
      } catch (err) {
        console.error("[companion/contact-verify]", err instanceof Error ? err.message : err);
        emit(ctrl, { type: "error", error: "Contact verification failed. Please try again." });
      } finally {
        ctrl.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
