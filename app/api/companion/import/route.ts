// POST /api/companion/import — the flagship, STREAMED over SSE. Take ANY prospect list
// (paste, CSV, or an Apollo / ZoomInfo / CRM export), verify it against the user's OWN fit
// definition, grade real need, find the dated timing signal on the best fits, predict
// conversion from the cross-customer memory, and REMEMBER it in the workspace.
//
// The stream carries REAL stage events (read / verify / fit / signal / predict) as the
// engine actually completes each step, then a terminal `done` event with the verification
// RECEIPT (what we killed leads) + what was persisted. Nothing is fabricated: every claim is
// grounded or absent, every stage count is real, and any failure surfaces as an honest error.

import { NextRequest, NextResponse } from "next/server";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { loadMemory, mutateMemory } from "@/lib/signal/memory";
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";
import { resolveUserTool } from "@/lib/companion/accounts";
import { deriveIcpProfileFromInputs } from "@/lib/companion/icp-profile";
import { segmentOf, syncOutcomes } from "@/lib/signal/outcomes";
import { parseImportList, runImport, persistImported } from "@/lib/companion/import";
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
  // Accept either a raw pasted/CSV blob (`list`) or an explicit names array.
  const names = Array.isArray(body.names)
    ? body.names.map((n) => (typeof n === "string" ? n.trim() : "")).filter(Boolean)
    : parseImportList(typeof body.list === "string" ? body.list : "");

  if (!names.length) {
    return NextResponse.json({ error: "Paste a list of companies (names, domains, or a CSV export) to verify." }, { status: 400 });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      try {
        const mem = await loadMemory(userId);
        const userTool = resolveUserTool(mem);
        const segment = segmentOf(mem);

        // Ground verification in the user's own fit definition. Use the stored ICP profile;
        // derive one from their product context if it is somehow missing (best-effort).
        let icpProfile: IcpProfile | null = mem.icpProfile ?? null;
        if (!icpProfile) {
          icpProfile = await deriveIcpProfileFromInputs({
            productName: mem.baseline?.readResult?.repo?.displayName || userTool,
            description: mem.icp?.description || mem.baseline?.readResult?.repo?.category || "",
            category: mem.baseline?.readResult?.repo?.category || "",
            positioning: mem.sitePositioning || "",
            keywords: mem.icp?.keywords ?? [],
            competitors: (mem.icp?.competitorRepos ?? []),
            customers: mem.customers ?? [],
          }).catch(() => null);
        }

        const { result, accounts } = await runImport({
          names,
          icpProfile,
          icpRubric: mem.icpRubric ?? null,
          userTool,
          icpDescription: mem.icp?.description || userTool,
          segment,
          serperKey: process.env.SERPER_API_KEY,
          // REAL progress: each engine stage streams as it starts/completes, with real counts.
          onProgress: (ev) => emit(ctrl, { type: "stage", ...ev }),
        });

        // REMEMBER: persist verified companies into the workspace so they show in the
        // cockpit and can feed the outcome loop once the user acts on them.
        let persisted = { added: 0, merged: 0 };
        if (accounts.length) {
          persisted = await mutateMemory(userId, (m) => persistImported(m, accounts));
          // Keep the anonymized outcome pool consistent (best-effort, never blocks).
          syncOutcomes(userId).catch(() => {});
        }

        emit(ctrl, { type: "done", result, persisted });
      } catch (err) {
        // Log the detail server-side only. Stream a GENERIC message so a raw provider
        // response body (which the LLM router can embed in an error) can never reach the client.
        console.error("[companion/import]", err instanceof Error ? err.message : err);
        emit(ctrl, { type: "error", error: "Import verification failed. Please try again." });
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
